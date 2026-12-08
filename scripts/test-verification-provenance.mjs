/**
 * 機械抽出と人による確認の分離（2026-12-08 夜間セッション2・優先2）。
 * - PDFからの自動抽出（extract-council-pdf-data.mjs）が lastVerified（最終確認日）を付けないこと
 * - 人の承認（approve-council-data.mjs）だけが humanVerifiedAt を付けること
 * - 自動抽出で形式チェックを通過した議案は「自動検証済み」と表示され、「人による確認済み」にならないこと
 * - 既存データの確認状態を書き換えていないこと（段階は既存項目から読み取るだけ）
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const { billVerificationStage, billDateLabel, councilDocumentDateLabel, VERIFICATION_STAGE_LABEL } = await import(
  "../src/lib/verificationProvenance.ts"
);
let n = 0;
const ok = (c, m) => {
  n += 1;
  assert.ok(c, m);
};

const extractor = read("scripts/extract-council-pdf-data.mjs");
const candidateBlock = extractor.slice(extractor.indexOf("const candidateFields = {"), extractor.indexOf("candidateFields.summary ="));
ok(candidateBlock.length > 0, "抽出結果の組み立て部分がある");
ok(!/lastVerified\s*:/.test(candidateBlock), "機械抽出は lastVerified（最終確認日）を付けない");
ok(/autoCheckedAt\s*:/.test(candidateBlock), "形式チェックの通過日は autoCheckedAt に分ける");
ok(!/humanVerifiedAt/.test(extractor), "機械抽出は humanVerifiedAt を付けない");
ok(/bill\.humanVerifiedAt = todayIso\(\)/.test(read("scripts/approve-council-data.mjs")), "人の承認で humanVerifiedAt を付ける");

ok(billVerificationStage({ extractionSource: "automatic", verificationStatus: "verified" }) === "auto-checked", "自動抽出＋形式チェック通過＝自動検証済み");
ok(billVerificationStage({ extractionSource: "automatic", verificationStatus: "pending" }) === "unverified", "自動抽出＋確認待ち＝未確認");
ok(
  billVerificationStage({ extractionSource: "automatic", verificationStatus: "verified", humanVerifiedAt: "2026-12-08" }) === "human-verified",
  "人の承認記録があれば人による確認済み",
);
ok(billVerificationStage({ extractionSource: "manual", verificationStatus: "verified" }) === "human-verified", "手入力の確認済み＝人による確認済み");
ok(billDateLabel({ extractionSource: "automatic" }) === "最終処理日（自動）", "自動抽出の日付は最終確認日と表示しない");
ok(billDateLabel({ extractionSource: "manual" }) === "最終確認日", "手入力は最終確認日");
ok(councilDocumentDateLabel({ verificationStatus: "自動取得" }) !== "最終確認日", "自動取得した資料の日付は最終確認日と表示しない");
ok(Object.keys(VERIFICATION_STAGE_LABEL).length === 8, "8段階を区別する");

const bills = JSON.parse(read("src/data/billVotes.json"));
const stages = {};
for (const b of bills) stages[billVerificationStage(b)] = (stages[billVerificationStage(b)] ?? 0) + 1;
const autoVerified = bills.filter((b) => b.extractionSource === "automatic" && (b.verificationStatus ?? "verified") === "verified" && !b.humanVerifiedAt);
ok(stages["auto-checked"] === autoVerified.length, "自動抽出の確認済みはすべて自動検証済みとして表示");
ok(!bills.some((b) => b.extractionSource === "automatic" && b.humanVerifiedAt && b.humanVerifiedAt === b.extractedAt && !b.reviewedBy), "抽出日と同じ人による確認日（機械による付与の疑い）が無い");
console.log(`[test-verification-provenance] ${n} checks passed ${JSON.stringify(stages)}`);
