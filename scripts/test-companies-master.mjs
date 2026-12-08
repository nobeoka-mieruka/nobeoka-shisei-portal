/**
 * 企業マスター（src/data/companies.json、TASK-265）の検証。
 * - ID の重複なし、法人番号は13桁でチェックデジットが正しい（国税庁の計算方法）
 * - 「確認済み」は法人番号・国税庁の出典URL・本店所在地（市区町村）が必須。「未確認」は法人番号を持たない
 * - 明細の法人（counterpartyKind: corporation）はすべて企業マスターに登録されている（登録漏れなし）
 * - 企業マスターの照合名は明細に実在する（推測で作った名前を置かない）
 * - 所在地は市区町村までで、番地（数字）を含まない
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const master = JSON.parse(readFileSync("src/data/companies.json", "utf8"));
const tx = JSON.parse(readFileSync("src/data/politicalFundTransactions.json", "utf8")).transactions;
let checks = 0;
const ok = (cond, msg) => {
  checks += 1;
  assert.ok(cond, msg);
};

/** 法人番号のチェックデジット（先頭1桁）。基礎番号12桁の下の桁から n 桁目に、奇数なら1・偶数なら2を掛けて合計し、9で割った余りを9から引く。 */
export function corporateNumberCheckDigit(base12) {
  let sum = 0;
  for (let n = 1; n <= 12; n += 1) sum += Number(base12[12 - n]) * (n % 2 === 1 ? 1 : 2);
  return 9 - (sum % 9);
}

ok(corporateNumberCheckDigit("350001007056") === 3, "チェックデジットの計算（3350001007056）");

const ids = new Set();
const allNames = new Set();
const txCorpNames = new Set(tx.filter((t) => t.counterpartyKind === "corporation").map((t) => t.counterpartyNameNormalized));
for (const c of master.companies) {
  ok(/^co-\d{3}$/.test(c.id), `${c.id}: ID の形式`);
  ok(!ids.has(c.id), `${c.id}: ID の重複`);
  ids.add(c.id);
  ok(["confirmed", "unconfirmed", "needs_review"].includes(c.verificationStatus), `${c.id}: verificationStatus`);
  ok(/^\d{4}-\d{2}-\d{2}$/.test(c.checkedAt), `${c.id}: checkedAt`);
  ok(typeof c.verificationNote === "string" && c.verificationNote.length > 0, `${c.id}: verificationNote`);
  if (c.corporateNumber !== null) {
    ok(/^\d{13}$/.test(c.corporateNumber), `${c.id}: 法人番号は13桁`);
    ok(Number(c.corporateNumber[0]) === corporateNumberCheckDigit(c.corporateNumber.slice(1)), `${c.id}: 法人番号のチェックデジット`);
  }
  if (c.verificationStatus === "confirmed") {
    ok(c.corporateNumber !== null, `${c.id}: 確認済みは法人番号が必須`);
    ok(c.sourceUrl === `https://www.houjin-bangou.nta.go.jp/henkorireki-johoto.html?selHouzinNo=${c.corporateNumber}`, `${c.id}: 確認済みの出典は国税庁の該当ページ`);
    ok(!!c.headOfficePrefecture && !!c.headOfficeMunicipality, `${c.id}: 確認済みは本店所在地（市区町村）が必須`);
  }
  if (c.verificationStatus === "unconfirmed") ok(c.corporateNumber === null, `${c.id}: 未確認は法人番号を持たない`);
  for (const v of [c.headOfficeMunicipality, ...(c.payeeMunicipalitiesInReports ?? [])]) {
    if (v) ok(!/[0-9０-９]/.test(v) && !/丁目|番地/.test(v), `${c.id}: 所在地は市区町村まで（番地を含めない）: ${v}`);
  }
  ok(Array.isArray(c.counterpartyNames) && c.counterpartyNames.length > 0, `${c.id}: counterpartyNames`);
  for (const n of c.counterpartyNames) {
    ok(txCorpNames.has(n), `${c.id}: 照合名「${n}」が明細に存在する`);
    ok(!allNames.has(n), `${c.id}: 照合名「${n}」が複数の企業に重複していない`);
    allNames.add(n);
  }
}
for (const n of txCorpNames) ok(allNames.has(n), `明細の法人「${n}」が企業マスターに登録されている`);

console.log(`[test-companies-master] ${checks} checks passed（企業 ${master.companies.length}社）`);
