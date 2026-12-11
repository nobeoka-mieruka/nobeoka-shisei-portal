/**
 * 出典付き回答（試験運用）。POST /api/answer
 *
 * - 根拠はブラウザが送るサイト内検索の公開データ。サーバーは /data/answer-evidence.json（ビルド時の指紋）と照合し、
 *   一字一句同じものだけを使う（任意の文章を生成AIへ送らせない）。
 * - Workers AI（Pages の Bindings で変数名 AI を追加したときだけ有効）。未設定・無料枠切れ・失敗時は ok:false を返し、
 *   画面は通常の検索結果のまま（フォールバック）。課金設定は変更しない。
 * - 回答は数字と根拠番号を機械的に検査し、根拠にない数字があれば採用しない（src/lib/answerCore.ts）。
 * - 1日あたりの回答上限・IPごとの上限・回答のキャッシュ・タイムアウトを設ける。
 * レスポンスは常に HTTP 200 + JSON（site-stats と同じ方針）。
 */
import {
  ANSWER_EVIDENCE_BODY_CHARS,
  ANSWER_MAX_EVIDENCE,
  ANSWER_MAX_QUESTION_CHARS,
  ANSWER_SYSTEM_PROMPT,
  buildAnswerPrompt,
  checkAnswer,
  evidenceCanonical,
  type AnswerEvidence,
} from "../../src/lib/answerCore.ts";

interface AiBinding {
  run(model: string, input: unknown, options?: unknown): Promise<unknown>;
}
interface Env {
  AI?: AiBinding;
  ASSETS: { fetch(input: Request | string | URL): Promise<Response> };
  /** 任意。1日あたりの回答生成の上限（既定 200）。 */
  ANSWER_DAILY_LIMIT?: string;
}

/**
 * 使うモデル（無料プランで使えるもの）。先頭から順に試し、廃止（5028）・存在しない（5007・3042）・有料プラン限定（5035）の
 * ときだけ次のモデルへ切り替える。上限（3036）・混雑（3040）・タイムアウトでは切り替えない（通常の検索結果に戻す）。
 * 2026-12-10：@cf/qwen/qwen3-30b-a3b-fp8 が 2026-11-20 に廃止（5028）されたため変更。
 */
const MODELS = ["@cf/google/gemma-4-26b-a4b-it", "@cf/zai-org/glm-4.7-flash"] as const;
const MODEL = MODELS[0];
const SWITCH_CODES = new Set(["5028", "5007", "3042", "5035"]);
const DAILY_LIMIT_DEFAULT = 200;
const PER_IP_PER_HOUR = 20;
const TIMEOUT_MS = 20000;
const CACHE_TTL_SECONDS = 86400;
/**
 * 要求の本文の上限（バイト）。画面が送るのは質問200字＋根拠8件（本文は各600字まで）で、通常は30KB未満。
 * 2026-12-11（セキュリティ監査）：上限なしで JSON を解析していたため追加。
 */
const MAX_BODY_BYTES = 64 * 1024;

// 根拠の指紋は、同じ実行環境（isolate）の中で使い回す（JSONの解析を毎回しない）
let manifestMemo: { hashes: Record<string, string> } | null = null;

type Payload =
  | { ok: true; answer: string; citations: number[]; model: string; cached: boolean; generatedAt: string }
  | { ok: false; status: "unavailable" | "invalid" | "limited" | "insufficient" | "rejected"; message: string; errorCode?: string };

const json = (p: Payload) =>
  new Response(JSON.stringify(p), { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });

async function sha256Hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** 概算のカウンタ（Cache API。厳密ではないが、上限を大きく超えないための目安）。 */
async function bump(cache: Cache, key: string, ttl: number): Promise<number> {
  const url = `https://answer-counter.internal/${encodeURIComponent(key)}`;
  const hit = await cache.match(url);
  const n = (hit ? Number(await hit.text()) : 0) + 1;
  await cache.put(url, new Response(String(n), { headers: { "cache-control": `max-age=${ttl}` } }));
  return n;
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env, waitUntil }) => {
  if (!env.AI) return json({ ok: false, status: "unavailable", message: "AIによる回答は現在準備中です。通常の検索結果をご覧ください。" });

  // 2026-12-11（セキュリティ監査）：このサイトの画面以外（他サイトのページ）から、閲覧者のブラウザを使って
  // 呼び出させない（1日の回答上限を他サイトに使わせない）。Origin を送らない要求（curl・評価スクリプト）は従来どおり受け付ける。
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return json({ ok: false, status: "invalid", message: "このサイトの画面からご利用ください。" });
  // JSON 以外の形式（text/plain 等の「事前確認なしで他サイトから送れる形式」）は受け付けない
  if (!/^application\/json\b/i.test(request.headers.get("content-type") ?? "")) return json({ ok: false, status: "invalid", message: "リクエストの形式が正しくありません。" });
  let body: { question?: unknown; evidence?: unknown };
  try {
    const text = await request.text();
    if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) return json({ ok: false, status: "invalid", message: "リクエストが大きすぎます。" });
    body = JSON.parse(text);
    if (!body || typeof body !== "object") throw new Error("not an object");
  } catch {
    return json({ ok: false, status: "invalid", message: "リクエストの形式が正しくありません。" });
  }
  const question = typeof body.question === "string" ? body.question.normalize("NFKC").replace(/[<>]/g, "").trim() : "";
  if (!question || question.length > ANSWER_MAX_QUESTION_CHARS) return json({ ok: false, status: "invalid", message: `質問は${ANSWER_MAX_QUESTION_CHARS}字以内で入力してください。` });
  const raw = Array.isArray(body.evidence) ? body.evidence.slice(0, ANSWER_MAX_EVIDENCE) : [];
  const evidence: AnswerEvidence[] = [];
  for (const r of raw) {
    if (!r || typeof r !== "object") continue;
    const o = r as Record<string, unknown>;
    const e = { id: String(o.id ?? ""), title: String(o.title ?? ""), description: String(o.description ?? ""), date: String(o.date ?? ""), body: String(o.body ?? ""), url: String(o.url ?? "") };
    // サイト内のパスだけ（"//example.com" のようなプロトコル相対URL・"/\" で始まるものは除く）
    if (!/^\/(?![/\\])[^\s]*$/.test(e.url)) continue;
    evidence.push(e);
  }
  if (evidence.length === 0) return json({ ok: false, status: "insufficient", message: "登録資料からは確認できません。" });

  // 根拠がサイトの公開データと一字一句同じかを確かめる
  const cache = caches.default;
  const manifestUrl = new URL("/data/answer-evidence.json", request.url);
  let manifest = manifestMemo;
  if (!manifest) {
    try {
      const res = await env.ASSETS.fetch(manifestUrl);
      if (res.ok) manifest = manifestMemo = await res.json();
    } catch {
      manifest = null;
    }
  }
  if (!manifest) return json({ ok: false, status: "unavailable", message: "根拠の確認ができないため、AIによる回答を表示できません。" });
  const verified: AnswerEvidence[] = [];
  for (const e of evidence) {
    const want = manifest.hashes[e.id];
    // 指紋で確かめた範囲（本文は先頭の規定字数）だけを生成AIへ渡す
    if (want && (await sha256Hex(evidenceCanonical(e))).slice(0, 16) === want)
      verified.push({ ...e, body: e.body.normalize("NFKC").replace(/\s+/g, " ").trim().slice(0, ANSWER_EVIDENCE_BODY_CHARS) });
  }
  if (verified.length === 0) return json({ ok: false, status: "insufficient", message: "根拠となる資料を確認できませんでした。" });

  // キャッシュ（同じ質問・同じ根拠なら同じ回答）
  const key = await sha256Hex(`${MODELS.join(",")}\n${ANSWER_SYSTEM_PROMPT}\n${question}\n${verified.map((e) => e.id).join(",")}`);
  const cacheUrl = `https://answer-cache.internal/${key}`;
  const cached = await cache.match(cacheUrl);
  if (cached) {
    const hit = (await cached.json()) as Extract<Payload, { ok: true }>;
    return json({ ...hit, cached: true });
  }

  // 上限（1日の総数・IPごと）
  const day = new Date().toISOString().slice(0, 10);
  const limit = Number(env.ANSWER_DAILY_LIMIT) > 0 ? Number(env.ANSWER_DAILY_LIMIT) : DAILY_LIMIT_DEFAULT;
  const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
  // 1時間ごとの区切り（UTCの時）で数える。以前はキーに日付だけを使い、数えるたびに有効期限が延びるため、
  // 使い続けている間は1時間たっても0に戻らなかった（2026-12-10の評価で確認）
  const hour = new Date().toISOString().slice(0, 13);
  const ipKey = await sha256Hex(`${hour}:${ip}`); // IPアドレスそのものは保存しない
  if ((await bump(cache, `ip:${ipKey.slice(0, 16)}`, 3600)) > PER_IP_PER_HOUR) return json({ ok: false, status: "limited", message: "短時間に多くの質問があったため、しばらくしてからお試しください。" });
  if ((await bump(cache, `day:${day}`, 86400)) > limit) return json({ ok: false, status: "limited", message: "本日のAIによる回答の上限に達しました。通常の検索結果をご覧ください。" });

  let text = "";
  let usedModel: string = MODEL;
  let errorCode = "";
  for (const model of MODELS) {
    try {
      const run = env.AI.run(model, {
        messages: [
          { role: "system", content: ANSWER_SYSTEM_PROMPT },
          { role: "user", content: buildAnswerPrompt(question, verified) },
        ],
        // 思考（reasoning）は既定で有効。応答時間と利用量（Neurons）を抑えるため無効にする（gemma-4・glm-4.7-flash の入力仕様）
        chat_template_kwargs: { enable_thinking: false },
        max_completion_tokens: 800,
        max_tokens: 800,
        temperature: 0.1,
      });
      const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), TIMEOUT_MS));
      const out = (await Promise.race([run, timeout])) as { response?: unknown; choices?: { message?: { content?: unknown } }[] };
      const content = out.choices?.[0]?.message?.content;
      text = typeof out.response === "string" ? out.response : typeof content === "string" ? content : "";
      usedModel = model;
      errorCode = "";
      break;
    } catch (e) {
      // 原因の切り分け用に、Workers AI のエラー番号（例：3036＝無料枠の上限、5028＝モデル廃止）だけを返す。メッセージ本文は返さない
      const raw = e instanceof Error ? `${e.name} ${e.message}` : String(e);
      errorCode = /timeout/.test(raw) ? "timeout" : (raw.match(/\b(\d{4})\b/)?.[1] ?? "unknown");
      console.error("answer: AI.run failed", model, errorCode);
      if (!SWITCH_CODES.has(errorCode)) break;
    }
  }
  if (errorCode) return json({ ok: false, status: "unavailable", errorCode, message: "AIによる回答を作れませんでした（混雑または無料枠の上限）。通常の検索結果をご覧ください。" });
  // 思考過程のタグなどを除く
  text = text.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
  // 旧い指示の言い回し（キャッシュ等）も保留として扱う
  if (!text || /登録資料からは確認できません|根拠となる資料が見つかりませんでした/.test(text)) return json({ ok: false, status: "insufficient", message: "登録資料からは確認できません。通常の検索結果をご覧ください。" });
  const check = checkAnswer(text, verified);
  if (!check.ok) return json({ ok: false, status: "rejected", message: `AIの回答が確認の条件を満たさなかったため表示していません（${check.reason}）。通常の検索結果をご覧ください。` });

  const payload = { ok: true as const, answer: text, citations: check.citations, model: usedModel, cached: false, generatedAt: new Date().toISOString() };
  waitUntil(cache.put(cacheUrl, new Response(JSON.stringify(payload), { headers: { "cache-control": `max-age=${CACHE_TTL_SECONDS}` } })));
  return json(payload);
};

export const onRequestGet: PagesFunction<Env> = async ({ env }) =>
  new Response(JSON.stringify({ available: !!env.AI, model: MODEL, fallbackModels: MODELS.slice(1) }), { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
