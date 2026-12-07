/**
 * 名寄せ監査（scripts/audit-political-fund-names.mjs）のテスト。
 * 実データで error が0件であることと、わざと崩したデータで各監査項目が検出されることを確かめる。
 *
 * 使い方：node --experimental-strip-types scripts/test-political-fund-names.mjs
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const readJson = (p) => JSON.parse(readFileSync(join(root, p), "utf8"));
const { auditNames, loadPeople } = await import("./audit-political-fund-names.mjs");

const base = {
  file: readJson("src/data/politicalFundTransactions.json"),
  organizations: readJson("src/data/politicalFundOrganizations.json"),
  survey: readJson("src/data/politicalFundSurveyStatus.json"),
  people: loadPeople(),
};
const codes = (r) => new Set(r.findings.filter((f) => f.severity === "error").map((f) => f.code));
const withTx = (mutate) => ({ ...base, file: { ...base.file, transactions: base.file.transactions.map((t, i) => mutate(t, i) ?? t) } });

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

const corpIdx = base.file.transactions.findIndex((t) => t.counterpartyKind === "corporation");
const corp = base.file.transactions[corpIdx];
const indIdx = base.file.transactions.findIndex((t) => t.counterpartyKind === "individual");

test("実データでは error が0件", () => {
  const r = auditNames(base);
  assert.equal(r.counts.error, 0, JSON.stringify(r.findings.filter((f) => f.severity === "error"), null, 2));
});
test("正規化名が原本表記の正規化結果と違えば normalized-mismatch", () => {
  const r = auditNames(withTx((t, i) => (i === corpIdx ? { ...t, counterpartyNameNormalized: `${t.counterpartyNameNormalized}X` } : null)));
  assert.ok(codes(r).has("normalized-mismatch"));
});
test("正規化名に略記・空白が残れば normalized-form", () => {
  const r = auditNames(withTx((t, i) => (i === corpIdx ? { ...t, counterpartyNameOriginal: "（株）テスト商事", counterpartyNameNormalized: "(株) テスト商事" } : null)));
  assert.ok(codes(r).has("normalized-form"));
});
test("法人格の表記だけが異なる名称は legal-form-variant（株式会社○○と有限会社○○）", () => {
  const core = corp.counterpartyNameNormalized.replace(/株式会社|有限会社/, "");
  const other = corp.counterpartyNameNormalized.startsWith("有限会社") ? `株式会社${core}` : `有限会社${core}`;
  const r = auditNames(withTx((t, i) => (i === corpIdx ? { ...t, counterpartyNameOriginal: other, counterpartyNameNormalized: other } : null)));
  assert.ok(codes(r).has("legal-form-variant"));
});
test("前株・後株の違いも legal-form-variant として表示上の名称の不統一を検出", () => {
  const core = corp.counterpartyNameNormalized.replace(/^(株式会社|有限会社)/, "");
  const form = corp.counterpartyNameNormalized.match(/^(株式会社|有限会社)/)?.[1] ?? "株式会社";
  const back = `${core}${form}`;
  const r = auditNames(withTx((t, i) => (i === corpIdx ? { ...t, counterpartyNameOriginal: back, counterpartyNameNormalized: back } : null)));
  assert.ok(codes(r).has("legal-form-variant"));
});
test("個人・名称非掲載の相手先に法人名が入れば kind-conflict", () => {
  const r = auditNames(withTx((t, i) => (i === indIdx ? { ...t, counterpartyNameOriginal: corp.counterpartyNameOriginal } : null)));
  assert.ok(codes(r).has("kind-conflict"));
});
test("relatedPoliticianIds に氏名の文字列が入れば politician-id と politician-link", () => {
  const r = auditNames(withTx((t, i) => (i === 0 ? { ...t, relatedPoliticianIds: ["稲田 雅之"] } : null)));
  assert.ok(codes(r).has("politician-id"));
  assert.ok(codes(r).has("politician-link"));
});
test("政治団体に氏名だけがありIDの紐付けがなければ name-only-link", () => {
  const orgs = base.organizations.map((o, i) => (i === 1 ? { ...o, relatedMemberId: null } : o));
  const r = auditNames({ ...base, organizations: orgs, file: { ...base.file, transactions: [] } });
  assert.ok(codes(r).has("name-only-link"));
});
test("政治団体の別表記が別団体の名称と同じなら org-alias-conflict", () => {
  const orgs = base.organizations.map((o, i) => (i === 2 ? { ...o, aliases: [{ name: base.organizations[3].name }] } : o));
  const r = auditNames({ ...base, organizations: orgs });
  assert.ok(codes(r).has("org-alias-conflict"));
});
test("相手先が収録済みの政治団体と同名なのにIDで紐付いていなければ inter-group-by-name", () => {
  const gIdx = base.file.transactions.findIndex((t) => t.counterpartyKind === "political_group");
  const orgName = base.organizations[0].name;
  const r = auditNames(withTx((t, i) => (i === gIdx ? { ...t, counterpartyNameOriginal: orgName, counterpartyNameNormalized: orgName, interGroupTransferWith: null } : null)));
  assert.ok(codes(r).has("inter-group-by-name"));
});

console.log(`[test-political-fund-names] ${passed} tests passed`);
