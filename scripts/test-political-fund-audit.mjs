/**
 * scripts/audit-political-fund-consistency.mjs と src/data/dataCorrections.json のテスト。
 *
 * 1. 監査ロジック：令和6年分で実際に起きた読み誤り（桁ずれ）と同じ形の架空データ（テスト専用、
 *    サイトには使わない）で、収支・内訳・繰越の連続性の不一致を検出できること。
 * 2. 実データ：politicalFundReports.json に、原本確認済み（ACKNOWLEDGED）以外の不一致が無いこと。
 * 3. 訂正記録：dataCorrections.json の必須項目・ID重複・日付・URL・関連ID（更新履歴・政治資金の報告書・
 *    議案）・誤りの所在の区分が正しいこと。公開文に内部用の英字項目名や "null" が含まれないこと。
 *
 * 使い方：node scripts/test-political-fund-audit.mjs
 */
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { auditPoliticalFundReports, describeDigitDifference, reiwaYear } from "./audit-political-fund-consistency.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const readJson = (p) => JSON.parse(readFileSync(join(root, p), "utf8"));

let passed = 0;
const test = (name, fn) => {
  try {
    fn();
    passed++;
  } catch (e) {
    console.error(`FAIL: ${name}`);
    throw e;
  }
};

// ---------- 1. 監査ロジック（架空のテスト用データ） ----------
const base = (over) => ({
  id: "t-r6",
  organizationId: "t-org",
  fiscalYear: "令和6年分",
  carriedOverFromPreviousYear: 400000,
  totalIncome: 60000,
  incomeBreakdown: { membershipFees: 0, donationsFromPoliticalOrganizations: 60000, other: null },
  totalExpenditure: 0,
  expenditureBreakdown: null,
  carriedOverToNextYear: 460000,
  notes: "",
  ...over,
});
const codes = (res, severity = "error") => res.findings.filter((f) => f.severity === severity).map((f) => `${f.code}:${f.reportId}`);

test("整合したデータは error なし", () => {
  const res = auditPoliticalFundReports([base(), base({ id: "t-r7", fiscalYear: "令和7年分", carriedOverFromPreviousYear: 460000, carriedOverToNextYear: 520000 })], { acknowledged: {} });
  assert.equal(res.summary.error, 0);
  assert.equal(res.checked.continuity, 1);
});

test("前年繰越の桁ずれ（40,000円と読み誤り）を収支の不一致として検出", () => {
  const res = auditPoliticalFundReports([base({ carriedOverFromPreviousYear: 40000 })], { acknowledged: {} });
  assert.deepEqual(codes(res), ["balance:t-r6"]);
});

test("本年収入額だけ1桁多い（600,000円）と内訳・収支の両方で検出", () => {
  const full = { membershipFees: 0, donationsFromPoliticalOrganizations: 60000, other: 0 };
  const res = auditPoliticalFundReports([base({ totalIncome: 600000, incomeBreakdown: full })], { acknowledged: {} });
  assert.ok(codes(res).includes("balance:t-r6"));
  assert.ok(codes(res).includes("incomeBreakdown:t-r6"));
  // 内訳の一部が未登録でも、桁違いの関係なら warning にする
  const partial = auditPoliticalFundReports([base({ totalIncome: 600000, carriedOverToNextYear: 1000000 })], { acknowledged: {} });
  assert.ok(codes(partial, "warning").includes("incomeBreakdown:t-r6"));
});

test("年度間の繰越額の不一致を検出し、確認済みリストにあれば acknowledged になる", () => {
  const reports = [base(), base({ id: "t-r7", fiscalYear: "令和7年分", carriedOverFromPreviousYear: 3460000, carriedOverToNextYear: 3520000 })];
  assert.deepEqual(codes(auditPoliticalFundReports(reports, { acknowledged: {} })), ["continuity:t-r7"]);
  const ack = auditPoliticalFundReports(reports, { acknowledged: { "continuity:t-r7": "テスト" } });
  assert.equal(ack.summary.error, 0);
  assert.equal(ack.summary.acknowledged, 1);
});

test("注記の収入総額と前年繰越＋本年収入の不一致を検出", () => {
  const res = auditPoliticalFundReports([base({ notes: "原本の収入総額46,000円" })], { acknowledged: {} });
  assert.deepEqual(codes(res), ["grossIncome:t-r6"]);
});

test("未登録の値は推測で補完せず info として扱う", () => {
  const res = auditPoliticalFundReports(
    [base({ carriedOverToNextYear: null }), base({ id: "t-r7", fiscalYear: "令和7年分", carriedOverFromPreviousYear: 460000, carriedOverToNextYear: 520000 })],
    { acknowledged: {} },
  );
  assert.equal(res.summary.error, 0);
  assert.ok(codes(res, "info").includes("continuity:t-r7"));
  assert.ok(codes(res, "info").includes("balance:t-r6"));
});

test("負数・小数は amountFormat の error", () => {
  const res = auditPoliticalFundReports([base({ totalExpenditure: -1, carriedOverToNextYear: 460001 })], { acknowledged: {} });
  assert.ok(codes(res).includes("amountFormat:t-r6"));
});

test("桁ずれの説明", () => {
  assert.match(describeDigitDifference(40000, 400000), /桁/);
  assert.match(describeDigitDifference(368644, 3368644), /先頭/);
  assert.match(describeDigitDifference(62253, 62553), /1桁/);
  assert.equal(describeDigitDifference(5, 5), null);
  assert.equal(reiwaYear("令和7年分"), 7);
});

// ---------- 2. 実データ ----------
const reports = readJson("src/data/politicalFundReports.json");
test("politicalFundReports.json に未確認の不一致がない", () => {
  const res = auditPoliticalFundReports(reports);
  const errors = res.findings.filter((f) => f.severity === "error");
  assert.equal(errors.length, 0, errors.map((f) => `${f.code} ${f.reportId}: ${f.message}`).join("\n"));
});

test("2026-12-02に訂正した読み誤り（訂正前の値）を実データに戻すと検出できる", () => {
  const reverted = structuredClone(reports);
  const set = (id, o) => Object.assign(reverted.find((x) => x.id === id), o);
  set("pfr-pf-org-011-r6", { carriedOverFromPreviousYear: 40000, carriedOverToNextYear: 100000 });
  set("pfr-pf-org-021-r6", { carriedOverFromPreviousYear: 22530, totalIncome: 600000, carriedOverToNextYear: 622530 });
  const res = auditPoliticalFundReports(reverted);
  const errs = codes(res);
  assert.ok(errs.includes("continuity:pfr-pf-org-011-r7"));
  assert.ok(errs.includes("continuity:pfr-pf-org-021-r7"));
});

// ---------- 3. 訂正記録 ----------
const corrections = readJson("src/data/dataCorrections.json");
const updateIds = new Set(readJson("src/data/updateHistory.json").map((u) => u.id));
const reportIds = new Set([...reports.map((r) => r.id), ...readJson("src/data/politicalFundOrganizations.json").map((o) => o.id)]);
const billVotesRaw = readJson("src/data/billVotes.json");
const billIds = new Set((Array.isArray(billVotesRaw) ? billVotesRaw : Object.values(billVotesRaw).find(Array.isArray) ?? []).map((b) => b.id));
const KINDS = new Set(["当サイトの誤り", "公式資料の訂正・差し替え"]);
const SITE_ERROR_TYPES = new Set(["転記・読み取り", "集計・算定", "説明文・表示", "出典情報"]);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const validDate = (d) => DATE_RE.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().startsWith(d);
const todayJst = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
const nonEmpty = (s) => typeof s === "string" && s.trim() !== "";

test("訂正記録の構造と関連ID", () => {
  assert.ok(Array.isArray(corrections) && corrections.length > 0);
  const seen = new Set();
  for (const c of corrections) {
    const tag = c.id;
    assert.match(c.id, /^corr-\d{3}$/, `${tag}: ID形式`);
    assert.ok(!seen.has(c.id), `${tag}: ID重複`);
    seen.add(c.id);
    assert.ok(validDate(c.correctedDate), `${tag}: 訂正日`);
    assert.ok(c.correctedDate <= todayJst, `${tag}: 訂正日が未来`);
    assert.ok(KINDS.has(c.correctionKind), `${tag}: 誤りの所在`);
    if (c.correctionKind === "当サイトの誤り") {
      assert.ok(SITE_ERROR_TYPES.has(c.siteErrorType), `${tag}: 当サイトの誤りの種類`);
      assert.equal(c.officialRevision, undefined, `${tag}: 当サイトの誤りに公式資料の訂正情報がある`);
    } else {
      assert.equal(c.siteErrorType, undefined, `${tag}: 公式資料の訂正に当サイトの誤りの種類がある`);
      assert.ok(c.officialRevision && nonEmpty(c.officialRevision.publisher) && nonEmpty(c.officialRevision.revisedDocumentTitle), `${tag}: 公式資料の訂正情報`);
      if (c.officialRevision.revisionDate !== undefined) assert.ok(validDate(c.officialRevision.revisionDate), `${tag}: 公式資料の訂正日`);
    }
    for (const k of ["target", "reason", "impactScope", "updateHistoryId"]) assert.ok(nonEmpty(c[k]), `${tag}: ${k} が空`);
    assert.ok(updateIds.has(c.updateHistoryId), `${tag}: 更新履歴 ${c.updateHistoryId} が存在しない`);
    assert.ok(Array.isArray(c.changes) && c.changes.length > 0, `${tag}: 訂正内容`);
    for (const ch of c.changes) {
      assert.ok(nonEmpty(ch.item) && nonEmpty(ch.before) && nonEmpty(ch.after), `${tag}: 訂正前後の値`);
      assert.notEqual(ch.before, ch.after, `${tag}: 訂正前後が同じ`);
    }
    assert.ok(Array.isArray(c.primarySources) && c.primarySources.length > 0, `${tag}: 一次資料`);
    for (const s of c.primarySources) {
      assert.ok(nonEmpty(s.title), `${tag}: 一次資料名`);
      if (s.url !== undefined) assert.ok(/^https:\/\/[^\s]+$/.test(s.url), `${tag}: 一次資料URL ${s.url}`);
    }
    assert.ok(Array.isArray(c.affectedPages) && c.affectedPages.length > 0, `${tag}: 影響ページ`);
    for (const p of c.affectedPages) assert.ok(nonEmpty(p.label) && /^\/[^\s]*$/.test(p.path), `${tag}: 影響ページのパス ${p.path}`);
    for (const rid of c.targetRecordIds) {
      assert.ok(reportIds.has(rid) || billIds.has(rid), `${tag}: 対象ID ${rid} が存在しない`);
    }
    // 公開文：内部の英字項目名や "null" を出さない
    const publicText = [c.target, c.reason, c.impactScope, ...c.changes.flatMap((x) => [x.item, x.before, x.after]), ...c.primarySources.flatMap((s) => [s.title, s.location ?? ""]), ...c.affectedPages.map((p) => p.label)].join(" ");
    assert.ok(!/\bnull\b|undefined|[a-z]+[A-Z][a-zA-Z]+/.test(publicText), `${tag}: 公開文に内部表記が含まれる`);
  }
});

test("政治資金の訂正記録は、訂正後の値が現在の登録値と一致する", () => {
  const FIELD_BY_ITEM = {
    前年繰越額: "carriedOverFromPreviousYear",
    翌年繰越額: "carriedOverToNextYear",
    "本年の収入額（政治団体からの寄附）": "totalIncome",
  };
  const parseYen = (s) => Number(String(s).replace(/[,円]/g, ""));
  for (const c of corrections) {
    for (const rid of c.targetRecordIds.filter((id) => reportIds.has(id))) {
      const r = reports.find((x) => x.id === rid);
      for (const ch of c.changes) {
        const field = FIELD_BY_ITEM[ch.item];
        if (!field) continue;
        assert.equal(r[field], parseYen(ch.after), `${c.id} ${rid} ${ch.item}`);
      }
    }
  }
});

test("訂正記録の作成元ファイルが存在する", () => {
  assert.ok(existsSync(join(root, "src/types/dataCorrection.ts")));
});

console.log(`[test-political-fund-audit] ${passed} tests passed`);
