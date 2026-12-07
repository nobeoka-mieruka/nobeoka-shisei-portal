/**
 * 政治資金の統合検索（人物・相手先・政治団体・区分・年・金額）と、ルールベースの自然文解析、
 * 人物／相手先／政治団体ビュー、資金の流れのグラフを作る純粋関数群。外部のAI APIは使わない。
 *
 * このファイルもJSONを直接importしない（scripts/test-political-fund-transactions.mjs から直接検証する）。
 *
 * 【方針】
 * ・人物は members / formerMembers / archiveMayors のIDで扱う。名字だけ・同姓同名など候補が複数ある場合は
 *   needsDisambiguation=true で全候補を返し、勝手に1人へ決めない。
 * ・金額は政治団体のお金であり、本人の個人収入ではない（画面にもそう表示する）。
 * ・複数年の収入合計は「本年の収入額」（totalIncome）だけを足し、前年繰越額を新たな収入として数えない。
 */
import type { PoliticalFundReport } from "../types";
import type { PoliticalFundCounterpartyKind, PoliticalFundTransaction } from "../types/politicalFundTransactions";
import {
  EMPTY_RESULT_MESSAGE,
  EXPENDITURE_CATEGORY_TO_BREAKDOWN,
  aggregateByCounterparty,
  buildResultMeta,
  categoryOf,
  commonCounterparties,
  counterpartyCoreOf,
  counterpartyDisplayName,
  counterpartyKeyOf,
  foldText,
  isConfirmed,
  isDonation,
  matchesFilters,
  namedCounterparties,
  normalizeCounterpartyName,
  organizationIdsForPolitician,
  politicianIdsForOrganization,
  reportYear,
  resolveYears,
  searchTransactions,
} from "./politicalFundTransactions.ts";
import type {
  AmountBucket,
  CommonCounterparty,
  CounterpartyAggregate,
  ResultMeta,
  TransactionDataset,
  TransactionFilters,
  YearFilter,
} from "./politicalFundTransactions.ts";

export type PersonRole = "current-member" | "former-member" | "current-mayor" | "former-mayor";

export interface PersonEntry {
  id: string;
  name: string;
  nameKana: string | null;
  role: PersonRole;
  profileHref: string;
}

export interface UnifiedDataset extends TransactionDataset {
  people: PersonEntry[];
}

// ---------------------------------------------------------------------------
// エンティティ認識
// ---------------------------------------------------------------------------

export interface PersonCandidate {
  id: string;
  name: string;
  role: PersonRole;
  matchedBy: "full-name" | "kana" | "surname" | "surname-kana" | "organization";
  hasLinkedOrganization: boolean;
}

export interface PersonMention {
  text: string;
  candidates: PersonCandidate[];
  needsDisambiguation: boolean;
  roleHint: "member" | "mayor" | null;
}

export interface CounterpartyMention {
  text: string;
  keys: string[];
  displayNames: string[];
}

export interface OrganizationMention {
  text: string;
  organizationIds: string[];
}

export interface AmountCondition {
  minAmount: number | null;
  maxAmount: number | null;
  text: string;
}

export interface ResolvedEntities {
  people: PersonMention[];
  counterparties: CounterpartyMention[];
  organizations: OrganizationMention[];
  incomeCategories: string[];
  expenditureCategories: string[];
  purposeKeywords: string[];
  years: YearFilter | null;
  amount: AmountCondition | null;
  flow: TransactionFilters["flow"] | null;
  needsDisambiguation: boolean;
}

const SPACE_RE = /[\s　]+/g;
const stripSpaces = (s: string) => s.replace(SPACE_RE, "");

/** 支出費目の言い換え（費目名そのもの以外）。 */
const EXPENDITURE_SYNONYMS: ReadonlyArray<[RegExp, string]> = [
  [/事務所費|家賃|賃料/, "事務所費"],
  [/人件費/, "人件費"],
  [/光熱水費/, "光熱水費"],
  [/備品|消耗品/, "備品・消耗品費"],
  [/組織活動費/, "組織活動費"],
  [/選挙関係費|選挙費/, "選挙関係費"],
  [/機関紙|宣伝事業費|事業費/, "機関紙誌の発行その他の事業費"],
  [/調査研究費/, "調査研究費"],
  [/寄附・交付金|交付金/, "寄附・交付金"],
  [/その他の経費/, "その他の経費"],
];

/** 支出の目的に含まれる語として扱う言い換え（費目ではない）。 */
const PURPOSE_KEYWORDS: ReadonlyArray<[RegExp, string]> = [
  [/印刷/, "印刷"],
  [/名刺/, "名刺"],
  [/看板/, "看板"],
  [/ホームページ|HP/i, "ホームページ"],
  [/リーフレット|パンフレット|チラシ/, "リーフレット"],
  [/議会だより|広報誌|後援会だより|通信/, "広報"],
  [/デザイン/, "デザイン"],
  [/地図/, "地図"],
];

const INCOME_SYNONYMS: ReadonlyArray<[RegExp, string]> = [
  [/借入/, "借入金"],
  [/会費|党費/, "個人の負担する党費又は会費"],
  [/パーティー/, "政治資金パーティー"],
];

const KANJI_DIGITS: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };

function parseCount(s: string): number {
  if (/^\d+$/.test(s)) return Number(s);
  return KANJI_DIGITS[s] ?? Number.NaN;
}

function parseYen(num: string, unit: string | undefined): number {
  const n = Number(num.replace(/[,，]/g, ""));
  if (unit === "万") return Math.round(n * 10000);
  if (unit === "千") return Math.round(n * 1000);
  if (unit === "億") return Math.round(n * 100000000);
  return Math.round(n);
}

function parseAmount(text: string): AmountCondition | null {
  const re = /(\d[\d,，]*(?:\.\d+)?)\s*(万|千|億)?\s*円?\s*(以上|超|未満|以下)/g;
  let minAmount: number | null = null;
  let maxAmount: number | null = null;
  const parts: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const yen = parseYen(m[1], m[2]);
    parts.push(m[0]);
    if (m[3] === "以上") minAmount = yen;
    else if (m[3] === "超") minAmount = yen + 1;
    else if (m[3] === "未満") maxAmount = yen - 1;
    else maxAmount = yen;
  }
  return parts.length ? { minAmount, maxAmount, text: parts.join(" ") } : null;
}

function parseYears(text: string): YearFilter | null {
  const last = /(?:過去|直近|最近)\s*(\d+|[一二三四五六七八九十])\s*年/.exec(text);
  if (last) {
    const n = parseCount(last[1]);
    if (n <= 3) return "last3";
    return "last5";
  }
  const reiwa = /令和\s*(\d+|元)\s*年/.exec(text);
  if (reiwa) return 2018 + (reiwa[1] === "元" ? 1 : Number(reiwa[1]));
  const western = /(20\d{2})\s*年/.exec(text);
  if (western) return Number(western[1]);
  return null;
}

function parseFlow(text: string): TransactionFilters["flow"] | null {
  if (/寄附|寄付|献金/.test(text)) return "donations";
  if (/支払|支出|払っ|払い/.test(text)) return "expenditure";
  if (/収入/.test(text)) return "income";
  return null;
}

/** 人物の候補を作るための表記（氏名・かな・名字・名字かな）。 */
function personForms(p: PersonEntry): Array<[string, PersonCandidate["matchedBy"]]> {
  const forms: Array<[string, PersonCandidate["matchedBy"]]> = [[stripSpaces(p.name), "full-name"]];
  const [surname] = p.name.split(SPACE_RE);
  if (surname && surname !== stripSpaces(p.name)) forms.push([surname, "surname"]);
  if (p.nameKana) {
    forms.push([stripSpaces(p.nameKana), "kana"]);
    const [kanaSurname] = p.nameKana.split(SPACE_RE);
    if (kanaSurname && kanaSurname.length >= 2) forms.push([kanaSurname, "surname-kana"]);
  }
  return forms;
}

export function resolveEntities(ds: UnifiedDataset, input: string): ResolvedEntities {
  let text = input.normalize("NFKC");
  // 1) 政治団体名（団体名は人物名より長く具体的なので先に照合し、照合した部分は以降の照合から外す）
  const organizations: OrganizationMention[] = [];
  for (const o of [...ds.organizations].sort((a, b) => b.name.length - a.name.length)) {
    const name = stripSpaces(o.name.normalize("NFKC"));
    if (name && stripSpaces(text).includes(name)) {
      organizations.push({ text: o.name, organizationIds: [o.id] });
      text = text.replace(new RegExp(name.split("").join("[\\s\\u3000]*")), " ");
    }
  }
  // 2) 相手先（明細データ内の名称）
  const counterparties: CounterpartyMention[] = [];
  const folded = foldText(text);
  const named = namedCounterparties(ds);
  const hits = new Map<string, { keys: Set<string>; names: Set<string> }>();
  for (const c of named) {
    const core = counterpartyCoreOf(c.key);
    const forms = [foldText(c.displayName), ...c.aliases.map((a) => foldText(normalizeCounterpartyName(a).normalized)), core];
    const hit = forms.find((f) => f.length >= 2 && folded.includes(f));
    if (!hit) continue;
    const bucket = hits.get(core) ?? { keys: new Set<string>(), names: new Set<string>() };
    bucket.keys.add(c.key);
    bucket.names.add(c.displayName);
    hits.set(core, bucket);
  }
  for (const [core, b] of hits) {
    counterparties.push({ text: core, keys: [...b.keys].sort(), displayNames: [...b.names] });
    // 照合済みの相手先名は人物照合から外す（例：社名に含まれる名字で人物を誤認しない）
    text = foldText(text).replace(core, " ");
  }
  // 3) 人物
  const people: PersonMention[] = [];
  const compact = stripSpaces(text);
  const byForm = new Map<string, PersonCandidate[]>();
  for (const p of ds.people) {
    for (const [form, matchedBy] of personForms(p)) {
      if (form.length < 2 || !compact.includes(form)) continue;
      const list = byForm.get(form) ?? [];
      if (!list.some((c) => c.id === p.id)) {
        list.push({ id: p.id, name: p.name, role: p.role, matchedBy, hasLinkedOrganization: organizationIdsForPolitician(ds, p.id).length > 0 });
      }
      byForm.set(form, list);
    }
  }
  // 長い表記（フルネーム）に含まれる短い表記（名字）は、同じ人物なら重複として捨てる
  const forms = [...byForm.keys()].sort((a, b) => b.length - a.length);
  const consumed: string[] = [];
  for (const form of forms) {
    if (consumed.some((c) => c.includes(form))) continue;
    consumed.push(form);
    let candidates = byForm.get(form) ?? [];
    const after = compact.slice(compact.indexOf(form) + form.length);
    const roleHint = /^(?:議員|市議|前議員|元議員)/.test(after) ? "member" : /^(?:市長|前市長|元市長)/.test(after) ? "mayor" : null;
    if (roleHint === "member") candidates = candidates.filter((c) => c.role === "current-member" || c.role === "former-member");
    if (roleHint === "mayor") candidates = candidates.filter((c) => c.role === "current-mayor" || c.role === "former-mayor");
    if (!candidates.length) continue;
    people.push({ text: form, candidates, needsDisambiguation: candidates.length > 1, roleHint });
  }
  // 「市長」だけの指定（氏名なし）は現職市長
  if (!people.length && /現職?市長|市長の/.test(stripSpaces(input)) && !/元市長|前市長/.test(input)) {
    const mayor = ds.people.find((p) => p.role === "current-mayor");
    if (mayor) {
      people.push({
        text: "市長",
        candidates: [{ id: mayor.id, name: mayor.name, role: mayor.role, matchedBy: "full-name", hasLinkedOrganization: organizationIdsForPolitician(ds, mayor.id).length > 0 }],
        needsDisambiguation: false,
        roleHint: "mayor",
      });
    }
  }
  // 4) 区分・目的・年・金額・向き
  const src = input.normalize("NFKC");
  const expenditureCategories = [...new Set(EXPENDITURE_SYNONYMS.filter(([re]) => re.test(src)).map(([, c]) => c))];
  const incomeCategories = [...new Set(INCOME_SYNONYMS.filter(([re]) => re.test(src)).map(([, c]) => c))];
  const purposeKeywords = [...new Set(PURPOSE_KEYWORDS.filter(([re]) => re.test(src)).map(([, k]) => k))];
  const amount = parseAmount(src);
  return {
    people,
    counterparties,
    organizations,
    incomeCategories,
    expenditureCategories,
    purposeKeywords,
    years: parseYears(src),
    amount,
    flow: parseFlow(src),
    needsDisambiguation: people.some((p) => p.needsDisambiguation),
  };
}

// ---------------------------------------------------------------------------
// 自然文の解析
// ---------------------------------------------------------------------------

export type QueryIntent =
  | "payments-to-counterparty"
  | "donations-from-counterparty"
  | "flows-with-counterparty"
  | "expenditure-details-to-counterparty"
  | "common-payees"
  | "person-payees"
  | "person-donors"
  | "person-counterparty-flows"
  | "person-category-payees-by-year"
  | "search";

export const QUERY_INTENT_LABELS: Record<QueryIntent, string> = {
  "payments-to-counterparty": "相手先へ支払った政治団体と金額",
  "donations-from-counterparty": "相手先から寄附を受けた政治団体と金額",
  "flows-with-counterparty": "相手先と政治団体の資金の流れ",
  "expenditure-details-to-counterparty": "相手先への支出の目的と支払日",
  "common-payees": "複数の政治団体に共通する支出先",
  "person-payees": "人物の関連政治団体の支出先",
  "person-donors": "人物の関連政治団体への寄附元",
  "person-counterparty-flows": "人物の関連政治団体と相手先の取引",
  "person-category-payees-by-year": "人物の関連政治団体の費目別支出先（年別）",
  search: "条件検索",
};

export interface ParsedQuery {
  text: string;
  intent: QueryIntent;
  entities: ResolvedEntities;
  filters: TransactionFilters;
  needsDisambiguation: boolean;
}

export function parseNaturalLanguageQuery(ds: UnifiedDataset, text: string): ParsedQuery {
  const e = resolveEntities(ds, text);
  const t = text.normalize("NFKC");
  const hasPerson = e.people.length > 0 || e.organizations.length > 0;
  const hasCounterparty = e.counterparties.length > 0;
  const wantsDonation = /寄附|寄付|献金/.test(t);
  const wantsPayment = /支払|支出|払っ|払い/.test(t);
  let intent: QueryIntent = "search";
  if (/共通/.test(t) && /(支出先|支払先|相手先|取引先)/.test(t)) intent = "common-payees";
  else if (hasPerson && hasCounterparty) intent = "person-counterparty-flows";
  else if (hasCounterparty && /目的|支払日|日付|一覧/.test(t)) intent = "expenditure-details-to-counterparty";
  else if (hasCounterparty && wantsDonation) intent = "donations-from-counterparty";
  else if (hasCounterparty && wantsPayment) intent = "payments-to-counterparty";
  else if (hasCounterparty && /流れ|取引|やり取り/.test(t)) intent = "flows-with-counterparty";
  else if (hasPerson && e.expenditureCategories.length && /支出先|支払先|年度別|年別/.test(t)) intent = "person-category-payees-by-year";
  else if (hasPerson && wantsDonation && /どの|企業|団体|から/.test(t)) intent = "person-donors";
  else if (hasPerson && (wantsPayment || /支出先|支払先/.test(t))) intent = "person-payees";

  const filters: TransactionFilters = {};
  if (e.years != null) filters.years = e.years;
  if (e.amount) {
    filters.minAmount = e.amount.minAmount;
    filters.maxAmount = e.amount.maxAmount;
  }
  const personIds = e.people.flatMap((p) => (p.needsDisambiguation ? [] : p.candidates.map((c) => c.id)));
  if (personIds.length) filters.politicianIds = personIds;
  const orgIds = e.organizations.flatMap((o) => o.organizationIds);
  if (orgIds.length) filters.organizationIds = orgIds;
  if (e.counterparties.length) filters.counterpartyKeys = e.counterparties.flatMap((c) => c.keys);
  const categories = [...e.expenditureCategories, ...e.incomeCategories];
  if (categories.length) filters.categories = categories;
  if (e.purposeKeywords.length && !categories.length) filters.purposeKeywords = e.purposeKeywords;
  switch (intent) {
    case "payments-to-counterparty":
    case "expenditure-details-to-counterparty":
    case "common-payees":
    case "person-payees":
    case "person-category-payees-by-year":
      filters.flow = "expenditure";
      break;
    case "donations-from-counterparty":
    case "person-donors":
      filters.flow = "donations";
      break;
    case "flows-with-counterparty":
    case "person-counterparty-flows":
      filters.flow = "all";
      break;
    default:
      if (e.flow) filters.flow = e.flow;
      break;
  }
  if (intent === "flows-with-counterparty" && filters.years === undefined && /過去|直近/.test(t)) filters.years = "last3";
  if (intent === "person-donors" || intent === "person-payees") filters.counterpartyKinds = undefined;
  return { text, intent, entities: e, filters, needsDisambiguation: e.needsDisambiguation };
}

// ---------------------------------------------------------------------------
// クエリの実行（統合検索の結果）
// ---------------------------------------------------------------------------

export interface GroupedRow {
  key: string;
  label: string;
  amount: number;
  count: number;
  organizationIds: string[];
  years: number[];
}

export interface QueryResult {
  parsed: ParsedQuery;
  items: PoliticalFundTransaction[];
  excluded: PoliticalFundTransaction[];
  confirmedTotal: number;
  /** 意図に応じた集計（相手先別・団体別・年別など）。 */
  groups: GroupedRow[];
  common: CommonCounterparty[];
  organizations: string[];
  meta: ResultMeta;
}

function group(items: PoliticalFundTransaction[], keyOf: (t: PoliticalFundTransaction) => string, labelOf: (t: PoliticalFundTransaction) => string): GroupedRow[] {
  const map = new Map<string, GroupedRow>();
  for (const t of items) {
    const key = keyOf(t);
    const row = map.get(key) ?? { key, label: labelOf(t), amount: 0, count: 0, organizationIds: [], years: [] };
    row.amount += t.amount;
    row.count += 1;
    if (!row.organizationIds.includes(t.organizationId)) row.organizationIds.push(t.organizationId);
    if (!row.years.includes(t.fiscalYear)) row.years.push(t.fiscalYear);
    map.set(key, row);
  }
  return [...map.values()].sort((a, b) => b.amount - a.amount);
}

const counterpartyGroupKey = (t: PoliticalFundTransaction) => counterpartyKeyOf(t) ?? `withheld:${t.counterpartyKind}`;

export function executeQuery(ds: UnifiedDataset, parsed: ParsedQuery): QueryResult {
  const filters = { ...parsed.filters };
  // 候補が複数ある人物しか指定されていない場合は、結果を出さず候補の選択を求める
  if (parsed.needsDisambiguation && !filters.politicianIds?.length && !filters.organizationIds?.length) {
    const meta = buildResultMeta(ds, []);
    return { parsed, items: [], excluded: [], confirmedTotal: 0, groups: [], common: [], organizations: [], meta: { ...meta, emptyMessage: "候補が複数あります。人物を選んでください。" } };
  }
  if (parsed.intent === "common-payees") {
    const common = commonCounterparties(ds, { direction: "expenditure", filters: { ...filters, flow: "all" } });
    const keys = new Set(common.map((c) => c.key));
    const items = ds.file.transactions.filter((t) => isConfirmed(t) && keys.has(counterpartyKeyOf(t) ?? ""));
    return {
      parsed,
      items,
      excluded: [],
      confirmedTotal: items.reduce((s, t) => s + t.amount, 0),
      groups: common.map((c) => ({ key: c.key, label: c.displayName, amount: c.confirmedAmount, count: c.count, organizationIds: c.organizationIds, years: [] })),
      common,
      organizations: [...new Set(items.map((t) => t.organizationId))].sort(),
      meta: buildResultMeta(ds, items),
    };
  }
  let result = searchTransactions(ds, "", filters);
  // 人物・団体・相手先・区分を1つも認識できなかった条件検索は、語句の部分一致（すべての語を含む）で絞り込む
  const e = parsed.entities;
  const noEntities =
    !e.people.length && !e.organizations.length && !e.counterparties.length && !e.expenditureCategories.length && !e.incomeCategories.length && !e.purposeKeywords.length;
  if (parsed.intent === "search" && noEntities) {
    const tokens = parsed.text
      .normalize("NFKC")
      .split(/[\s　]+/)
      .filter((tok) => tok && !/^(令和|平成|20\d{2}|過去|直近|最近|\d)/.test(tok) && !/(以上|以下|未満|超|寄附|寄付|献金|支払い?|支出|収入)$/.test(tok));
    for (const tok of tokens) {
      const ids = new Set(searchTransactions(ds, tok, filters).items.map((t) => t.id));
      const kept = result.items.filter((t) => ids.has(t.id));
      result = { ...result, items: kept, confirmedTotal: kept.reduce((s, t) => s + t.amount, 0), meta: buildResultMeta(ds, kept, result.excluded, filters.organizationIds) };
    }
  }
  const items = result.items;
  let groups: GroupedRow[];
  switch (parsed.intent) {
    case "payments-to-counterparty":
    case "donations-from-counterparty":
      groups = group(items, (t) => t.organizationId, (t) => t.organizationId);
      break;
    case "person-category-payees-by-year":
      groups = group(items, (t) => `${t.fiscalYear}|${counterpartyGroupKey(t)}`, (t) => `${t.fiscalYear}年 ${counterpartyDisplayName(t)}`);
      break;
    case "flows-with-counterparty":
    case "person-counterparty-flows":
      groups = group(items, (t) => `${t.fiscalYear}|${t.direction}`, (t) => `${t.fiscalYear}年 ${t.direction === "income" ? "収入" : "支出"}`);
      break;
    default:
      groups = group(items, counterpartyGroupKey, counterpartyDisplayName);
      break;
  }
  return {
    parsed,
    items,
    excluded: result.excluded,
    confirmedTotal: result.confirmedTotal,
    groups,
    common: [],
    organizations: [...new Set(items.map((t) => t.organizationId))].sort(),
    meta: result.meta,
  };
}

export function runUnifiedSearch(ds: UnifiedDataset, text: string): QueryResult {
  return executeQuery(ds, parseNaturalLanguageQuery(ds, text));
}

// ---------------------------------------------------------------------------
// ビュー
// ---------------------------------------------------------------------------

export interface ReportYearFigures {
  organizationId: string;
  reportId: string;
  fiscalYear: number;
  /** 本年の収入額（前年繰越額を含まない）。 */
  totalIncome: number | null;
  donationIncome: number | null;
  /** 寄附以外の収入（本年の収入−寄附）。構成要素が不明ならnull。 */
  nonDonationIncome: number | null;
  totalExpenditure: number | null;
  carriedOverFromPreviousYear: number | null;
  sourceUrl: string | null;
}

function donationOf(r: PoliticalFundReport): number | null {
  const b = r.incomeBreakdown;
  if (!b) return r.totalIncome === 0 ? 0 : null;
  const parts = [b.donationsFromIndividuals, b.donationsFromOrganizations, b.donationsFromPoliticalOrganizations];
  if (parts.some((p) => p == null)) return null;
  return parts.reduce<number>((s, p) => s + (p ?? 0), 0);
}

export function reportFigures(ds: TransactionDataset, organizationId: string): ReportYearFigures[] {
  return ds.reports
    .filter((r) => r.organizationId === organizationId)
    .map((r) => {
      const donation = donationOf(r);
      return {
        organizationId,
        reportId: r.id,
        fiscalYear: reportYear(r) ?? 0,
        totalIncome: r.totalIncome,
        donationIncome: donation,
        nonDonationIncome: r.totalIncome != null && donation != null ? r.totalIncome - donation : null,
        totalExpenditure: r.totalExpenditure,
        carriedOverFromPreviousYear: r.carriedOverFromPreviousYear,
        sourceUrl: r.sourceUrl,
      };
    })
    .sort((a, b) => a.fiscalYear - b.fiscalYear);
}

/** 報告書の数値を年別に合算する。前年繰越額は足さない（本年の収入額だけ）。いずれかの団体が不明ならnull。 */
function sumFigures(rows: ReportYearFigures[]): Array<{ fiscalYear: number; totalIncome: number | null; donationIncome: number | null; nonDonationIncome: number | null; totalExpenditure: number | null; organizationCount: number }> {
  const byYear = new Map<number, ReportYearFigures[]>();
  for (const r of rows) byYear.set(r.fiscalYear, [...(byYear.get(r.fiscalYear) ?? []), r]);
  const add = (list: ReportYearFigures[], k: "totalIncome" | "donationIncome" | "nonDonationIncome" | "totalExpenditure") =>
    list.some((r) => r[k] == null) ? null : list.reduce((s, r) => s + (r[k] ?? 0), 0);
  return [...byYear.entries()]
    .sort(([a], [b]) => a - b)
    .map(([fiscalYear, list]) => ({
      fiscalYear,
      totalIncome: add(list, "totalIncome"),
      donationIncome: add(list, "donationIncome"),
      nonDonationIncome: add(list, "nonDonationIncome"),
      totalExpenditure: add(list, "totalExpenditure"),
      organizationCount: list.length,
    }));
}

export interface CounterpartyListRow {
  key: string;
  label: string;
  kind: PoliticalFundCounterpartyKind;
  named: boolean;
  amount: number;
  count: number;
  years: number[];
}

function counterpartyRows(items: PoliticalFundTransaction[]): CounterpartyListRow[] {
  const map = new Map<string, CounterpartyListRow>();
  for (const t of items) {
    const key = counterpartyGroupKey(t);
    const row = map.get(key) ?? { key, label: counterpartyDisplayName(t), kind: t.counterpartyKind, named: !!counterpartyKeyOf(t), amount: 0, count: 0, years: [] };
    row.amount += t.amount;
    row.count += 1;
    if (!row.years.includes(t.fiscalYear)) row.years.push(t.fiscalYear);
    map.set(key, row);
  }
  return [...map.values()].sort((a, b) => Number(b.named) - Number(a.named) || b.amount - a.amount);
}

export interface PersonView {
  person: PersonEntry | null;
  organizationIds: string[];
  /** 政治団体ごとの報告書の数値（団体別表示）。 */
  perOrganization: Array<{ organizationId: string; figures: ReportYearFigures[] }>;
  /** 本人に紐付く全団体の合算（団体間の資金移動は除外）。団体が1つなら団体別と同じ。 */
  combined: ReturnType<typeof sumFigures>;
  /** 合算から除外した、本人の団体同士の資金移動の明細。 */
  excludedInterGroupTransfers: PoliticalFundTransaction[];
  incomeSources: CounterpartyListRow[];
  donors: CounterpartyListRow[];
  payees: CounterpartyListRow[];
  items: PoliticalFundTransaction[];
  meta: ResultMeta;
  /** 画面に必ず添える注意書き。 */
  notice: string;
}

export const PERSON_VIEW_NOTICE = "ここに示す金額は、本人に関連する政治団体の収支報告書に記載された団体のお金であり、本人の個人収入ではありません。";

export function personView(ds: UnifiedDataset, personId: string): PersonView {
  const person = ds.people.find((p) => p.id === personId) ?? null;
  const organizationIds = organizationIdsForPolitician(ds, personId);
  const perOrganization = organizationIds.map((id) => ({ organizationId: id, figures: reportFigures(ds, id) }));
  const all = ds.file.transactions.filter((t) => organizationIds.includes(t.organizationId));
  const items = all.filter(isConfirmed).sort((a, b) => a.fiscalYear - b.fiscalYear || (a.date ?? "").localeCompare(b.date ?? ""));
  const excluded = all.filter((t) => !isConfirmed(t));
  const interGroup = items.filter((t) => t.interGroupTransferWith && organizationIds.includes(t.interGroupTransferWith));
  return {
    person,
    organizationIds,
    perOrganization,
    combined: sumFigures(perOrganization.flatMap((o) => o.figures)),
    excludedInterGroupTransfers: interGroup,
    incomeSources: counterpartyRows(items.filter((t) => t.direction === "income" && !interGroup.includes(t))),
    donors: counterpartyRows(items.filter((t) => isDonation(t) && !interGroup.includes(t))),
    payees: counterpartyRows(items.filter((t) => t.direction === "expenditure" && !interGroup.includes(t))),
    items,
    meta: buildResultMeta(ds, items, excluded, organizationIds),
    notice: PERSON_VIEW_NOTICE,
  };
}

export interface CounterpartyView extends CounterpartyAggregate {
  politicianIds: string[];
}

export function counterpartyView(ds: UnifiedDataset, key: string): CounterpartyView {
  const agg = aggregateByCounterparty(ds, key);
  return { ...agg, politicianIds: Object.keys(agg.byPoliticianNonAdditive).sort() };
}

export interface OrganizationView {
  organizationId: string;
  name: string | null;
  politicianIds: string[];
  publishedYears: number[];
  figures: ReportYearFigures[];
  counterparties: CounterpartyListRow[];
  interGroupTransfers: PoliticalFundTransaction[];
  corrections: PoliticalFundTransaction[];
  dissolved: boolean;
  items: PoliticalFundTransaction[];
  meta: ResultMeta;
}

export function organizationView(ds: UnifiedDataset, organizationId: string): OrganizationView {
  const org = ds.organizations.find((o) => o.id === organizationId);
  const figures = reportFigures(ds, organizationId);
  const all = ds.file.transactions.filter((t) => t.organizationId === organizationId);
  const items = all.filter(isConfirmed).sort((a, b) => a.fiscalYear - b.fiscalYear || (a.date ?? "").localeCompare(b.date ?? ""));
  const facts = ds.survey.organizationFacts as Record<string, { dissolved?: boolean } | undefined>;
  return {
    organizationId,
    name: org?.name ?? null,
    politicianIds: politicianIdsForOrganization(ds, organizationId),
    publishedYears: figures.map((f) => f.fiscalYear),
    figures,
    counterparties: counterpartyRows(items),
    interGroupTransfers: all.filter((t) => t.interGroupTransferWith),
    corrections: all.filter((t) => t.correctionStatus !== "original"),
    dissolved: facts[organizationId]?.dissolved === true,
    items,
    meta: buildResultMeta(ds, items, all.filter((t) => !isConfirmed(t)), [organizationId]),
  };
}

// ---------------------------------------------------------------------------
// 資金の流れのグラフ
// ---------------------------------------------------------------------------

export type GraphNodeType = "person" | "organization" | "counterparty";

export interface GraphNode {
  id: string;
  type: GraphNodeType;
  label: string;
}

export interface AffiliationEdge {
  kind: "affiliation";
  id: string;
  personId: string;
  organizationId: string;
  transactionIds: string[];
}

export interface FlowEdge {
  kind: "flow";
  id: string;
  /** 資金の出し手と受け手（ノードID）。 */
  from: string;
  to: string;
  direction: "income" | "expenditure";
  donation: boolean;
  amount: number;
  years: number[];
  count: number;
  transactionIds: string[];
}

export interface FundGraph {
  nodes: GraphNode[];
  edges: Array<AffiliationEdge | FlowEdge>;
  meta: ResultMeta;
}

export function fundGraph(ds: UnifiedDataset, filters: TransactionFilters = {}): FundGraph {
  const items = ds.file.transactions.filter((t) => isConfirmed(t) && matchesFilters(ds, t, filters));
  const nodes = new Map<string, GraphNode>();
  const edges = new Map<string, AffiliationEdge | FlowEdge>();
  const orgName = (id: string) => ds.organizations.find((o) => o.id === id)?.name ?? id;
  for (const t of items) {
    const orgNode = `org:${t.organizationId}`;
    nodes.set(orgNode, { id: orgNode, type: "organization", label: orgName(t.organizationId) });
    for (const pid of t.relatedPoliticianIds) {
      const personNode = `person:${pid}`;
      nodes.set(personNode, { id: personNode, type: "person", label: ds.people.find((p) => p.id === pid)?.name ?? pid });
      const affId = `aff:${pid}:${t.organizationId}`;
      const aff = (edges.get(affId) as AffiliationEdge | undefined) ?? { kind: "affiliation", id: affId, personId: pid, organizationId: t.organizationId, transactionIds: [] };
      aff.transactionIds.push(t.id);
      edges.set(affId, aff);
    }
    const cpKey = counterpartyGroupKey(t);
    const cpNode = `cp:${cpKey}`;
    nodes.set(cpNode, { id: cpNode, type: "counterparty", label: counterpartyDisplayName(t) });
    const donation = isDonation(t);
    const from = t.direction === "income" ? cpNode : orgNode;
    const to = t.direction === "income" ? orgNode : cpNode;
    const flowId = `flow:${from}>${to}:${donation ? "d" : "o"}`;
    const e = (edges.get(flowId) as FlowEdge | undefined) ?? { kind: "flow", id: flowId, from, to, direction: t.direction, donation, amount: 0, years: [], count: 0, transactionIds: [] };
    e.amount += t.amount;
    e.count += 1;
    if (!e.years.includes(t.fiscalYear)) e.years.push(t.fiscalYear);
    e.transactionIds.push(t.id);
    edges.set(flowId, e);
  }
  for (const e of edges.values()) if (e.kind === "flow") e.years.sort((a, b) => a - b);
  return { nodes: [...nodes.values()], edges: [...edges.values()], meta: buildResultMeta(ds, items, [], filters.organizationIds) };
}

// ---------------------------------------------------------------------------
// 補助
// ---------------------------------------------------------------------------

export function emptyMessageWithScope(meta: ResultMeta): string | null {
  return meta.emptyMessage ? `${meta.emptyMessage}。${meta.coverage.description}` : null;
}

/** 合計額（AmountBucket）の表示用。 */
export function bucketText(b: AmountBucket): string {
  return `${b.amount.toLocaleString("ja-JP")}円（${b.count}件）`;
}

export { EMPTY_RESULT_MESSAGE, EXPENDITURE_CATEGORY_TO_BREAKDOWN, categoryOf, resolveYears };
