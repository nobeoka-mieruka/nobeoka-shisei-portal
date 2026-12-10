import searchSynonymsData from "../data/searchSynonyms.json" with { type: "json" };
import type { SearchEntryType, SearchIndexEntry, SearchSynonymDictionary } from "../types";

const HIRA_KATA_OFFSET = 0x60;

export const searchSynonyms = searchSynonymsData as SearchSynonymDictionary;

/** カタカナをひらがなへ変換する（濁点・半濁点等はNFKCで既に正規化済みの前提）。 */
function katakanaToHiragana(text: string): string {
  return text.replace(/[ァ-ヶ]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - HIRA_KATA_OFFSET));
}

/**
 * 全角/半角・大文字/小文字・カタカナ/ひらがな・連続空白の違いを吸収した比較用文字列を返す。
 * NFKCで全角英数字・全角スペース・半角カナを正規化し、小文字化したうえでカタカナをひらがなへ寄せる。
 * 漢字の異体字や送り仮名の違いは、意味が変わる可能性があるためここでは吸収せず、
 * src/data/searchSynonyms.jsonの表記ゆれ辞書（明示的に登録した語だけ）で扱う。
 */
export function normalize(text: string): string {
  return katakanaToHiragana(text.normalize("NFKC").toLowerCase()).replace(/\s+/g, " ").trim();
}

/**
 * 空白・中黒を取り除いた比較用文字列。
 * 「小野 正二」（データ側は姓名の間に空白）と「小野正二」（利用者の入力）のように、
 * 区切り文字の有無だけが違う場合を一致させるために使う。
 * 誤マッチを避けるため、title・keywordsのような短い項目にだけ適用し、本文（content）には使わない。
 */
export function compact(text: string): string {
  return normalize(text).replace(/[\s・]/g, "");
}

export function tokenize(query: string): string[] {
  return normalize(query).split(/\s+/).filter(Boolean);
}

// --- 表記ゆれ辞書（src/data/searchSynonyms.json） ---

/** 正規化済みの表記ゆれグループ。長い語から順に置換するため、長さの降順で保持する。 */
const VARIANT_GROUPS: string[][] = searchSynonyms.orthographicVariants.map((g) =>
  [...new Set(g.terms.map(normalize))].filter(Boolean).sort((a, b) => b.length - a.length),
);

/** 1語あたりの展開上限（辞書語が複数含まれる長い検索語で組み合わせが増えすぎないようにする）。 */
const MAX_VARIANT_FORMS = 8;

/**
 * form内に出現するgroupの語をすべてtoへ置き換える。1件も置き換えなければnullを返す。
 * groupは長さの降順で渡すこと（「取組み」を「取組」＋「み」と誤って分解しないため）。
 */
function replaceGroupTerms(form: string, group: string[], to: string): string | null {
  let out = "";
  let i = 0;
  let replaced = false;
  while (i < form.length) {
    const hit = group.find((t) => form.startsWith(t, i));
    if (hit) {
      out += to;
      i += hit.length;
      if (hit !== to) replaced = true;
    } else {
      out += form[i];
      i += 1;
    }
  }
  return replaced ? out : null;
}

/**
 * 正規化済みの語について、表記ゆれ辞書で同一語と登録された書き方をすべて返す（元の語を先頭に含む）。
 * 辞書に無い語はそのまま1件だけ返す。
 */
export function expandVariants(normalizedToken: string): string[] {
  let forms = [normalizedToken];
  for (const group of VARIANT_GROUPS) {
    const next = new Set(forms);
    for (const form of forms) {
      for (const to of group) {
        const replaced = replaceGroupTerms(form, group, to);
        if (replaced) next.add(replaced);
      }
    }
    forms = [...next];
    if (forms.length >= MAX_VARIANT_FORMS) break;
  }
  return forms.slice(0, MAX_VARIANT_FORMS);
}

/**
 * 検索結果の一致段階（小さいほど上位）。政治的な重要度・人物・新旧では並べ替えない。
 * 1 完全一致（タイトル、または登録した見出し語が検索語とそのまま同じ）→ 2 タイトル一致
 * → 3 本文・概要一致 → 4 キーワード・タグ一致（部分一致）
 */
export type SearchMatchTier = 1 | 2 | 3 | 4;

export const SEARCH_MATCH_TIER_LABELS: Record<SearchMatchTier, string> = {
  1: "完全一致",
  2: "タイトル一致",
  3: "本文一致",
  4: "キーワード一致",
};

export interface SearchResult {
  entry: SearchIndexEntry;
  /** 一致段階（並び順の第1基準）。 */
  tier: SearchMatchTier;
  /** 同じ段階の中での並び順に使う、一致した箇所の数に基づく点数（新しさ・種類による加減はしない）。 */
  score: number;
  /** タイトル（空白・中黒を除く）に占める検索語の割合（0〜1、タイトル完全一致は1、タイトルに含まない場合は0）。 */
  titleCoverage: number;
  /** 画面に表示する一致理由（例：「タイトルに『子育て』を含む」「一般質問の本文に一致」）。 */
  reasons: string[];
  matchedKeywords: string[];
  /** ルールベース分類候補（AI候補）に一致した場合のみ設定。公式keywordsとは別に扱う。 */
  matchedAiCandidateKeywords: string[];
}

export interface SearchEntriesOptions {
  /**
   * true の場合のみ、aiCandidateKeywords（ルールベース分類候補、外部AI API不使用）も
   * 検索対象に含める。既定はfalse（公式データのみを検索対象にする、既存動作を維持）。
   */
  includeAi?: boolean;
}

function countOccurrences(haystack: string, needle: string): number {
  if (!needle) return 0;
  let count = 0;
  let from = 0;
  for (;;) {
    const found = haystack.indexOf(needle, from);
    if (found === -1) break;
    count += 1;
    from = found + needle.length;
  }
  return count;
}

// 日本語は分かち書きされないため、tokenize()は空白でしか区切らない。「人口減少について」
// 「西階公園はどうなった」のように助詞・語尾が続く1語の検索語は、そのままではentryの
// title/keywordsに一致しないことが多い。外部の形態素解析ライブラリを追加する代わりに、
// エントリのtitle・keywordsが検索語の中に部分文字列として埋め込まれている場合も一致とみなす
// 簡易フォールバックを用いる（誤マッチ防止のため、検索語・候補文字列とも一定の長さを要求する）。
const MIN_EMBED_TOKEN_LENGTH = 4;
// 「市長」「議員」等の2文字の一般名詞をそのまま許すと、無関係な長い検索語（例：「〇〇市長の
// 時代は」の「市長」部分）にまで大量のエントリが埋め込みマッチしてしまうため、3文字以上に限定する。
const MIN_EMBED_PHRASE_LENGTH = 3;

/** candidatesのうち、tokenの中に部分文字列として埋め込まれているものだけを返す。 */
function embeddedIn(token: string, candidates: string[]): string[] {
  if (token.length < MIN_EMBED_TOKEN_LENGTH) return [];
  return candidates.filter((c) => c.length >= MIN_EMBED_PHRASE_LENGTH && c.length < token.length && token.includes(c));
}

// --- スコアの重み付け ---
// 完全一致 ＞ タイトル一致 ＞ 人物名一致 ＞ テーマ（キーワード）一致 ＞ 概要一致 ＞ 本文一致 の順。
const SCORE_TITLE_CONTAINS_QUERY = 60;
/**
 * タイトル部分一致の最低保証割合（検索語がタイトルのごく一部でも、一致自体は評価する）。
 * Phase199：0.35では「議員」のような2文字の一般語が20文字を超えるタイトルに含まれるだけで
 * 24点前後（部分一致60点の約4割）が入り、その語そのものを見出し語として登録している
 * 入口ページ（keywords完全一致）より上位に来ていたため、0.10へ下げた。
 * 一致していること自体は引き続き評価するが、タイトルに占める割合の重みを大きくしている。
 */
const TITLE_COVERAGE_FLOOR = 0.1;
const SCORE_TITLE_TOKEN = 20;
/** 議員・元議員・市長など「その人自身のページ」のタイトル（＝氏名）に一致した場合の加点。 */
const SCORE_PERSON_NAME = 15;
const SCORE_KEYWORD_TOKEN = 12;
/**
 * 登録キーワードが検索語とそのまま一致した場合の追加加点（そのエントリはその語そのものを扱っている）。
 * Phase199：keywordsは「このエントリは何についてのものか」を登録した見出し語であり、
 * 検索語とそのまま一致することは、タイトルにたまたま部分文字列として含まれることよりも強い根拠である。
 * 「議員」「市長」のような役職名・分野名で検索したとき、その語を扱う入口ページ（議員一覧・
 * 一般質問データベース等）が、その語をタイトルの一部に含むだけの個別データより上位に来るようにする。
 */
const SCORE_KEYWORD_EXACT = 30;
const SCORE_EMBEDDED_TITLE = 10;
const SCORE_EMBEDDED_KEYWORD = 6;
const SCORE_DESCRIPTION_TOKEN = 5;
/** AI候補（ルールベース分類候補）一致は公式データより必ず低い加点にとどめる。 */
const SCORE_AI_KEYWORD_TOKEN = 4;
const SCORE_CONTENT_TOKEN = 2;
/** タイトル・キーワード・概要での出現回数加点の上限。 */
const MAX_STRONG_OCCURRENCE_BONUS = 5;
/**
 * 本文（会議録の質問・答弁要約など）での出現回数加点の上限。
 * 本文はタイトルやキーワードより桁違いに長く、同じ語が何度も出るだけで
 * 会議録エントリが上位を独占していたため、加点を小さく抑える。
 */
const MAX_CONTENT_OCCURRENCE_BONUS = 2;

/** 氏名そのものがタイトルになっているエントリ区分（人物名一致の判定に使う）。 */
const PERSON_ENTRY_TYPES = new Set<SearchEntryType>(["member", "former-member", "mayor"]);

/**
 * 人物ページのタイトルから、氏名の部分だけを取り出す。
 * generate-search-index.mjsは「氏名（元議員）」「氏名（現市長）」「延岡市長 氏名」の形式でタイトルを作るため、
 * 括弧書きの肩書きと「延岡市長」の接頭辞を取り除く。
 * 「議員」「市長」のような一般的な役職名だけの検索語で、人物名一致の加点が入らないようにするための処理。
 */
function personNameOf(normalizedTitle: string): string {
  return normalizedTitle
    .replace(/\([^()]*\)/g, "")
    .replace(/^延岡市長\s*/, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Phase199：人物ページのタイトル一致の判定に使う、末尾の肩書きを除いたタイトル。
 * generate-search-index.mjsは同姓同名を区別するため「氏名（元議員）」「氏名（元市長）」のように
 * 生成した肩書きを括弧書きで付けているが、これはタイトルの内容そのものではなく表示上の識別子であり、
 * 同じ肩書きは各エントリのkeywords（「元議員」「過去の議員」「元市長」等）にも登録済みである。
 * これをタイトル一致として数えると、「議員」「市長」のような役職名だけの検索で、
 * 括弧書きを持つ人物ページ（元議員58件）だけが上位を占めてしまう（Phase195の残課題）。
 * そのため、タイトル一致・タイトル完全一致・出現回数の判定では括弧書きの肩書きを除いた形を使う。
 * 除外するのは末尾の括弧1組だけで、氏名自体に括弧が含まれる場合（「〇〇（旧姓〇〇）」等）でも
 * 氏名部分は失われない。keywords一致は従来どおり行うため、元議員が検索結果から消えることはない。
 */
function titleForMatching(type: SearchEntryType, normalizedTitle: string): string {
  if (!PERSON_ENTRY_TYPES.has(type)) return normalizedTitle;
  const stripped = normalizedTitle.replace(/\s*\([^()]*\)\s*$/, "").trim();
  return stripped.length > 0 ? stripped : normalizedTitle;
}

interface NormalizedEntry {
  /** 一致判定に使うタイトル（人物ページは末尾の肩書き「（元議員）」等を除いた形）。 */
  title: string;
  compactTitle: string;
  /** 人物ページのみ、肩書きを除いた氏名部分（空白・中黒を除いた形）。 */
  compactPersonName: string;
  description: string;
  keywordsNorm: string[];
  compactKeywords: string[];
  content: string;
  aiCandidateKeywordsNorm: string[];
  /** タイトル・キーワード・概要をつないだ、出現回数の数えやすい文字列。 */
  strong: string;
}

/**
 * 正規化済みのエントリ内容を使い回すためのキャッシュ。
 * 検索は入力のたびに全件（2000件超）走査するため、毎回の正規化を避ける。
 * searchIndex.jsonはビルド時生成の読み取り専用データなので、内容が変わることはない。
 */
const normalizedEntryCache = new WeakMap<SearchIndexEntry, NormalizedEntry>();

function getNormalizedEntry(entry: SearchIndexEntry): NormalizedEntry {
  const cached = normalizedEntryCache.get(entry);
  if (cached) return cached;

  const rawTitle = normalize(entry.title);
  const title = titleForMatching(entry.type, rawTitle);
  const description = normalize(entry.description);
  const keywordsNorm = entry.keywords.map(normalize);
  const value: NormalizedEntry = {
    title,
    compactTitle: compact(title),
    compactPersonName: PERSON_ENTRY_TYPES.has(entry.type) ? compact(personNameOf(rawTitle)) : "",
    description,
    keywordsNorm,
    compactKeywords: entry.keywords.map(compact),
    content: normalize(entry.content ?? ""),
    aiCandidateKeywordsNorm: (entry.aiCandidateKeywords ?? []).map(normalize),
    strong: [title, description, ...keywordsNorm].join(" "),
  };
  normalizedEntryCache.set(entry, value);
  return value;
}

interface TokenScore {
  matched: boolean;
  score: number;
  /** この語がタイトルに含まれた。 */
  titleHit: boolean;
  /** この語が概要（description）に含まれた。 */
  descriptionHit: boolean;
  /** この語が本文（content）に含まれた。 */
  contentHit: boolean;
  /** 一致に使った表記（表記ゆれ展開後）。 */
  form: string;
  matchedKeywordIndexes: number[];
  matchedAiKeywordIndexes: number[];
}

/** 検索語1形分の、正規化済み表記と空白・中黒を除いた表記の組。 */
interface QueryForm {
  form: string;
  compactForm: string;
}

function toQueryForm(form: string): QueryForm {
  return { form, compactForm: compact(form) };
}

/** 1つの表記（正規化済み・辞書展開後の1形）についての一致判定と加点。 */
function scoreVariantForm(f: NormalizedEntry, { form, compactForm }: QueryForm, includeAi: boolean): TokenScore {
  const titleHit = f.title.includes(form) || (compactForm.length > 0 && f.compactTitle.includes(compactForm));

  const matchedKeywordIndexes: number[] = [];
  for (let i = 0; i < f.keywordsNorm.length; i += 1) {
    if (f.keywordsNorm[i].includes(form) || (compactForm.length > 0 && f.compactKeywords[i].includes(compactForm))) {
      matchedKeywordIndexes.push(i);
    }
  }

  const matchedAiKeywordIndexes: number[] = [];
  if (includeAi) {
    for (let i = 0; i < f.aiCandidateKeywordsNorm.length; i += 1) {
      if (f.aiCandidateKeywordsNorm[i].includes(form)) matchedAiKeywordIndexes.push(i);
    }
  }

  const descriptionHit = f.description.includes(form);
  const contentHit = f.content.includes(form);

  // 直接一致（title/keywords内にformがそのまま含まれる）が無かった場合のみ、
  // 「検索語の中にtitle/keywordsが埋め込まれている」逆方向の一致を弱めの加点で補う。
  const embeddedTitle = !titleHit && matchedKeywordIndexes.length === 0 && embeddedIn(form, [f.title]).length > 0;
  const embeddedKeywordIndexes: number[] = [];
  if (!titleHit && matchedKeywordIndexes.length === 0) {
    const embedded = new Set(embeddedIn(form, f.keywordsNorm));
    for (let i = 0; i < f.keywordsNorm.length; i += 1) {
      if (embedded.has(f.keywordsNorm[i])) embeddedKeywordIndexes.push(i);
    }
  }

  const matched =
    titleHit ||
    matchedKeywordIndexes.length > 0 ||
    matchedAiKeywordIndexes.length > 0 ||
    descriptionHit ||
    contentHit ||
    embeddedTitle ||
    embeddedKeywordIndexes.length > 0;

  if (!matched) {
    return {
      matched: false,
      score: 0,
      titleHit: false,
      descriptionHit: false,
      contentHit: false,
      form,
      matchedKeywordIndexes: [],
      matchedAiKeywordIndexes: [],
    };
  }

  let score = 0;
  if (titleHit) {
    score += SCORE_TITLE_TOKEN;
    // 人物名一致は、肩書きを除いた氏名部分に一致した場合だけ加点する
    // （「議員」「市長」のような役職名だけの検索語で人物ページが上位を占めないようにする）。
    if (f.compactPersonName.length > 0 && compactForm.length > 0 && f.compactPersonName.includes(compactForm)) {
      score += SCORE_PERSON_NAME;
    }
  }
  if (matchedKeywordIndexes.length > 0) {
    score += SCORE_KEYWORD_TOKEN;
    if (matchedKeywordIndexes.some((i) => f.keywordsNorm[i] === form || f.compactKeywords[i] === compactForm)) {
      score += SCORE_KEYWORD_EXACT;
    }
  }
  if (embeddedTitle) score += SCORE_EMBEDDED_TITLE;
  if (embeddedKeywordIndexes.length > 0) score += SCORE_EMBEDDED_KEYWORD;
  if (matchedAiKeywordIndexes.length > 0) score += SCORE_AI_KEYWORD_TOKEN;
  if (descriptionHit) score += SCORE_DESCRIPTION_TOKEN;
  if (contentHit) score += SCORE_CONTENT_TOKEN;

  score += Math.min(countOccurrences(f.strong, form), MAX_STRONG_OCCURRENCE_BONUS);
  score += Math.min(countOccurrences(f.content, form), MAX_CONTENT_OCCURRENCE_BONUS);

  return {
    matched: true,
    score,
    titleHit: titleHit || embeddedTitle,
    descriptionHit,
    contentHit,
    form,
    matchedKeywordIndexes: [...matchedKeywordIndexes, ...embeddedKeywordIndexes],
    matchedAiKeywordIndexes,
  };
}

/** 検索結果の種類の表示名（検索画面・一致理由の文言で共通利用）。 */
export const SEARCH_TYPE_LABELS: Record<SearchEntryType, string> = {
  member: "議員",
  "former-member": "元議員",
  mayor: "市長",
  promise: "市長公約",
  bill: "議案・議決結果",
  policy: "政策",
  "council-document": "条例・請願・陳情",
  question: "一般質問",
  speech: "質問・答弁（会議録）",
  compensation: "報酬",
  finance: "財政",
  "political-fund": "政治資金収支報告書",
  committee: "委員会",
  update: "更新履歴",
  guide: "市役所案内",
  "press-conference": "市長記者会見",
  election: "選挙結果",
  theme: "テーマ",
  session: "会期・会議録",
  bid: "入札結果",
  audit: "監査結果",
  designated: "指定管理者",
  subsidy: "補助金・交付金",
  plan: "行政計画・評価",
  page: "ページ",
};

/**
 * 全語（AND条件）を含むエントリだけを対象に、一致段階（完全一致 → タイトル一致 → 本文一致 →
 * キーワード一致）で並べて返す。同じ段階の中では一致した箇所の多い順、同点はID順。
 * 新しさ・種類・人物・政治的な重要度による加点や倍率は使わない（並び順を説明できるようにするため）。
 * 生成AIによる要約や推定順位は使用しない。
 * 表記ゆれ（障害／障がい、子ども／子供 等）はsrc/data/searchSynonyms.jsonに登録した語だけを展開する。
 */
export function searchEntries(
  entries: SearchIndexEntry[],
  query: string,
  options: SearchEntriesOptions = {},
): SearchResult[] {
  const tokens = tokenize(query);
  if (tokens.length === 0) return [];
  const includeAi = options.includeAi ?? false;

  const tokenForms = tokens.map((t) => expandVariants(t).map(toQueryForm));
  const queryForms = expandVariants(normalize(query));
  const compactQueryForms = queryForms.map(compact).filter(Boolean);
  const displayQuery = query.trim();

  const results: SearchResult[] = [];

  for (const entry of entries) {
    const f = getNormalizedEntry(entry);

    let score = 0;
    const matchedKeywordIndexes = new Set<number>();
    const matchedAiKeywordIndexes = new Set<number>();
    let allMatched = true;
    let allInTitle = true;
    let allInBody = true;
    let anyInContent = false;
    const variantForms = new Set<string>();

    for (let t = 0; t < tokenForms.length; t += 1) {
      const forms = tokenForms[t];
      let best: TokenScore | null = null;
      for (const form of forms) {
        const sc = scoreVariantForm(f, form, includeAi);
        if (sc.matched && (best === null || sc.score > best.score)) best = sc;
      }
      if (!best) {
        allMatched = false;
        break;
      }
      score += best.score;
      if (!best.titleHit) allInTitle = false;
      if (!best.titleHit && !best.descriptionHit && !best.contentHit) allInBody = false;
      if (best.contentHit || best.descriptionHit) anyInContent = true;
      if (best.form !== forms[0]?.form) variantForms.add(best.form);
      for (const i of best.matchedKeywordIndexes) matchedKeywordIndexes.add(i);
      for (const i of best.matchedAiKeywordIndexes) matchedAiKeywordIndexes.add(i);
    }

    if (!allMatched) continue;

    // 検索語全体とタイトルの一致は、空白・中黒を除いた形で判定する
    // （「小野 正二」と「小野正二」、「福祉・介護」と「福祉介護」を同じ扱いにするため）。
    // 人物ページは氏名そのものでの検索も完全一致として扱う。
    const exact = compactQueryForms.some(
      (q) => f.compactTitle === q || (f.compactPersonName.length > 0 && f.compactPersonName === q),
    );
    const titleContainsQuery = compactQueryForms.some((q) => f.compactTitle.includes(q));
    // 登録した見出し語（keywords）が検索語とそのまま同じ場合も「完全一致」とする
    // （例：「議員」で検索したとき、「議員」を見出し語に持つ議員一覧・各議員のページ）。
    const exactKeywordIndex = f.compactKeywords.findIndex((k) => k.length > 0 && compactQueryForms.includes(k));

    let tier: SearchMatchTier;
    let titleCoverage = 0;
    const reasons: string[] = [];
    const typeLabel = SEARCH_TYPE_LABELS[entry.type] ?? "資料";
    // 同じ段階の中の並び順に使う、タイトルに占める検索語の割合（タイトル完全一致は1）。
    const coverageForm = compactQueryForms.find((q) => f.compactTitle.includes(q));
    if (coverageForm) titleCoverage = exact ? 1 : Math.min(1, coverageForm.length / f.compactTitle.length);
    if (exact) {
      tier = 1;
      titleCoverage = 1;
      reasons.push(`タイトルが『${displayQuery}』と一致`);
    } else if (exactKeywordIndex >= 0) {
      tier = 1;
      reasons.push(`見出し語『${entry.keywords[exactKeywordIndex]}』と完全一致`);
      if (titleContainsQuery) reasons.push(`タイトルに『${displayQuery}』を含む`);
    } else if (titleContainsQuery || allInTitle) {
      tier = 2;
      // 同じ「タイトル一致」の中では、タイトルに占める検索語の割合が大きいものを先にする
      // （「議員」のような短い語が長いタイトルの一部に含まれるだけのものを後ろにするため）。
      if (coverageForm) {
        score += SCORE_TITLE_CONTAINS_QUERY * (TITLE_COVERAGE_FLOOR + (1 - TITLE_COVERAGE_FLOOR) * titleCoverage);
      }
      reasons.push(`タイトルに『${displayQuery}』を含む`);
    } else if (allInBody) {
      tier = 3;
      reasons.push(anyInContent ? `${typeLabel}の本文・概要に一致` : `${typeLabel}の本文に一致`);
    } else {
      tier = 4;
      const kw = [...matchedKeywordIndexes].map((i) => entry.keywords[i]).filter(Boolean);
      if (kw.length > 0) reasons.push(`キーワード『${kw.slice(0, 2).join("』『")}』に一致`);
      else if (matchedAiKeywordIndexes.size > 0) reasons.push("分類候補（キーワード一致）に一致");
      else reasons.push("キーワードに一致");
    }
    if (variantForms.size > 0) reasons.push(`表記ゆれ『${[...variantForms][0]}』でも一致`);

    results.push({
      entry,
      tier,
      score,
      titleCoverage,
      reasons,
      matchedKeywords: [...matchedKeywordIndexes].map((i) => entry.keywords[i]).filter(Boolean),
      matchedAiCandidateKeywords: [...matchedAiKeywordIndexes]
        .map((i) => (entry.aiCandidateKeywords ?? [])[i])
        .filter(Boolean),
    });
  }

  // 並び順：一致段階 → タイトルに占める検索語の割合 → 一致箇所の多さ → ID。
  results.sort(
    (a, b) =>
      a.tier - b.tier ||
      b.titleCoverage - a.titleCoverage ||
      b.score - a.score ||
      a.entry.id.localeCompare(b.entry.id),
  );
  return results;
}

/** 同じURL（＝同じ遷移先ページ）を指す検索結果を1件にまとめたもの。 */
export interface GroupedSearchResult {
  /** そのURLの中で最も上位（並び替え後の先頭）の結果。 */
  result: SearchResult;
  /** 同じURLを指す、代表以外の一致（そのページ内の別の項目）。 */
  others: SearchResult[];
}

/**
 * Phase199：同じURLを指す検索結果を1件にまとめる。
 *
 * 索引には、1つのページの中の個別項目を別エントリとして登録しているものがある
 * （市政年表の出来事217件→/history、更新履歴138件→/updates、自治体比較7件→/compare/municipalities）。
 * これらのページには項目ごとのアンカーが無く（/updatesは20件ずつのページ送り）、
 * どの結果を押しても同じページの先頭に遷移するため、複数行に分けて並べても
 * 利用者にとっての遷移先は増えない。「市議会議員」等で検索したときに、
 * 同じ/historyへの行が10件以上続き、議員一覧や現職議員が下へ押し出されていた。
 *
 * そのため表示時は1つのURLにつき1行にまとめ、まとめられた一致の見出しは
 * othersとして同じ行の中に残す（どの項目が一致したかの情報は失わない）。
 * URLが異なるものは別の遷移先なのでまとめない
 * （例：議員ページ/members/m04と、その議員の質問ページ/members/m04/questions/...）。
 */
export function groupResultsByUrl(results: SearchResult[]): GroupedSearchResult[] {
  const byUrl = new Map<string, GroupedSearchResult>();
  const groups: GroupedSearchResult[] = [];
  for (const result of results) {
    const existing = byUrl.get(result.entry.url);
    if (existing) {
      existing.others.push(result);
      continue;
    }
    const group: GroupedSearchResult = { result, others: [] };
    byUrl.set(result.entry.url, group);
    groups.push(group);
  }
  return groups;
}

export type SearchSortKey = "relevance" | "newest" | "oldest" | "kana";

export function sortResults(results: SearchResult[], sort: SearchSortKey): SearchResult[] {
  if (sort === "relevance") return results;
  const sorted = [...results];
  if (sort === "kana") {
    sorted.sort((a, b) => a.entry.title.localeCompare(b.entry.title, "ja"));
    return sorted;
  }
  sorted.sort((a, b) => {
    const ad = a.entry.date;
    const bd = b.entry.date;
    if (!ad && !bd) return 0;
    if (!ad) return 1;
    if (!bd) return -1;
    return sort === "newest" ? bd.localeCompare(ad) : ad.localeCompare(bd);
  });
  return sorted;
}

/** 入力中の候補（最大limit件）。タイトル→キーワードの順に、部分一致するものを重複なく返す。 */
export function getSuggestions(entries: SearchIndexEntry[], query: string, limit = 8): string[] {
  const q = normalize(query);
  if (!q) return [];
  const forms = expandVariants(q);
  const compactForms = forms.map(compact).filter(Boolean);

  const seen = new Set<string>();
  const suggestions: string[] = [];

  const tryAdd = (text?: string) => {
    if (!text || suggestions.length >= limit) return;
    if (seen.has(text)) return;
    const n = normalize(text);
    const c = compact(text);
    if (!forms.some((f) => n.includes(f)) && !compactForms.some((f) => c.includes(f))) return;
    seen.add(text);
    suggestions.push(text);
  };

  for (const e of entries) {
    if (suggestions.length >= limit) break;
    tryAdd(e.title);
  }
  for (const e of entries) {
    if (suggestions.length >= limit) break;
    for (const k of e.keywords) tryAdd(k);
  }

  return suggestions;
}

/** 0件のときに案内する「別の言い方」の候補。 */
export interface AlternativeQuery {
  /** 実際に検索できる語。 */
  term: string;
  /** その語で見つかる件数（1件以上のものだけを返す）。 */
  count: number;
  /**
   * 提案の理由。
   * hint：市民がよく使う言い換え語の辞書（src/data/searchSynonyms.json）
   * narrower：検索語の一部として、このサイトに実際にある語が含まれていた
   * token：複数語で検索されたため、1語ずつに分けた
   */
  reason: "hint" | "narrower" | "token";
  /** hintの場合の補足説明。 */
  note?: string;
}

const MIN_NARROWER_TERM_LENGTH = 2;

/**
 * 検索結果が0件のときに、実際に結果が出る「別の言い方」を返す。
 * 候補は必ずこのサイトの索引で件数を確認してから返すため、押しても0件になる案内は出さない。
 * 検索結果そのものを勝手に置き換えることはしない（利用者が選んだときだけ検索し直す）。
 */
export function getAlternativeQueries(
  entries: SearchIndexEntry[],
  query: string,
  options: SearchEntriesOptions = {},
  limit = 4,
): AlternativeQuery[] {
  const normalizedQuery = normalize(query);
  if (!normalizedQuery) return [];

  const candidates: { term: string; reason: AlternativeQuery["reason"]; note?: string }[] = [];
  const seen = new Set<string>([normalizedQuery]);

  const addCandidate = (term: string, reason: AlternativeQuery["reason"], note?: string) => {
    const n = normalize(term);
    if (!n || seen.has(n)) return;
    seen.add(n);
    candidates.push({ term, reason, note });
  };

  // 1. 市民がよく使う言い換え語の辞書
  for (const hint of searchSynonyms.queryHints) {
    const hintQuery = normalize(hint.query);
    if (!hintQuery || !normalizedQuery.includes(hintQuery)) continue;
    for (const s of hint.suggestions) addCandidate(s, "hint", hint.note);
  }

  // 2. 検索語の中に含まれている、このサイトに実在する語（例：「延岡駅前の再開発」→「延岡駅」）
  const narrower = new Map<string, number>();
  for (const entry of entries) {
    const f = getNormalizedEntry(entry);
    for (let i = 0; i < entry.keywords.length; i += 1) {
      const k = f.keywordsNorm[i];
      if (k.length < MIN_NARROWER_TERM_LENGTH || k.length >= normalizedQuery.length) continue;
      if (!normalizedQuery.includes(k)) continue;
      narrower.set(entry.keywords[i], (narrower.get(entry.keywords[i]) ?? 0) + 1);
    }
  }
  for (const [term] of [...narrower.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6)) {
    addCandidate(term, "narrower");
  }

  // 3. 複数語での検索は、1語ずつに分けた候補も案内する
  const tokens = tokenize(query);
  if (tokens.length > 1) {
    for (const t of tokens) addCandidate(t, "token");
  }

  const alternatives: AlternativeQuery[] = [];
  for (const c of candidates) {
    if (alternatives.length >= limit) break;
    const count = searchEntries(entries, c.term, options).length;
    if (count === 0) continue;
    alternatives.push({ term: c.term, count, reason: c.reason, note: c.note });
  }
  return alternatives;
}
