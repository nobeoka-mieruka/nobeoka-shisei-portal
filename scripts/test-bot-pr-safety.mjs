#!/usr/bin/env node
/**
 * Phase300/306：自動PR本文の生成（scripts/auto-update/bot-pr/build-sync-pr-body.mjs）と、
 * 自動巡回（scripts/sync-council-data.mjs）の取り込み前検証を回帰テストする。
 *
 * ここで使うレコードは、関数の挙動を確かめるためのテスト専用の最小オブジェクトであり、
 * src/data へは一切書き込まない（市政データとして登録しない）。
 */
import assert from "node:assert/strict";
import {
  buildPrBody,
  buildPrTitle,
  diffWatchedRecords,
  isSubstantive,
  MAX_BODY_CHARS,
  parseChecks,
  safeOfficialUrl,
  sanitizeText,
} from "./auto-update/bot-pr/build-sync-pr-body.mjs";
import { assessDownloadedContent, listingAnomalyReason } from "./sync-council-data.mjs";

let checks = 0;
let failures = 0;
function check(label, fn) {
  checks++;
  try {
    fn();
  } catch (e) {
    failures++;
    console.error(`  [FAIL] ${label}: ${e.message}`);
  }
}

console.log("[test-bot-pr-safety] 開始");

const OFFICIAL = "https://www.city.nobeoka.miyazaki.jp/site/gikai/";
const base = [
  { id: "a", category: "test-category", title: "資料A", sourceUrl: `${OFFICIAL}a.pdf`, fileHash: "h1", lastCheckedAt: "2026-11-01", status: "published" },
  { id: "b", category: "test-category", title: "資料B", sourceUrl: `${OFFICIAL}b.pdf`, fileHash: "h2", lastCheckedAt: "2026-11-01", status: "published" },
  { id: "c", category: "test-category", title: "資料C", sourceUrl: `${OFFICIAL}c.pdf`, fileHash: "h3", lastCheckedAt: "2026-11-01", status: "published" },
];

check("確認日時だけの更新は実質的な変更ではない", () => {
  const current = base.map((r) => ({ ...r, lastCheckedAt: "2026-12-02" }));
  const diff = diffWatchedRecords(base, current);
  assert.equal(diff.checkOnly.length, 3);
  assert.equal(diff.changed.length, 0);
  assert.equal(isSubstantive(diff), false);
  assert.match(buildPrTitle({ diff, date: "2026-12-02" }), /確認日時の更新のみ/);
});

check("新規・ハッシュ変更・記録削除を区別して数える", () => {
  const current = [
    { ...base[0], fileHash: "h1-new", lastCheckedAt: "2026-12-02" },
    { ...base[1], lastCheckedAt: "2026-12-02" },
    { id: "d", category: "test-category", title: "資料D", sourceUrl: `${OFFICIAL}d.pdf`, status: "published" },
  ];
  const diff = diffWatchedRecords(base, current);
  assert.equal(diff.added.length, 1);
  assert.equal(diff.changed.length, 1);
  assert.deepEqual(diff.changed[0].fields, ["fileHash", "lastCheckedAt"]);
  assert.equal(diff.removed.length, 1);
  assert.equal(diff.checkOnly.length, 1);
  assert.equal(isSubstantive(diff), true);
});

check("外部由来の文字列は表区切り・@メンション・HTML・改行を無効化する", () => {
  const s = sanitizeText("題名|<script>@someone\n次行`x`");
  assert.ok(!s.includes("|"));
  assert.ok(!s.includes("<"));
  assert.ok(!s.includes("@"));
  assert.ok(!s.includes("\n"));
  assert.ok(!s.includes("`"));
});

check("公式出典URLは許可ドメインの http(s) のみ", () => {
  assert.ok(safeOfficialUrl(`${OFFICIAL}a.pdf`));
  assert.equal(safeOfficialUrl("https://evil.example.com/a.pdf"), null);
  assert.equal(safeOfficialUrl("javascript:alert(1)"), null);
  assert.equal(safeOfficialUrl("not a url"), null);
});

check("PR本文に差分要約・公式出典・検証結果・自動マージしない旨を含む", () => {
  const current = [...base, { id: "d", category: "test-category", title: "資料D", sourceUrl: `${OFFICIAL}d.pdf`, status: "published" }];
  const diff = diffWatchedRecords(base, current);
  const report = {
    runAt: "2026-12-02T00:00:00Z",
    categories: [
      { category: "test-category", categoryLabel: "テスト", pageUrl: `${OFFICIAL}list.html`, status: "ok", detected: 4, new: 1, updated: 0, unchanged: 3, errors: 0 },
      { category: "broken", categoryLabel: "取得失敗カテゴリ", pageUrl: "https://evil.example.com/", status: "fetch-error", error: "HTTP 503" },
    ],
    unavailableCategories: [],
  };
  const body = buildPrBody({ report, diff, checks: parseChecks("validate:data=success,lint=failure"), runUrl: "https://github.com/x/y/actions/runs/1" });
  assert.match(body, /自動承認・自動マージされません/);
  assert.match(body, /更新差分の要約/);
  assert.match(body, /新規の資料: 1件/);
  assert.ok(body.includes(`${OFFICIAL}d.pdf`), "新規資料の公式出典URLが無い");
  assert.ok(body.includes(`${OFFICIAL}list.html`), "一覧ページURLが無い");
  assert.ok(!body.includes("evil.example.com"), "許可ドメイン外のURLが本文に載っている");
  assert.match(body, /取得失敗・構造変化の疑い/);
  assert.match(body, /lint: 失敗/);
  assert.match(body, /マージしないでください/);
});

check("PR本文はGitHubの上限を超えない", () => {
  const many = Array.from({ length: 3000 }, (_, i) => ({ id: `n${i}`, category: "test-category", title: "長い題名".repeat(30), sourceUrl: `${OFFICIAL}${i}.pdf` }));
  const body = buildPrBody({ report: { categories: [] }, diff: diffWatchedRecords([], many), checks: [] });
  assert.ok(body.length <= MAX_BODY_CHARS + 200);
  assert.match(body, /ほか \d+件/);
});

check("PDFのURLにHTML（エラーページ等）が返った場合は取り込まない", () => {
  assert.match(assessDownloadedContent(`${OFFICIAL}a.pdf`, Buffer.from("<html>maintenance</html>"), "text/html"), /PDF/);
  assert.match(assessDownloadedContent(`${OFFICIAL}a.pdf`, Buffer.from("<html>"), null), /PDF/);
  assert.match(assessDownloadedContent(`${OFFICIAL}a.pdf`, Buffer.alloc(0), "application/pdf"), /0バイト/);
  assert.equal(assessDownloadedContent(`${OFFICIAL}a.pdf`, Buffer.from("%PDF-1.7\n..."), "application/pdf"), null);
  assert.equal(assessDownloadedContent(`${OFFICIAL}a.docx`, Buffer.from("PK..."), "application/vnd.openxmlformats-officedocument.wordprocessingml.document"), null);
});

check("一覧ページから0件・過半数が一度に消えた場合は削除検知を止める", () => {
  assert.ok(listingAnomalyReason({ detected: 0, existingCount: 10, missingCount: 10 }));
  assert.ok(listingAnomalyReason({ detected: 2, existingCount: 10, missingCount: 8 }));
  assert.equal(listingAnomalyReason({ detected: 10, existingCount: 10, missingCount: 1 }), null);
  assert.equal(listingAnomalyReason({ detected: 0, existingCount: 0, missingCount: 0 }), null);
  assert.equal(listingAnomalyReason({ detected: 1, existingCount: 2, missingCount: 2 }), null, "少数件では通常の削除検知（連続2回）に任せる");
});

console.log(`[test-bot-pr-safety] ${checks} checks, ${failures} failures`);
if (failures > 0) process.exit(1);
