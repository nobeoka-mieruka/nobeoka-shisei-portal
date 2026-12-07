/**
 * 政治資金収支報告書の明細（src/data/politicalFundTransactions.json）の検証。
 * scripts/validate-political-funds.mjs の末尾から呼び出される（単独でも実行可）。
 *
 * error：
 *   - ID重複・形式不正、参照先（報告書・団体・政治家）が存在しない、報告書と団体・年の不一致
 *   - relatedPoliticianIds が ID の紐付け（relatedMemberId / organizationLinks）から導いた値と異なる
 *   - 区分・相手先種別・検証状態などの値が定義外
 *   - 個人・名称非掲載の相手先に名称が入っている／名称がある相手先に法人格・団体を示す語がない
 *   - 名称・目的・備考に住所らしき記載（丁目・番地等）がある
 *   - 金額が正の整数でない、日付が不正または対象年の外、URL・ページ番号が不正、ocrConfidenceが0〜1の外
 *   - 照合済み（verified）なのに verifiedAt がない
 *   - 確定値の明細合計が報告書の区分合計を超える
 *   - 収録範囲（coverage）が報告書ごとに1件になっていない
 * warning：
 *   - 報告書の区分合計が未登録（確認中）のため照合できない区分
 *
 * 使い方：node --experimental-strip-types scripts/validate-political-fund-transactions.mjs
 */
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const readJson = (p) => JSON.parse(readFileSync(join(root, p), "utf8"));

const data = readJson("src/data/politicalFundTransactions.json");
const reports = readJson("src/data/politicalFundReports.json");
const orgs = readJson("src/data/politicalFundOrganizations.json");
const survey = readJson("src/data/politicalFundSurveyStatus.json");
const { reconcileWithReports } = await import("../src/lib/politicalFundTransactions.ts");

const errors = [];
const warnings = [];

const INCOME = ["寄附（個人）", "寄附（法人その他の団体）", "寄附（政治団体）", "個人の負担する党費又は会費", "政治資金パーティー", "機関紙誌の発行その他の事業による収入", "借入金", "本部又は支部から供与された交付金", "その他の収入"];
const EXPENDITURE = ["人件費", "光熱水費", "備品・消耗品費", "事務所費", "組織活動費", "選挙関係費", "機関紙誌の発行その他の事業費", "調査研究費", "寄附・交付金", "その他の経費"];
const KINDS = ["corporation", "political_group", "public_body", "organization", "individual", "unclassified", "unknown"];
const NAMED = ["corporation", "political_group", "public_body", "organization"];
const LEGAL_RE = /株式会社|有限会社|合同会社|合資会社|合名会社|[（(][株有][）)]|㈱|㈲|^[株有][）)]|社団法人|財団法人|NPO法人|特定非営利活動法人|学校法人|医療法人|社会福祉法人|協同組合/;
const GROUP_RE = /党|支部|連合会|連盟|後援会|政治団体|の会$|会$/;
const PUBLIC_RE = /^(国|宮崎県|延岡市)|郵便局|市役所|県庁|税務署|法務局/;
const ORG_RE = /協会|組合|連合会|商工会議所|商工会/;
const SUMMARY_URL_RE = /^https:\/\/www\.pref\.miyazaki\.lg\.jp\/documents\/\d+\/[\w-]+\.pdf$/;
const ADDRESS_RE =/丁目|番地|\d+[-－ー]\d+[-－ー]\d+|〒/;

const reportById = new Map(reports.map((r) => [r.id, r]));
const orgIds = new Set(orgs.map((o) => o.id));
const yearOf = (fy) => {
  const m = /令和(\d+)年/.exec(fy ?? "");
  return m ? 2018 + Number(m[1]) : null;
};
const derivedPoliticians = (orgId) => {
  const ids = new Set();
  const o = orgs.find((x) => x.id === orgId);
  if (o?.relatedMemberId) ids.add(o.relatedMemberId);
  for (const l of survey.organizationLinks) if (l.organizationId === orgId) ids.add(l.politicianId);
  return [...ids].sort();
};
const coverageByReport = new Map();
for (const c of data.coverage) {
  if (coverageByReport.has(c.reportId)) errors.push(`coverage: ${c.reportId} が重複しています`);
  coverageByReport.set(c.reportId, c);
  if (!reportById.has(c.reportId)) errors.push(`coverage: 存在しない報告書 ${c.reportId}`);
  if (!["processed", "no-activity", "not-processed", "summary-income-only"].includes(c.status)) errors.push(`coverage: ${c.reportId} の status が不正（${c.status}）`);
}
for (const r of reports) if (!coverageByReport.has(r.id)) errors.push(`coverage: 報告書 ${r.id} の収録範囲がありません`);

const seen = new Set();
for (const t of data.transactions) {
  const tag = `transaction ${t.id}`;
  if (!/^pft-[a-z0-9-]+-\d{3}$/.test(t.id ?? "")) errors.push(`${tag}: id の形式が不正です`);
  if (seen.has(t.id)) errors.push(`${tag}: id が重複しています`);
  seen.add(t.id);
  const rep = reportById.get(t.reportId);
  if (!rep) {
    errors.push(`${tag}: reportId が存在しません（${t.reportId}）`);
    continue;
  }
  if (t.organizationId !== rep.organizationId) errors.push(`${tag}: organizationId が報告書の団体と一致しません`);
  if (!orgIds.has(t.organizationId)) errors.push(`${tag}: organizationId が存在しません`);
  if (t.fiscalYear !== yearOf(rep.fiscalYear)) errors.push(`${tag}: fiscalYear が報告書の年分と一致しません`);
  if (JSON.stringify([...t.relatedPoliticianIds].sort()) !== JSON.stringify(derivedPoliticians(t.organizationId)))
    errors.push(`${tag}: relatedPoliticianIds がIDの紐付けから導いた値と異なります`);
  const cov = coverageByReport.get(t.reportId);
  if (cov?.status === "summary-income-only") {
    // 県の公式「収支報告書の要旨」から転記した寄附（収入）だけを認める
    if (!SUMMARY_URL_RE.test(t.sourceUrl)) errors.push(`${tag}: 要旨由来の明細の sourceUrl が県の公式PDFではありません`);
    if (t.direction !== "income") errors.push(`${tag}: 要旨由来の明細は収入（寄附）だけです`);
  } else {
    if (t.sourceUrl !== rep.sourceUrl) errors.push(`${tag}: sourceUrl が報告書の出典と一致しません`);
    if (cov?.status !== "processed") errors.push(`${tag}: 収録範囲が processed でない報告書の明細です`);
  }
  if (!Number.isInteger(t.pageNumber) || t.pageNumber < 1 || (cov?.pdfPageCount && t.pageNumber > cov.pdfPageCount))
    errors.push(`${tag}: pageNumber が不正です（${t.pageNumber}）`);
  if (t.direction === "income") {
    if (!INCOME.includes(t.incomeCategory) || t.expenditureCategory !== null) errors.push(`${tag}: 収入区分が不正です`);
  } else if (t.direction === "expenditure") {
    if (!EXPENDITURE.includes(t.expenditureCategory) || t.incomeCategory !== null) errors.push(`${tag}: 支出費目が不正です`);
  } else errors.push(`${tag}: direction が不正です`);
  if (!KINDS.includes(t.counterpartyKind)) errors.push(`${tag}: counterpartyKind が不正です`);
  if (NAMED.includes(t.counterpartyKind)) {
    const n = t.counterpartyNameOriginal ?? "";
    if (!n || !t.counterpartyNameNormalized) errors.push(`${tag}: 名称がありません`);
    const ok =
      (t.counterpartyKind === "corporation" && LEGAL_RE.test(n)) ||
      (t.counterpartyKind === "political_group" && GROUP_RE.test(n)) ||
      (t.counterpartyKind === "public_body" && PUBLIC_RE.test(n)) ||
      (t.counterpartyKind === "organization" && (ORG_RE.test(n) || LEGAL_RE.test(n)));
    if (!ok) errors.push(`${tag}: 名称「${n}」に法人格・団体を示す語がありません（個人・屋号の可能性があるため名称を掲載できません）`);
    if (t.counterpartyLabel !== null) errors.push(`${tag}: 名称がある相手先に counterpartyLabel が入っています`);
  } else {
    if (t.counterpartyNameOriginal !== null || t.counterpartyNameNormalized !== null || t.counterpartyAliases.length)
      errors.push(`${tag}: 個人・名称非掲載の相手先に名称が入っています`);
    if (!t.counterpartyLabel) errors.push(`${tag}: counterpartyLabel がありません`);
  }
  for (const [field, value] of [["counterpartyNameOriginal", t.counterpartyNameOriginal], ["purpose", t.purpose], ["notes", t.notes]]) {
    if (value && ADDRESS_RE.test(value)) errors.push(`${tag}: ${field} に住所らしき記載があります`);
  }
  if (t.corporateNumber !== null && !/^\d{13}$/.test(t.corporateNumber)) errors.push(`${tag}: corporateNumber は13桁の数字です`);
  if (!Number.isInteger(t.amount) || t.amount <= 0) errors.push(`${tag}: amount は正の整数です`);
  if (t.date !== null) {
    const d = new Date(`${t.date}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(t.date) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== t.date)
      errors.push(`${tag}: date が不正です（${t.date}）`);
    else if (d.getUTCFullYear() !== t.fiscalYear) errors.push(`${tag}: date（${t.date}）が対象年（${t.fiscalYear}）の外です`);
  }
  if (!/^https:\/\//.test(t.sourceUrl)) errors.push(`${tag}: sourceUrl が https ではありません`);
  if (!["text", "ocr", "visual"].includes(t.extractionMethod)) errors.push(`${tag}: extractionMethod が不正です`);
  if (t.ocrConfidence !== null && !(t.ocrConfidence >= 0 && t.ocrConfidence <= 1)) errors.push(`${tag}: ocrConfidence は0〜1です`);
  if (!["verified", "unverified"].includes(t.verificationStatus)) errors.push(`${tag}: verificationStatus が不正です`);
  if (t.verificationStatus === "verified" && !/^\d{4}-\d{2}-\d{2}$/.test(t.verifiedAt ?? "")) errors.push(`${tag}: verified なのに verifiedAt がありません`);
  if (!["original", "corrected", "superseded"].includes(t.correctionStatus)) errors.push(`${tag}: correctionStatus が不正です`);
  if (t.interGroupTransferWith !== null && !orgIds.has(t.interGroupTransferWith)) errors.push(`${tag}: interGroupTransferWith が存在しない団体です`);
}

// 明細を持つ収録範囲（processed / summary-income-only）は itemizedLineCount が明細の件数と一致すること
const linesByReport = new Map();
for (const t of data.transactions) linesByReport.set(t.reportId, (linesByReport.get(t.reportId) ?? 0) + 1);
for (const c of data.coverage) {
  if (c.status === "processed" || c.status === "summary-income-only") {
    if (c.itemizedLineCount !== (linesByReport.get(c.reportId) ?? 0))
      errors.push(`coverage: ${c.reportId} の itemizedLineCount（${c.itemizedLineCount}）が明細の件数（${linesByReport.get(c.reportId) ?? 0}）と一致しません`);
  }
}

for (const r of reconcileWithReports({ file: data, reports, organizations: orgs, survey })) {
  if (r.status === "exceeds")
    errors.push(`照合: ${r.reportId} ${r.category} の明細合計（${r.itemizedTotal}円）が報告書の区分合計（${r.reportCategoryTotal}円）を超えています`);
  if (r.status === "category-total-unknown")
    warnings.push(`照合: ${r.reportId} ${r.category} は報告書の区分合計が未登録のため照合できません（明細合計 ${r.itemizedTotal}円）`);
}

for (const w of warnings) console.log(`[WARN] ${w}`);
for (const e of errors) console.error(`[ERR] ${e}`);
console.log(`[validate-political-fund-transactions] transactions=${data.transactions.length} errors=${errors.length} warnings=${warnings.length}`);
if (errors.length > 0) process.exitCode = 1;
