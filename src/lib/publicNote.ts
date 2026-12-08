/**
 * 公開用の注記への変換（Phase108〜110、2026-12-08）。
 *
 * src/data の注記（notes 等）には、市民向けの説明と、当サイトの内部調査記録
 * （「（2026-08-15再確認）…」の調査ログ、BLOCKED、未確認項目の台帳番号 UNR-xxx、作業番号 TASK-xxx・Phase xxx）が
 * 混在している。内部調査記録はリポジトリの src/data にそのまま残し（削除しない）、公開する画面・JavaScript・
 * JSON からだけ外す。
 *
 * - 画面：humanizeDataNote（citizenTermLabels.ts）が最初にこの関数を通す。
 * - 公開JavaScript：vite.config.ts の publicDataNotesPlugin がビルド時に src/data/*.json の注記へ適用する。
 *
 * 未確認・資料取得不能という事実は隠さない（台帳番号などの内部の参照だけを外し、「未確認」の文言は残す）。
 * この関数は何度適用しても結果が変わらない（冪等）。
 */

/**
 * 調査ログの区切り。「（2026-08-15再確認）」（変化なしの経過記録が続く）と、
 * 「（2026-12-02確認）」（新しい事実の確認が続く）の2種類がある。
 */
const LOG_MARKER = /[（(]\s*(\d{4})-(\d{2})-(\d{2})\s*(再)?確認\s*[)）]/g;

function jaDate(iso: string): string {
  const [y, mo, d] = iso.split("-").map(Number);
  return `${y}年${mo}月${d}日`;
}

/**
 * 「（YYYY-MM-DD再確認）」で始まる調査の経過ログを外す。「再確認」の区切りが1つも無い注記は変えない。
 * - 最初の区切りより前の説明文は残す（空、または作業番号だけなら残さない）。
 * - 最も新しい区切りが「確認」（新しい事実の確認）の場合は、その内容を日付つきで残す
 *   （例：未公表→公表された、のように最初の説明文を更新する内容のため、外すと古い情報だけが残る）。
 * - 最も新しい区切りが「再確認」（変化なしの記録）の場合は、最終確認日だけを残す。
 */
function dropRecheckLog(text: string): string {
  const markers = [...text.matchAll(LOG_MARKER)].map((m) => ({
    index: m.index!,
    end: m.index! + m[0].length,
    date: `${m[1]}-${m[2]}-${m[3]}`,
    recheck: m[4] === "再",
  }));
  if (!markers.some((m) => m.recheck)) return text;
  // 日付が同じなら後ろにあるものを新しいとみなす。
  const latestIndex = markers.reduce((best, m, i) => (m.date >= markers[best].date ? i : best), 0);
  const latest = markers[latestIndex];
  const latestEnd = markers[latestIndex + 1]?.index ?? text.length;
  const latestBody = text.slice(latest.end, latestEnd).replace(/^[\s：:、]+/, "").trim();

  let body = text.slice(0, markers[0].index).trimEnd();
  if (body.replace(/TASK-\d+|Phase\s?\d+|[\s：:、。・（）()]/g, "") === "") body = "";

  if (!latest.recheck || body === "") {
    // 新しい事実の確認、または説明文が無い場合は、最新の確認内容を日付つきで残す。
    return body === "" ? `${latestBody}（最終確認：${jaDate(latest.date)}）` : `${body} （${jaDate(latest.date)}確認）${latestBody}`;
  }
  return `${body}（最終確認：${jaDate(latest.date)}）`;
}

export function toPublicNote(text: string): string {
  if (!text) return text;
  // 【2026-09-05再確認】の形は、市民向けの補足説明（公式名簿との違いの理由等）が続く書き方のため、
  // 本文は残し、見出しだけを「（2026年9月5日確認）」にする。
  let out = text.replace(/【\s*(\d{4})-(\d{2})-(\d{2})\s*再確認\s*】/g, (_m, y: string, mo: string, d: string) => `（${Number(y)}年${Number(mo)}月${Number(d)}日確認）`);
  // （2026-08-15再確認）の形は、調査の経過ログが続く書き方のため、最終確認日だけを残す。
  out = dropRecheckLog(out);

  // 内部の作業状態 BLOCKED（資料が公表・提供されるまで進められない状態）
  out = out.replace(/\bBLOCKED\s*は解消していない/g, "資料の公表待ちの状態が続いている");
  out = out.replace(/\bBLOCKED\b/g, "資料取得待ち");

  // 未確認項目の台帳番号（UNR-050・UNR-PF-20261204-01 等）への参照。「未確認」の文言そのものは残す。
  const UNR_ID = String.raw`UNR-(?:[A-Z]+-)*\d+(?:-\d+)*`;
  const UNR_LIST = String.raw`(?:未確認項目)?${UNR_ID}(?:\s*[・、,／/]\s*(?:未確認項目)?${UNR_ID})*`;
  out = out.replace(new RegExp(String.raw`(?:当サイトの調査記録の)?${UNR_LIST}\s*(?:を|も)?\s*参照`, "g"), "");
  // 「UNR（UNR-PF-…）としていた」のように、状態名と番号を並べた書き方は「未確認」にまとめる。
  out = out.replace(new RegExp(String.raw`\bUNR\s*[（(]\s*${UNR_LIST}\s*[)）]`, "g"), "未確認");
  out = out.replace(new RegExp(UNR_LIST, "g"), "一次資料で確認できていない事項");
  out = out.replace(/\bUNR\b/g, "未確認");

  // 当サイトの作業単位の番号（Phase・TASK）。市民が辿れる資料ではないため番号を外す。
  out = out.replace(/[（(]\s*Phase\s?\d+(?:\s?[-–—〜～]\s?\d+)*\s*[)）]/g, "");
  out = out.replace(/Phase\s?\d+(?:\s?[-–—〜～]\s?\d+)*\s*(?=追記|補足)/g, "");
  out = out.replace(/Phase\s?\d+(?:\s?[-–—〜～]\s?\d+)*/g, "これまでの確認作業");
  out = out.replace(/[（(]\s*TASK-\d+\s*[)）]/g, "");
  out = out.replace(/TASK-\d+/g, "当サイトの調査作業");

  // 参照を外した跡の句読点・空の括弧を整える。
  return out
    .replace(/[＝=、。，,]\s*([）)])/g, "$1")
    .replace(/[（(]\s*[)）]/g, "")
    .replace(/。{2,}/g, "。")
    .replace(/、。/g, "。")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

/** 公開用データで注記として扱うキー（値にだけ toPublicNote を適用する）。 */
export const PUBLIC_NOTE_KEYS = new Set([
  "notes",
  "note",
  "termNote",
  "definitionNote",
  "verificationNote",
  "sourceNote",
  "meetingDaysStatusNote",
  "description",
  "summary",
  "shortSummary",
  "reasonSummary",
  "sourceType",
  "relatedBill",
  "relatedBudget",
  "sourceRef",
  "disputedNoteResolved",
  "observedPopulationSource",
]);

/** 画面に出さない監査用のキー（公開用データから外す）。 */
export const INTERNAL_ONLY_KEYS = new Set(["generatedFrom", "reviewedBy", "_comment"]);

/**
 * 画面では集計値しか使わない内部台帳。公開用データでは、各項目のうち列挙したキーだけを残す
 * （作業名・説明などの内部管理情報を公開JavaScriptへ含めない）。
 */
export const PUBLIC_FIELD_ALLOWLIST: Record<string, string[]> = {
  // /data-status は状態ごとの件数（blockedTaskStatusCounts）だけを表示する。
  "blockedTaskClassification.json": ["status"],
};

/** ファイル名に応じて公開用データへ変換する（vite.config.ts の publicDataNotesPlugin から使う）。 */
export function toPublicFile(fileName: string, value: unknown): unknown {
  const allow = PUBLIC_FIELD_ALLOWLIST[fileName];
  const data = toPublicData(value);
  if (!allow || !Array.isArray(data)) return data;
  return data.map((item) =>
    item && typeof item === "object"
      ? Object.fromEntries(Object.entries(item as Record<string, unknown>).filter(([k]) => allow.includes(k)))
      : item,
  );
}

/** JSON の値を再帰的にたどり、注記を公開用に変換し、監査用のキーを外す。 */
export function toPublicData(value: unknown, key?: string): unknown {
  if (Array.isArray(value)) return value.map((v) => toPublicData(v, key));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (INTERNAL_ONLY_KEYS.has(k)) continue;
      out[k] = toPublicData(v, k);
    }
    return out;
  }
  if (typeof value === "string" && key !== undefined && PUBLIC_NOTE_KEYS.has(key)) return toPublicNote(value);
  return value;
}
