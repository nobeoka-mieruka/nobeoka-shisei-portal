#!/usr/bin/env node
/**
 * 自動PRの作成判定（確認日時だけの更新ではPRを作らない・追加コミットしない）と、
 * 取得エラー・ページ構造の変化の重要度判定、通信エラーの再試行を回帰テストする。
 *
 * ここで使うレコード・巡回結果は、関数の挙動を確かめるためのテスト専用の最小オブジェクトであり、
 * src/data へは一切書き込まない（市政データとして登録しない）。通信は global.fetch の差し替えで行い、
 * 実際の公式サイトへはアクセスしない。
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { decidePrAction, diffWatchedRecords, isSubstantive } from "./auto-update/bot-pr/build-sync-pr-body.mjs";
import { buildHealthSummary, classifyFetchError, classifySyncHealth } from "./auto-update/bot-pr/classify-sync-health.mjs";
import { CIRCUIT_BREAKER_LIMIT, fetchCitySite, resetNetworkFailureState, stats } from "./lib/city-site-fetch.mjs";

let checks = 0;
let failures = 0;
async function check(label, fn) {
  checks++;
  try {
    await fn();
  } catch (e) {
    failures++;
    console.error(`  [FAIL] ${label}: ${e.message}`);
  }
}

console.log("[test-bot-pr-decision-and-health] 開始");

const OFFICIAL = "https://www.city.nobeoka.miyazaki.jp/site/gikai/";
const rec = (id, extra = {}) => ({ id, category: "test-category", title: `資料${id}`, sourceUrl: `${OFFICIAL}${id}.pdf`, fileHash: `h-${id}`, lastCheckedAt: "2026-11-01", status: "published", ...extra });
const main = [rec("a"), rec("b")];

// ---- 1. PR作成・更新の判定 ----
const auto = { botEnabled: true, prMode: "auto" };

await check("PRなし＋確認日時だけの更新：PRを作らない", () => {
  const current = main.map((r) => ({ ...r, lastCheckedAt: "2026-12-04" }));
  const d = decidePrAction({ ...auto, prOpen: false, substantiveVsMain: isSubstantive(diffWatchedRecords(main, current)), substantiveVsPending: null });
  assert.equal(d.openPr, false);
  assert.equal(d.reason, "check-only-or-no-change");
});

await check("PRなし＋新規資料：PRを作る", () => {
  const current = [...main, rec("c")];
  const d = decidePrAction({ ...auto, prOpen: false, substantiveVsMain: isSubstantive(diffWatchedRecords(main, current)), substantiveVsPending: null });
  assert.equal(d.openPr, true);
  assert.equal(d.reason, "substantive-vs-main");
});

await check("PRなし＋内容変更（ハッシュ）：PRを作る", () => {
  const current = [{ ...main[0], fileHash: "h-a2" }, main[1]];
  assert.equal(decidePrAction({ ...auto, prOpen: false, substantiveVsMain: isSubstantive(diffWatchedRecords(main, current)), substantiveVsPending: null }).openPr, true);
});

await check("PRなし＋削除疑い（status・missingStreak の変化）：PRを作る", () => {
  const current = [{ ...main[0], status: "url-change-suspected", missingStreak: 1, lastCheckedAt: "2026-12-04" }, main[1]];
  const diff = diffWatchedRecords(main, current);
  assert.equal(diff.changed.length, 1);
  assert.equal(decidePrAction({ ...auto, prOpen: false, substantiveVsMain: isSubstantive(diff), substantiveVsPending: null }).openPr, true);
});

await check("PRなし＋記録の削除：PRを作る", () => {
  assert.equal(decidePrAction({ ...auto, prOpen: false, substantiveVsMain: isSubstantive(diffWatchedRecords(main, [main[0]])), substantiveVsPending: null }).openPr, true);
});

await check("未マージPRあり＋PR内容から確認日時だけの更新：追加コミットしない", () => {
  const pending = [...main, rec("c")]; // PRには新規資料cが入っている（mainとは実質差分あり）
  const current = pending.map((r) => ({ ...r, lastCheckedAt: "2026-12-09" }));
  const d = decidePrAction({
    ...auto,
    prOpen: true,
    substantiveVsMain: isSubstantive(diffWatchedRecords(main, current)),
    substantiveVsPending: isSubstantive(diffWatchedRecords(pending, current)),
  });
  assert.equal(d.openPr, false);
  assert.equal(d.reason, "no-substantive-change-since-pending-pr");
});

await check("未マージPRあり＋PR内容から新規資料：同じPRへ追加する", () => {
  const pending = [...main, rec("c")];
  const current = [...pending, rec("d")];
  const d = decidePrAction({ ...auto, prOpen: true, substantiveVsMain: true, substantiveVsPending: isSubstantive(diffWatchedRecords(pending, current)) });
  assert.equal(d.openPr, true);
  assert.equal(d.reason, "substantive-since-pending-pr");
});

await check("未マージPRあり＋PR内容を読めない：main との比較で判定する", () => {
  assert.equal(decidePrAction({ ...auto, prOpen: true, substantiveVsMain: false, substantiveVsPending: null }).openPr, false);
  assert.equal(decidePrAction({ ...auto, prOpen: true, substantiveVsMain: true, substantiveVsPending: null }).openPr, true);
});

await check("preview は作らない・always は検証用に作る・無効時は作らない・不正な値は auto", () => {
  assert.equal(decidePrAction({ botEnabled: true, prMode: "preview", prOpen: false, substantiveVsMain: true }).openPr, false);
  assert.equal(decidePrAction({ botEnabled: true, prMode: "always", prOpen: false, substantiveVsMain: false }).openPr, true);
  assert.equal(decidePrAction({ botEnabled: false, prMode: "always", prOpen: false, substantiveVsMain: true }).openPr, false);
  assert.equal(decidePrAction({ botEnabled: true, prMode: "$(rm -rf /)", prOpen: false, substantiveVsMain: false }).openPr, false);
});

// ---- 2. 重要度判定 ----
const okCat = (category, extra = {}) => ({ category, categoryLabel: category, status: "ok", detected: 10, errors: 0, ...extra });

await check("エラー文言の分類", () => {
  assert.equal(classifyFetchError("ネットワークエラー: fetch failed"), "transient");
  assert.equal(classifyFetchError("HTTP 503（再試行上限に達しました）"), "transient");
  assert.equal(classifyFetchError("HTTP 429（再試行後も継続）"), "transient");
  assert.equal(classifyFetchError("HTTP 403（連続再試行はしません）"), "blocked");
  assert.equal(classifyFetchError("HTTP 404 Not Found"), "not-found");
  assert.equal(classifyFetchError("許可されていないドメインへリダイレクトされました"), "other");
});

await check("問題なし：ok・再試行なし", () => {
  const r = classifySyncHealth({ categories: [okCat("a"), okCat("b"), { category: "x", status: "baseline" }] });
  assert.equal(r.level, "ok");
  assert.equal(r.retryNextRun, false);
});

await check("今回だけの通信エラー：warning・翌日に再確認", () => {
  const r = classifySyncHealth({ categories: [okCat("a"), { category: "b", categoryLabel: "B", status: "fetch-error", error: "ネットワークエラー: timeout" }] }, { previousRun: { categories: [{ category: "b", status: "ok" }] } });
  assert.equal(r.level, "warning");
  assert.equal(r.retryNextRun, true);
});

await check("前回に続く通信エラー：critical（失敗通知）・翌日に再確認", () => {
  const r = classifySyncHealth({ categories: [{ category: "b", categoryLabel: "B", status: "fetch-error", error: "HTTP 502（再試行上限に達しました）" }] }, { previousRun: { categories: [{ category: "b", status: "fetch-error" }] } });
  assert.equal(r.level, "critical");
  assert.equal(r.retryNextRun, true);
  assert.equal(r.issues[0].kind, "transient-repeated");
});

await check("構造変化の疑い（anomaly）：critical・再試行しない（毎日同じ通知を出さない）", () => {
  const r = classifySyncHealth({ categories: [okCat("a", { anomaly: "一覧の件数が急減", needsReview: 5 })] });
  assert.equal(r.level, "critical");
  assert.equal(r.retryNextRun, false);
});

await check("構造不一致・403・404：critical・再試行しない", () => {
  for (const c of [
    { category: "q", status: "structure-mismatch" },
    { category: "q", status: "fetch-error", error: "HTTP 403（連続再試行はしません）" },
    { category: "q", status: "fetch-error", error: "HTTP 404 Not Found" },
  ]) {
    const r = classifySyncHealth({ categories: [c] });
    assert.equal(r.level, "critical", JSON.stringify(c));
    assert.equal(r.retryNextRun, false, JSON.stringify(c));
  }
});

await check("一部の資料だけ取得失敗：warning、多数なら critical", () => {
  assert.equal(classifySyncHealth({ categories: [okCat("a", { errors: 1 })] }).level, "warning");
  assert.equal(classifySyncHealth({ categories: [okCat("a", { detected: 6, errors: 3 })] }).level, "critical");
  assert.equal(classifySyncHealth({ categories: [okCat("a", { detected: 40, errors: 3 })] }).level, "warning");
});

await check("要約の表は外部由来の区切り文字を無効化する", () => {
  const s = buildHealthSummary(classifySyncHealth({ categories: [{ category: "a", categoryLabel: "A|B", status: "structure-mismatch" }] }));
  assert.ok(s.includes("A｜B"));
  assert.match(s, /critical/);
});

// ---- 3. 通信エラーの再試行（global.fetch を差し替え、公式サイトへはアクセスしない） ----
const realFetch = globalThis.fetch;
const okResponse = () => new Response("ok", { status: 200, headers: { "content-length": "2" } });
try {
  await check("通信エラーは1回だけ再試行し、成功すれば結果を返す", async () => {
    resetNetworkFailureState();
    let calls = 0;
    globalThis.fetch = async () => {
      calls++;
      if (calls === 1) throw new TypeError("fetch failed");
      return okResponse();
    };
    const before = stats.networkRetries;
    const res = await fetchCitySite(`${OFFICIAL}a.html`, { networkRetryDelayMs: 1 });
    assert.equal(res.status, 200);
    assert.equal(calls, 2);
    assert.equal(stats.networkRetries, before + 1);
  });

  await check("再試行しても通信エラーなら「ネットワークエラー」として失敗する", async () => {
    resetNetworkFailureState();
    let calls = 0;
    globalThis.fetch = async () => {
      calls++;
      throw new TypeError("fetch failed");
    };
    await assert.rejects(fetchCitySite(`${OFFICIAL}a.html`, { networkRetryDelayMs: 1 }), /ネットワークエラー/);
    assert.equal(calls, 2);
    assert.equal(classifyFetchError("ネットワークエラー: fetch failed"), "transient");
  });

  await check(`通信エラーが${CIRCUIT_BREAKER_LIMIT}回続いた後は再試行しない（サイト全体の障害で実行時間を膨らませない）`, async () => {
    resetNetworkFailureState();
    let calls = 0;
    globalThis.fetch = async () => {
      calls++;
      throw new TypeError("fetch failed");
    };
    await assert.rejects(fetchCitySite(`${OFFICIAL}a.html`, { networkRetryDelayMs: 1 })); // 2回（再試行あり）
    await assert.rejects(fetchCitySite(`${OFFICIAL}b.html`, { networkRetryDelayMs: 1 })); // 連続3回目で打ち切り
    assert.equal(calls, 3);
    resetNetworkFailureState();
  });

  await check("許可ドメイン外は通信せずに拒否する（再試行の対象外）", async () => {
    let calls = 0;
    globalThis.fetch = async () => {
      calls++;
      return okResponse();
    };
    await assert.rejects(fetchCitySite("https://evil.example.com/a.html"), /許可されていないドメイン/);
    assert.equal(calls, 0);
  });
} finally {
  globalThis.fetch = realFetch;
  resetNetworkFailureState();
}

// ---- 4. ワークフローの静的検査 ----
// Windows の作業コピー（autocrlf）でも CI（LF）でも同じ結果になるよう改行を正規化する。
const readText = (p) => readFileSync(p, "utf8").split("\r\n").join("\n");
const wf = readText(".github/workflows/sync-council-data.yml");
const allWorkflows = ["sync-council-data.yml", "pr-checks.yml", "civic-archive-sync.yml", "auto-update-dryrun.yml", "update-council-documents.yml"].map((f) =>
  readText(`.github/workflows/${f}`)
);

await check("自動承認・自動マージの操作を使わない", () => {
  for (const text of allWorkflows) {
    const code = text
      .split("\n")
      .filter((l) => !l.trim().startsWith("#"))
      .join("\n");
    assert.doesNotMatch(code, /gh pr merge|gh pr review|--auto\b|enablePullRequestAutoMerge|pulls\/\d*\/?reviews/);
  }
});

await check("PR判定は decidePrAction の結果を使い、PRが開いているだけでは更新しない", () => {
  assert.match(wf, /--pending="\$OUT\/pending-watched\.json"/);
  assert.match(wf, /--pr-mode="\$PR_MODE"/);
  assert.doesNotMatch(wf, /\[ "\$PR_OPEN" = "true" \]/);
});

await check("一時的な通信エラー時は正常実行として記録しない", () => {
  assert.match(wf, /if: steps\.sync\.outputs\.ran == 'true' && steps\.health\.outputs\.retry_next_run != 'true'\n\s+run: node scripts\/sync-council-data\.mjs --mark-success/);
});

await check("critical 時の通知ジョブは権限を持たず、PR作成を止めない位置にある", () => {
  const job = wf.slice(wf.indexOf("  notify-critical:"));
  assert.match(job, /needs: \[sync, open-pr\]/);
  assert.match(job, /always\(\) && needs\.sync\.outputs\.health_level == 'critical'/);
  assert.match(job, /permissions: \{\}/);
  assert.doesNotMatch(job, /secrets\.|GH_TOKEN|github\.token/);
});

console.log(`[test-bot-pr-decision-and-health] ${checks} checks, ${failures} failures`);
if (failures > 0) process.exitCode = 1;
