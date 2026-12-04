#!/usr/bin/env node
/**
 * TASK-227：予算ページ（令和8年度予算 soshiki/18/48542.html）が公式サイトで一時的に404になった件の回帰テスト。
 *
 * 守ること：
 * 1. 予算ページが404でも、登録済みの予算データ（budgetRevisions.json）を削除・空にしない。
 *    自動更新はRED（人の確認待ち）として「既知の予算ページが404」と理由を明記して報告するだけにする。
 * 2. 財政課トップで「令和N年度予算」のリンクが0件・取得失敗のときも、登録済みの予算ページと
 *    企業会計の予算ページ（soshiki/55/48610.html）を直接確認する（評価を省略しない）。推測の新URLは作らない。
 * 3. 自動更新のコードが本番データ（src/data）へ書き込まない。
 * 4. 掲載ページが閲覧できない状態の表示は、リンクにせず文字で状態と確認日を示す（中立的な文言）。
 * 5. 元のURLをデータに保持し、閲覧可否の最終確認日を記録している。
 *
 * 使い方: node --experimental-strip-types scripts/test-budget-listing-404.mjs
 */
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import {
  DATA_PRESERVED_NOTE,
  KNOWN_ENTERPRISE_LISTING_URL,
  evaluateBudgetListingPage,
  httpStatusFromFetchError,
  knownBudgetListingUrls,
  planBudgetListingChecks,
} from "./auto-update/finance/budget-listing-check.mjs";
import { ALLOWED_HOSTS } from "./lib/city-site-fetch.mjs";
import { budgetListingDisplay } from "../src/lib/budgetListingStatus.ts";

let passCount = 0;
async function check(label, fn) {
  await fn();
  passCount += 1;
  console.log(`  [PASS] ${label}`);
}

console.log("[test-budget-listing-404] 開始");

const DATA_PATH = "src/data/budgetRevisions.json";
const BUDGET_PAGE_URL = "https://www.city.nobeoka.miyazaki.jp/soshiki/18/48542.html";
const dataBytesBefore = readFileSync(DATA_PATH);
const revisions = JSON.parse(dataBytesBefore.toString("utf8"));
const revisionsSnapshot = structuredClone(revisions);
const STARTED_AT = "2026-12-04T00:00:00.000Z";
const baseOptions = { revisions, allowedHosts: ALLOWED_HOSTS, parserVersion: "test" };

/** city-site-fetch.mjs と同じ形の例外（!ok は「HTTP 404 Not Found」）を返す偽の取得関数。 */
function fakeFetch(pages) {
  return async (url) => {
    if (!(url in pages)) throw new Error(`HTTP 404 Not Found`);
    return Buffer.from(pages[url], "utf8");
  };
}

const ENTERPRISE_HTML = `<html><body>
<a href="/uploaded/life/48610_126191_misc.pdf">当初予算（企業会計）（予算書） [PDFファイル／1.62MB]</a>
<a href="/uploaded/attachment/27597.pdf">6月補正（企業会計）（予算書） [PDFファイル／247KB]</a>
<a href="/uploaded/attachment/28763.pdf">9月補正（企業会計）（予算書） [PDFファイル／244KB]</a>
</body></html>`;

await check("fetchエラーのメッセージからHTTPステータスを取り出す", () => {
  assert.equal(httpStatusFromFetchError("HTTP 404 Not Found"), 404);
  assert.equal(httpStatusFromFetchError("HTTP 503（再試行上限に達しました）"), 503);
  assert.equal(httpStatusFromFetchError("ネットワークエラー: timeout"), null);
});

await check("予算ページが404：REDで「既知の予算ページが404」と明記し、データを保持したことを報告する", async () => {
  const entry = await evaluateBudgetListingPage(BUDGET_PAGE_URL, 2026, STARTED_AT, { ...baseOptions, fetchBuffer: fakeFetch({}) });
  assert.equal(entry.level, "RED");
  assert.equal(entry.outcome, "error");
  assert.equal(entry.httpStatus, 404);
  assert.match(entry.reason, /既知の予算ページ/);
  assert.match(entry.reason, /HTTP 404/);
  assert.ok(entry.reason.includes(DATA_PRESERVED_NOTE));
  assert.equal(entry.dataPreserved, true);
  assert.ok(!("updateCandidates" in entry), "404のときに更新候補（削除を含む）を出さない");
});

await check("予算ページが404でも、渡した予算データ（配列）とファイルは一切変わらない", async () => {
  await evaluateBudgetListingPage(BUDGET_PAGE_URL, 2026, STARTED_AT, { ...baseOptions, fetchBuffer: fakeFetch({}) });
  assert.deepEqual(revisions, revisionsSnapshot);
  assert.ok(readFileSync(DATA_PATH).equals(dataBytesBefore), "budgetRevisions.json が書き換えられています");
});

await check("年度リンク0件（PR #2 のRED）でも、登録済みの予算ページと企業会計ページを直接確認する", () => {
  const zeroLinks = { url: "https://www.city.nobeoka.miyazaki.jp/soshiki/18/", schemaValid: false, outcome: "error" };
  const plan = planBudgetListingChecks(zeroLinks, revisions);
  assert.deepEqual(plan.map((p) => p.url), [BUDGET_PAGE_URL, KNOWN_ENTERPRISE_LISTING_URL]);
  assert.ok(plan.every((p) => p.fallback && p.fiscalYear === 2026));
  // 取得失敗でも同じ。
  assert.deepEqual(planBudgetListingChecks({ fetchError: "HTTP 404 Not Found" }, revisions).map((p) => p.url), [BUDGET_PAGE_URL, KNOWN_ENTERPRISE_LISTING_URL]);
});

await check("年度リンクを検出できた場合は、そのページだけを確認する（従来どおり）", () => {
  const plan = planBudgetListingChecks({ latestUrl: BUDGET_PAGE_URL, detectedLatestYear: 2026, outcome: "unchanged" }, revisions);
  assert.equal(plan.length, 1);
  assert.equal(plan[0].collectSubListings, true);
  assert.equal(plan[0].fallback, false);
});

await check("推測のURLを作らない：確認対象は登録済みの listingPageUrl と既知の企業会計ページだけ", () => {
  const registered = new Set([...revisions.map((r) => r.listingPageUrl), KNOWN_ENTERPRISE_LISTING_URL]);
  for (const url of knownBudgetListingUrls(revisions)) assert.ok(registered.has(url), url);
});

await check("年度リンク0件＋予算ページ404：予算ページはRED、企業会計ページは評価される", async () => {
  const fetchBuffer = fakeFetch({ [KNOWN_ENTERPRISE_LISTING_URL]: ENTERPRISE_HTML });
  const plan = planBudgetListingChecks({ schemaValid: false, outcome: "error" }, revisions);
  const entries = [];
  for (const p of plan) entries.push(await evaluateBudgetListingPage(p.url, p.fiscalYear, STARTED_AT, { ...baseOptions, fetchBuffer, sourceType: p.sourceType }));
  const [budget, enterprise] = entries;
  assert.equal(budget.level, "RED");
  assert.equal(budget.httpStatus, 404);
  assert.equal(enterprise.httpStatus, 200);
  assert.equal(enterprise.outcome, "unchanged", "登録済みの企業会計の段階だけなら未登録0件");
  assert.ok(readFileSync(DATA_PATH).equals(dataBytesBefore));
});

await check("自動更新のコードは本番データ（src/data）へ書き込まない", () => {
  const core = readFileSync("scripts/auto-update/finance/budget-listing-check.mjs", "utf8");
  assert.ok(!/writeFileSync|from "node:fs"/.test(core), "budget-listing-check.mjs がファイル書き込みを持っています");
  const updater = readFileSync("scripts/auto-update/finance/update-finance.mjs", "utf8");
  const writes = [...updater.matchAll(/writeFileSync\(([^,]+),/g)].map((m) => m[1].trim());
  assert.deepEqual(writes, ["STATE_PATH"], `想定外の書き込み先: ${writes.join(", ")}`);
});

await check("掲載ページが閲覧できない状態：リンクにせず、確認日と状態を文字で示す（中立的な文言）", () => {
  const view = budgetListingDisplay({ code: "unavailable", httpStatus: 404, lastCheckedAt: "2026-12-04" }, false);
  assert.equal(view.linkable, false);
  assert.match(view.statusText, /2026年12月4日/);
  assert.match(view.statusText, /閲覧できない状態/);
  assert.match(view.statusText, /資料（PDF）/);
  for (const word of ["誤り", "ミス", "不備", "削除され", "リンク切れ"]) assert.ok(!view.statusText.includes(word), word);
  // 外部リンク監査で到達不能と確認済みのURLも同じ扱い。
  assert.equal(budgetListingDisplay({ code: "available", httpStatus: 200, lastCheckedAt: "2026-12-04" }, true).linkable, false);
  const ok = budgetListingDisplay({ code: "available", httpStatus: 200, lastCheckedAt: "2026-12-04" }, false);
  assert.equal(ok.linkable, true);
  assert.match(ok.statusText, /最終確認：2026年12月4日/);
});

await check("元のURLを保持し、閲覧可否の最終確認日と一時的な404の経緯を記録している", () => {
  for (const r of revisions.filter((x) => x.fiscalYear === 2026)) {
    assert.equal(r.listingPageUrl, BUDGET_PAGE_URL, `${r.id} の listingPageUrl が変わっています`);
    assert.equal(r.listingPageStatus.code, "available");
    assert.ok(r.listingPageStatus.lastCheckedAt >= "2026-12-04");
    const period = r.listingPageStatus.unavailablePeriods?.find((p) => p.httpStatus === 404);
    assert.ok(period, `${r.id} に404の期間の記録がありません`);
    assert.equal(period.resolvedAt, "2026-12-04");
    for (const s of r.sources) assert.ok(s.lastCheckedAt && s.httpStatus === 200, `${r.id} ${s.url}`);
  }
});

console.log(`\n${passCount}件成功`);
