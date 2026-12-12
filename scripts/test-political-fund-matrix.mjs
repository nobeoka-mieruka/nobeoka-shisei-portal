// TASK-263：人物×政治団体×年分の収録マトリクス（src/lib/politicalFundMatrix.ts）のテスト。
// 実データから集計し、区分どうしの整合（登録済み＝報告書のあるマス、原本照合済み⊇明細抽出済み 等）と、
// 関係を一次資料で確認していない人物を団体に結び付けていないことを確かめる。
//   node --experimental-strip-types scripts/test-political-fund-matrix.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildPoliticalFundMatrix, MATRIX_STATES } from "../src/lib/politicalFundMatrix.ts";

const read = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url), "utf8"));
const organizations = read("src/data/politicalFundOrganizations.json");
const reports = read("src/data/politicalFundReports.json");
const survey = read("src/data/politicalFundSurveyStatus.json");
const file = read("src/data/politicalFundTransactions.json");
const persons = [
  ...read("src/data/members.json").map((m) => ({ id: m.id, name: m.name, role: "現職議員", profileHref: `/members/${m.id}` })),
  ...read("src/data/formerMembers.json").map((m) => ({ id: m.id, name: m.name, role: "元議員", profileHref: "/members/former" })),
  ...read("src/data/archiveMayors.json").map((m) => ({ id: m.id, name: m.name, role: m.isCurrentMayor ? "現職市長" : "歴代市長", profileHref: `/mayors/${m.slug}` })),
];
const m = buildPoliticalFundMatrix({ persons, ds: { organizations, reports, survey }, file });

let pass = 0;
const fails = [];
const t = (name, fn) => { try { fn(); pass++; } catch (e) { fails.push(`${name}: ${e.message}`); } };
const cells = m.rows.flatMap((r) => r.organizations.flatMap((o) => o.cells));

t("全人物が行になる", () => assert.equal(m.persons, persons.length));
t("12区分がすべて数えられている", () => assert.deepEqual(Object.keys(m.counts), [...MATRIX_STATES]));
t("登録済み＝報告書のあるマス", () => assert.equal(m.counts["登録済み"], cells.filter((c) => c.reportId).length));
t("所在未確認＝報告書のないマス", () => assert.equal(m.counts["所在未確認"], cells.filter((c) => !c.reportId).length));
t("明細抽出済み・明細記載なし・収支0円は原本照合済みに含まれる", () => {
  for (const c of cells) for (const s of ["明細抽出済み", "明細記載なし", "収支0円"]) if (c.states.includes(s)) assert.ok(c.states.includes("原本照合済み"), c.reportId);
});
t("要旨のみのマスは原本閲覧可・原本照合済みにならない", () => {
  for (const c of cells) if (c.states.includes("要旨のみ")) assert.ok(!c.states.includes("原本閲覧可") && !c.states.includes("原本照合済み"), c.reportId);
});
t("関連未確認の人物は団体を持たない", () => {
  for (const r of m.rows) assert.equal(r.states.includes("関連未確認"), r.organizations.length === 0, r.person.id);
});
t("人物と団体の結び付けは relatedMemberId か調査記録の organizationLinks だけ", () => {
  const allowed = new Set([...organizations.filter((o) => o.relatedMemberId).map((o) => `${o.relatedMemberId}|${o.id}`), ...survey.organizationLinks.map((l) => `${l.politicianId}|${l.organizationId}`)]);
  for (const r of m.rows) for (const o of r.organizations) assert.ok(allowed.has(`${r.person.id}|${o.organizationId}`), `${r.person.id}|${o.organizationId}`);
});
t("訂正確認中は interYearDiscrepancy のある報告書の数と一致（関係のある人物ごとに数える）", () => {
  const disc = new Set(reports.filter((r) => r.interYearDiscrepancy).map((r) => r.id));
  for (const c of cells) assert.equal(c.states.includes("訂正確認中"), disc.has(c.reportId), c.reportId);
});
t("年分は連続し、重複しない", () => {
  for (const r of m.rows) for (const o of r.organizations) o.cells.forEach((c, i) => i && assert.equal(c.year, o.cells[i - 1].year + 1));
});

console.log(`[test-political-fund-matrix] 人物${m.persons}・団体を確認${m.personsWithOrganizations}人・組${m.personOrganizationPairs}・マス${m.cells}`);
console.log(MATRIX_STATES.map((s) => `${s}:${m.counts[s]}`).join(" "));
console.log(`[test-political-fund-matrix] ${pass}件成功`);
if (fails.length) { console.error(fails.join("\n")); process.exit(1); }
