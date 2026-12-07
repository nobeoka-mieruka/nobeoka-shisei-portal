/**
 * 政治資金の明細（src/data/politicalFundTransactions.json）と政治団体（politicalFundOrganizations.json）の
 * 名寄せ・紐付けの監査。scripts/validate-political-fund-transactions.mjs（形式・必須項目・金額照合）と重複しない
 * 「名称の正規化と名寄せの整合」「人物・団体の紐付けがIDで行われているか」を対象にする。
 *
 * 名称の正規化は画面と同じ src/lib/politicalFundTransactions.ts の normalizeCounterpartyName を使う
 * （監査と検索で別の規則を持たない）。
 *
 * 監査項目（code）：
 *   normalized-mismatch   counterpartyNameNormalized が、原本表記を正規化した結果と一致しない
 *   normalized-form       正規化名に空白・全角英数・法人格の略記（(株)・㈱・(有) 等）が残っている
 *   legal-form-variant    法人格を除いた名称が同じで、法人格の種類または前株・後株だけが異なる名称がある
 *                         （別会社の可能性もあるため自動で統合しない。原本・法人番号で確認して ACKNOWLEDGED に理由を書く）
 *   kind-conflict         同じ相手先（照合キー）が、法人と名称非掲載など別の相手先区分で登録されている
 *   alias-conflict        counterpartyAliases の別名が、別の相手先の名称と同じ
 *   corporate-number      同じ照合キーに異なる法人番号、または同じ法人番号に異なる名称
 *   politician-id         relatedPoliticianIds に、人物データに存在しないID（氏名の文字列など）が入っている
 *   politician-link       relatedPoliticianIds が、団体のIDの紐付け（relatedMemberId・organizationLinks）と一致しない
 *   name-only-link        政治団体に関係者の氏名（relatedPersonName）だけがあり、IDの紐付けがない
 *   person-name-mismatch  relatedPersonName と、IDで紐付いた人物の氏名（空白を除く）が一致しない（warning）
 *   org-alias-conflict    政治団体の名称・別表記が、別の政治団体の名称・別表記と同じ
 *   inter-group-by-name   相手先の名称が当サイト収録の政治団体と同じなのに interGroupTransferWith（ID）が無い・異なる
 *
 * 判定：error は終了コード1。ACKNOWLEDGED（key は `${code}:${対象}`）に確認済みの理由がある場合は acknowledged。
 * warning は終了コードに影響しない。このスクリプトはデータを書き換えない。
 *
 * 使い方：node --experimental-strip-types scripts/audit-political-fund-names.mjs [--json <出力先>]
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const readJson = (p) => JSON.parse(readFileSync(join(root, p), "utf8"));

const core = await import("../src/lib/politicalFundTransactions.ts");

/** 原本・法人番号で確認したうえで問題ないと判断したもの。key → 理由（確認した資料と確認日）。 */
export const ACKNOWLEDGED = {};

const NAMED = ["corporation", "political_group", "public_body", "organization"];
const ABBREVIATION_RE = /[(（][株有同資名]|㈱|㈲|^[株有][)）]|[(（](一社|一財|公社|公財|特非)[)）]/;
const fold = (s) => String(s ?? "").normalize("NFKC").replace(/[\s　]+/g, "");

export function auditNames({ file, organizations, survey, people }) {
  const findings = [];
  const add = (severity, code, target, message) => {
    const key = `${code}:${target}`;
    const reason = ACKNOWLEDGED[key];
    findings.push({ severity: reason && severity === "error" ? "acknowledged" : severity, code, target, message, ...(reason ? { reason } : {}) });
  };

  const peopleById = new Map(people.map((p) => [p.id, p]));
  const orgById = new Map(organizations.map((o) => [o.id, o]));
  const linksFor = (orgId) => {
    const ids = new Set();
    const o = orgById.get(orgId);
    if (o?.relatedMemberId) ids.add(o.relatedMemberId);
    for (const l of survey.organizationLinks ?? []) if (l.organizationId === orgId) ids.add(l.politicianId);
    return [...ids].sort();
  };

  // --- 相手先の名称 ---
  const byKey = new Map();
  const byCore = new Map();
  const byCorpNo = new Map();
  for (const t of file.transactions) {
    if (!NAMED.includes(t.counterpartyKind) || !t.counterpartyNameOriginal) continue;
    const n = core.normalizeCounterpartyName(t.counterpartyNameOriginal);
    if (t.counterpartyNameNormalized !== n.normalized)
      add("error", "normalized-mismatch", t.id, `正規化名「${t.counterpartyNameNormalized}」が原本表記「${t.counterpartyNameOriginal}」の正規化結果「${n.normalized}」と一致しません`);
    const norm = t.counterpartyNameNormalized ?? "";
    if (/[\s　]/.test(norm) || norm !== norm.normalize("NFKC") || ABBREVIATION_RE.test(norm))
      add("error", "normalized-form", t.id, `正規化名「${norm}」に空白・全角英数・法人格の略記が残っています`);
    const key = core.counterpartyKeyOf(t);
    const entry = byKey.get(key) ?? { kinds: new Set(), names: new Set(), originals: new Set(), corpNos: new Set(), ids: [] };
    entry.kinds.add(t.counterpartyKind);
    entry.names.add(norm);
    entry.originals.add(t.counterpartyNameOriginal);
    if (t.corporateNumber) entry.corpNos.add(t.corporateNumber);
    entry.ids.push(t.id);
    byKey.set(key, entry);
    const coreName = core.counterpartyCoreOf(n.key);
    const c = byCore.get(coreName) ?? new Map();
    c.set(norm, (c.get(norm) ?? 0) + 1);
    byCore.set(coreName, c);
    if (t.corporateNumber) {
      const s = byCorpNo.get(t.corporateNumber) ?? new Set();
      s.add(n.key);
      byCorpNo.set(t.corporateNumber, s);
    }
  }
  for (const [coreName, names] of byCore) {
    if (names.size > 1)
      add("error", "legal-form-variant", coreName, `法人格の表記だけが異なる名称があります：${[...names.keys()].map((n) => `「${n}」`).join("・")}（別会社か同一会社かを原本・法人番号で確認してください）`);
  }
  for (const [key, e] of byKey) {
    if (e.kinds.size > 1) add("error", "kind-conflict", key, `同じ相手先が複数の区分で登録されています：${[...e.kinds].join("・")}（${e.ids.slice(0, 5).join(", ")}）`);
    if (e.corpNos.size > 1) add("error", "corporate-number", key, `同じ名称に異なる法人番号：${[...e.corpNos].join("・")}`);
  }
  for (const [no, keys] of byCorpNo) if (keys.size > 1) add("error", "corporate-number", no, `同じ法人番号に異なる名称：${[...keys].join("・")}`);
  // 名称非掲載・個人の相手先に名称が残っていないか（法人と名称非掲載の両方に現れる名称の検出）
  const namedKeys = new Set(byKey.keys());
  for (const t of file.transactions) {
    if (NAMED.includes(t.counterpartyKind)) {
      for (const a of t.counterpartyAliases ?? []) {
        const k = core.normalizeCounterpartyName(a).key;
        if (k !== core.counterpartyKeyOf(t) && namedKeys.has(k)) add("error", "alias-conflict", t.id, `別名「${a}」が別の相手先の名称と同じです`);
      }
      continue;
    }
    const leaked = [t.counterpartyNameOriginal, t.counterpartyNameNormalized, ...(t.counterpartyAliases ?? [])].filter(Boolean);
    if (leaked.length) {
      const asCorp = leaked.some((n) => namedKeys.has(core.normalizeCounterpartyName(n).key));
      add("error", "kind-conflict", t.id, `${t.counterpartyKind} の相手先に名称が入っています${asCorp ? "（法人等として登録済みの名称と同じ）" : ""}`);
    }
  }

  // --- 人物の紐付け（IDだけで行う） ---
  for (const t of file.transactions) {
    for (const id of t.relatedPoliticianIds ?? [])
      if (!peopleById.has(id)) add("error", "politician-id", t.id, `relatedPoliticianIds に人物データにないID「${id}」があります（氏名の文字列で紐付けていないか確認）`);
    const expected = linksFor(t.organizationId);
    const actual = [...(t.relatedPoliticianIds ?? [])].sort();
    if (JSON.stringify(actual) !== JSON.stringify(expected))
      add("error", "politician-link", t.id, `relatedPoliticianIds（${actual.join(",") || "なし"}）が団体のIDの紐付け（${expected.join(",") || "なし"}）と一致しません`);
  }
  for (const o of organizations) {
    const ids = linksFor(o.id);
    if (o.relatedPersonName && ids.length === 0) add("error", "name-only-link", o.id, `関係者の氏名「${o.relatedPersonName}」だけがあり、IDの紐付けがありません`);
    for (const id of ids) if (!peopleById.has(id)) add("error", "politician-id", o.id, `紐付けのID「${id}」が人物データにありません`);
    if (o.relatedPersonName && ids.length > 0) {
      const names = ids.map((id) => fold(peopleById.get(id)?.name));
      if (!names.includes(fold(o.relatedPersonName)))
        add("warning", "person-name-mismatch", o.id, `relatedPersonName「${o.relatedPersonName}」が、IDで紐付いた人物の氏名（${ids.map((id) => peopleById.get(id)?.name ?? id).join("・")}）と一致しません（通称・旧姓の可能性。IDの紐付けが正）`);
    }
  }

  // --- 政治団体の名称・別表記 ---
  const orgNames = new Map();
  for (const o of organizations) {
    const aliases = Array.isArray(o.aliases) ? o.aliases.map((a) => a?.name).filter((n) => typeof n === "string" && n.trim()) : [];
    for (const n of [o.name, ...aliases]) {
      const k = fold(n);
      const owner = orgNames.get(k);
      if (owner && owner !== o.id) add("error", "org-alias-conflict", `${owner}/${o.id}`, `名称・別表記「${n}」が ${owner} と ${o.id} の両方にあります`);
      else orgNames.set(k, o.id);
    }
  }
  for (const t of file.transactions) {
    if (t.counterpartyKind !== "political_group" || !t.counterpartyNameNormalized) continue;
    const owner = orgNames.get(fold(t.counterpartyNameNormalized));
    if (owner && t.interGroupTransferWith !== owner)
      add("error", "inter-group-by-name", t.id, `相手先「${t.counterpartyNameNormalized}」は当サイト収録の政治団体 ${owner} と同名ですが、interGroupTransferWith（${t.interGroupTransferWith ?? "なし"}）で紐付いていません`);
    if (t.interGroupTransferWith && owner && owner !== t.interGroupTransferWith)
      add("error", "inter-group-by-name", t.id, `interGroupTransferWith（${t.interGroupTransferWith}）と相手先の名称の団体（${owner}）が異なります`);
  }

  const counts = { error: 0, warning: 0, acknowledged: 0 };
  for (const f of findings) counts[f.severity]++;
  return {
    findings,
    counts,
    stats: {
      transactions: file.transactions.length,
      namedCounterpartyKeys: byKey.size,
      organizations: organizations.length,
    },
  };
}

export function loadPeople() {
  const members = readJson("src/data/members.json");
  const formerMembers = readJson("src/data/formerMembers.json");
  const mayors = readJson("src/data/archiveMayors.json");
  let archiveProfiles = [];
  try {
    archiveProfiles = readJson("src/data/archiveMemberProfiles.json");
  } catch {
    archiveProfiles = [];
  }
  return [...members, ...formerMembers, ...mayors, ...(Array.isArray(archiveProfiles) ? archiveProfiles : [])]
    .filter((p) => p && typeof p.id === "string")
    .map((p) => ({ id: p.id, name: p.name ?? "" }));
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const result = auditNames({
    file: readJson("src/data/politicalFundTransactions.json"),
    organizations: readJson("src/data/politicalFundOrganizations.json"),
    survey: readJson("src/data/politicalFundSurveyStatus.json"),
    people: loadPeople(),
  });
  for (const f of result.findings) {
    const line = `[${f.severity}] ${f.code} ${f.target}: ${f.message}${f.reason ? `（確認済み：${f.reason}）` : ""}`;
    if (f.severity === "error") console.error(line);
    else console.log(line);
  }
  const jsonIdx = process.argv.indexOf("--json");
  if (jsonIdx > 0 && process.argv[jsonIdx + 1]) writeFileSync(resolve(process.argv[jsonIdx + 1]), `${JSON.stringify(result, null, 2)}\n`);
  console.log(
    `[audit-political-fund-names] transactions=${result.stats.transactions} namedCounterparties=${result.stats.namedCounterpartyKeys} organizations=${result.stats.organizations} error=${result.counts.error} warning=${result.counts.warning} acknowledged=${result.counts.acknowledged}`,
  );
  if (result.counts.error > 0) process.exitCode = 1;
}
