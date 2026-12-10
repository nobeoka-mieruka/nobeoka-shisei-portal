/**
 * 自然な日本語の質問を、既存の検索で使える条件に読み替える（外部のAIサービスは使わない、規則による読み取り）。
 *
 * 例：「障がい福祉について質問した議員は誰か」
 *   → キーワード「障がい福祉」、資料の種類＝一般質問、集計＝人物ごと
 * 読み取った条件は画面に表示し、利用者が元の文のままの検索に戻せるようにする（読み取りを断定しない）。
 * 回答の文章は生成しない。結果は既存の検索結果（出典つき）と、プログラムによる集計だけで示す。
 * 討論と採決は区別する：「討論」という語があるときだけ討論での立場、それ以外の賛成・反対は採決での賛否として扱う。
 */
import { parseBillNumber, parseYear } from "./minutesSearch.ts";
import type { SearchEntryType } from "../types";

export type QuestionIntent = "who" | "list";
export type StanceIntent = "for" | "against" | null;

export interface PersonRef {
  id: string;
  name: string;
  /** 人物ページのURL */
  url: string;
  kind: "member" | "former-member" | "mayor";
}

export interface UnderstoodQuery {
  /** 質問文として読み替えたか（false のときは元の文のまま検索する） */
  isQuestion: boolean;
  original: string;
  /** 検索に使うキーワード（空白区切り） */
  keywords: string;
  types: SearchEntryType[];
  intent: QuestionIntent;
  stance: StanceIntent;
  billNumber: string | null;
  fromYear: number | null;
  toYear: number | null;
  persons: PersonRef[];
  wantsMinutes: boolean;
  wantsDebate: boolean;
  wantsRollCall: boolean;
  wantsPoliticalFunds: boolean;
  /** 読み取った会期（年は西暦） */
  sessionRef?: { year: number; month: number; kind: "定例会" | "臨時会"; number: number | null } | null;
  /** 読み取った内容の説明（画面に表示する） */
  readings: string[];
}

// 質問の言い回し（取り除いてキーワードを残す）
const QUESTION_PHRASES: RegExp[] = [
  /(を|に)?(ついて|関して|関する)?(過去に)?(どのような|どんな)(議論|発言|質問|答弁|意見)が(あった|ありました|された|されました)?(か|の)?[？?]?$/,
  /(について|に関して|に関する|の)?(質問|発言|議論|答弁|討論|反対討論|賛成討論)(を)?(した|している|された|行った)?(議員|人|方)?(は|が)?(誰|だれ|どなた)(か|ですか|でしょうか)?[？?]?$/,
  /(は|が)?(誰|だれ|どなた)(か|ですか|でしょうか)?[？?]?$/,
  /(を)?(教えて|知りたい|調べたい|見たい)(ください|下さい)?(。)?$/,
  // 「〜はいつからいつまでか」「〜はいくらか」「〜は何件か」などの問いの形（問いの語は検索に使わない）
  /(は|が)?(いつからいつまで|いつ|いくら|何件|何人|何年|何回|どこ|どうなった|どうだった)(です|でした)?(か)?[？?]?$/,
  // 「〇〇で何が審議されたか」「〇〇の日程を知りたい」
  /(で|に|では)?(何|なに)が(審議|議論|議決|可決|提出)(され)?(た|ました)?(か)?[？?]?$/,
  /の(日程|会期|開催日)(を|が)?(知りたい|教えて)?(ください)?$/,
  /の(収入と支出|収入や支出|収支|お金の流れ)(を|が)?$/,
  // 議案：「〇〇は可決した？」「〇〇の議決結果」
  /(は|が)?(可決|否決|承認|同意|採択|不採択|認定)(した|された|されました|しました|され(て)?いる)?(か)?[？?]?$/,
  /の(議決結果|採決結果|審議結果|議決|採決)$/,
  // 公約：「〇〇はどうなった」「〇〇の進捗」「〇〇の進み具合」
  /(は|が)?(どうなった|どうなっている|どうなっていますか|進んでいる|進んでいますか)(か)?[？?]?$/,
  /の(進捗|進み具合|進捗状況|達成状況)$/,
  // 「令和8年3月定例会の会期は」「〇〇の結果は」：対象を指す語だけを残す
  /の(会期|日程|開催期間|結果|内容|概要|進捗状況|進捗)(は|を)?$/,
  /[？?。]$/,
];
const FILLER = /(について|に関して|に関する|における|の中で|過去に|これまでに|延岡市の|延岡市議会の|延岡市議会で|議会で|年間|の公約で|公約で|公約の)/g;
const TOPIC_WORDS =
  /(一般質問|質問|答弁|議論|発言|議案|討論|反対討論|賛成討論|反対|賛成|記名投票|議員別の賛否|個人別の賛否|政治資金|会議録|歴代市長|元議員|元市議|議員|市長|落札した(業者|会社|企業)|落札者|入札結果|入札)(を|に|は|が|の|で|した|して|する)?/g;

const TYPE_WORDS: [RegExp, SearchEntryType[], string][] = [
  [/一般質問|質問した/, ["question", "speech"], "一般質問"],
  [/答弁/, ["speech", "question"], "一般質問と答弁"],
  [/議案|条例案|予算案|補正予算|会計予算|可決|否決|議決|採決|決算の認定|専決処分/, ["bill", "council-document"], "議案"],
  [/政治資金|寄附|献金|後援会|政治団体/, ["political-fund"], "政治資金"],
  [/公約/, ["promise", "policy"], "市長公約"],
  [/財政|決算|予算|人口(の)?(推移|統計|動態)/, ["finance", "theme", "page"], "財政・統計"],
  [/委員会/, ["committee"], "委員会"],
  [/入札|落札|予定価格/, ["bid"], "入札結果"],
  [/監査|指摘事項|措置状況/, ["audit"], "監査結果"],
  [/指定管理/, ["designated", "bill"], "指定管理者"],
  [/補助金|交付金|負担金|助成金/, ["subsidy"], "補助金・交付金"],
  [/計画|行政評価|行財政改革|KPI/, ["plan"], "行政計画・評価"],
  [/歴代市長|市長/, ["mayor", "press-conference"], "市長"],
  [/元議員|元市議/, ["former-member"], "元議員"],
];

const norm = (s: string) =>
  (s ?? "")
    .normalize("NFKC")
    .replace(/[\s　]/g, "")
    .replace(/瀨/g, "瀬")
    .replace(/髙/g, "高")
    .replace(/﨑/g, "崎")
    .replace(/櫻/g, "桜");

/** 人物の表示名（「（元議員）」などの補足を除く） */
export const personDisplayName = (p: Pick<PersonRef, "name">) => p.name.replace(/（[^）]*）|\([^)]*\)/g, "").trim();

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function understandQuery(raw: string, persons: PersonRef[], currentYear: number): UnderstoodQuery {
  const original = (raw ?? "").trim();
  const q = original.normalize("NFKC");
  const readings: string[] = [];
  const out: UnderstoodQuery = {
    isQuestion: false,
    original,
    keywords: original,
    types: [],
    intent: "list",
    stance: null,
    billNumber: null,
    fromYear: null,
    toYear: null,
    persons: [],
    wantsMinutes: false,
    wantsDebate: false,
    wantsRollCall: false,
    wantsPoliticalFunds: false,
    readings,
  };
  if (!q) return out;
  const mentioned = persons.filter((p) => {
    const n = norm(personDisplayName(p));
    return n.length >= 2 && norm(q).includes(n);
  });
  // 空白を含む・短い入力は、原則としてキーワード検索としてそのまま扱う（質問文ではない）。
  // ただし文末が問いの形（「〜は」「〜か」「？」「教えて」「誰」「いつ」「いくら」など）なら、短くても・空白があっても質問として読む
  // （例：「人口は？」「稲田 雅之 議員の 会派は」）。「予算 決算」「観光」のような語の並びは読み替えない。
  const compactQ = q.replace(/\s/g, "");
  const strongQuestion =
    (compactQ.length >= 4 && /(誰|だれ|どなた|教えて|知りたい|いつ|いくら|何件|何人|どこ|どうなった|どうなって|[？?]$|[^いう]か$|は$|の(進捗|進み具合|議決結果|採決結果)$)/.test(compactQ)) ||
    // 「〇〇後援会の政治資金」「〇〇元市長の経歴」のような、調べたい事柄を後ろに付けた語句
    (compactQ.length >= 6 && /.+の(政治資金|収支報告書|収支|政治団体|後援会|経歴|在任期間|プロフィール)$/.test(compactQ)) ||
    // 人物名を含む問い（空白を含んでもよい。例：「三浦 久知 元市長の経歴」）
    (mentioned.length > 0 && compactQ.length >= 5 && /(令和|平成|\d{4}年|の|発言|質問|答弁|討論)/.test(compactQ));
  // 会期の指定（「令和4年12月定例会」「2023年7月の臨時会（3）」）は、問いの形でなくても読み取る
  const sessionMatch = compactQ.match(/(令和|平成|R|H)(元|\d{1,2})年|(\d{4})年/i) && compactQ.match(/(?:(令和|平成|R|H)(元|\d{1,2})|(\d{4}))年(?:度)?(\d{1,2})月(?:の)?(定例会|臨時会)(?:[（(](\d)[）)])?/i);
  if (sessionMatch) {
    const y = parseYear(sessionMatch[3] ?? `${sessionMatch[1]}${sessionMatch[2]}`);
    if (y) out.sessionRef = { year: y, month: Number(sessionMatch[4]), kind: sessionMatch[5] as "定例会" | "臨時会", number: sessionMatch[6] ? Number(sessionMatch[6]) : null };
  }
  const looksLikeQuestion =
    Boolean(out.sessionRef) ||
    strongQuestion ||
    (!/\s/.test(q) &&
      ((q.length >= 8 &&
        /(誰|だれ|どなた|どのような|どんな|教えて|について|に関する|に関して|か[？?]?$|[？?]$|は$|いつ|いくら|何件|何人|した議員|議論|答弁|発言|質問|討論|記名投票|過去\d+年)/.test(q)) ||
        // 人物名を含む短い問い（例：「松田和己の発言」）
        (mentioned.length > 0 && q.length >= 5 && /(令和|平成|\d{4}年|の|発言|質問|答弁|討論)/.test(q))));
  if (!looksLikeQuestion) return out;
  out.isQuestion = true;
  if (out.sessionRef) readings.push(`会期：${out.sessionRef.year}年${out.sessionRef.month}月の${out.sessionRef.kind}${out.sessionRef.number ? `（${out.sessionRef.number}）` : ""}`);

  // 「」で囲まれた語（件名など）は1つの語として扱い、中の年（例：「令和7年度〇〇工事」）を年の条件として読まない
  const quoted: string[] = [];
  let rest = q.replace(/「([^」]+)」/g, (_m, inner: string) => {
    quoted.push(inner);
    return ` 〔Q${quoted.length - 1}〕 `;
  });
  // 年・期間
  const past = rest.match(/過去(\d{1,2})年(間)?/);
  if (past) {
    out.toYear = currentYear;
    out.fromYear = currentYear - Number(past[1]) + 1;
    rest = rest.replace(past[0], "");
  }
  const range = rest.match(/(令和|平成|R|H)?(元|\d{1,4})年(度)?(から|〜|~|－|-)(令和|平成|R|H)?(元|\d{1,4})年(度)?(まで)?/i);
  if (range) {
    const a = parseYear(`${range[1] ?? ""}${range[2]}`);
    const b = parseYear(`${range[5] ?? range[1] ?? ""}${range[6]}`);
    if (a && b) {
      out.fromYear = a;
      out.toYear = b;
      rest = rest.replace(range[0], "");
    }
  } else if (!past) {
    const one = rest.match(/(令和|平成|R|H)(元|\d{1,2})年(度)?|(\d{4})年(度)?/i);
    // 「令和2年度延岡市介護保険特別会計歳入歳出決算の認定」のように、年度の直後に「延岡市」が続くのは議案の件名の一部。
    // 年の条件にせず件名として探す（決算の認定は翌年に議決されるため、年で絞ると見つからない）
    const partOfTitle = one && /^延岡市/.test(rest.slice((one.index ?? 0) + one[0].length));
    if (one && !partOfTitle) {
      const y = parseYear(one[4] ?? `${one[1]}${one[2]}`);
      if (y) {
        out.fromYear = y;
        out.toYear = y;
        rest = rest.replace(one[0], "");
      }
    }
  }
  if (out.fromYear !== null && out.toYear !== null)
    readings.push(out.fromYear === out.toYear ? `年：${out.fromYear}年` : `期間：${out.fromYear}〜${out.toYear}年`);

  // 議案番号
  const bill = rest.match(/(議案|決議|意見書|請願|陳情)第?([0-9]{1,4})号?/);
  if (bill && parseBillNumber(`${bill[1]}第${bill[2]}号`)) {
    out.billNumber = `${bill[1]}第${bill[2]}号`;
    rest = rest.replace(bill[0], "");
    readings.push(`議案番号：${out.billNumber}`);
  }

  // 討論と採決の区別
  const stanceWord: StanceIntent = /反対/.test(rest) ? "against" : /賛成/.test(rest) ? "for" : null;
  if (/討論/.test(rest)) {
    out.wantsDebate = true;
    out.stance = stanceWord;
    readings.push(`討論：${stanceWord === "against" ? "反対の立場" : stanceWord === "for" ? "賛成の立場" : "すべて"}（討論での立場で、採決での賛否ではありません）`);
  } else if (stanceWord || /記名投票|個人別の賛否|議員別の賛否/.test(rest)) {
    out.wantsRollCall = true;
    out.stance = stanceWord;
    readings.push("採決：議員ごとの賛否は記名投票の場合だけ会議録に記録されています（起立・異議なしの採決では分かりません）");
  }
  if (/会議録|発言|答弁|議論/.test(rest)) out.wantsMinutes = true;
  if (/政治資金|寄附|献金|後援会|政治団体/.test(rest)) out.wantsPoliticalFunds = true;

  // 人物
  for (const p of mentioned) {
    const name = personDisplayName(p);
    out.persons.push({ ...p, name });
    rest = rest.replace(new RegExp(name.split(/\s+/).map(escapeRe).join("[\\s　]*") + "(議員|市長|氏|さん)?"), " ");
  }
  if (out.persons.length) readings.push(`人物：${out.persons.map((p) => p.name).join("、")}`);

  // 資料の種類
  const typeLabels: string[] = [];
  for (const [re, types, label] of TYPE_WORDS) {
    if (re.test(q)) {
      for (const t of types) if (!out.types.includes(t)) out.types.push(t);
      typeLabels.push(label);
    }
  }
  if (typeLabels.length) readings.push(`資料の種類：${typeLabels.join("・")}`);
  if (/(誰|だれ|どなた|どの議員)/.test(q)) {
    out.intent = "who";
    readings.push("集計：人物ごとにまとめる");
  }

  // キーワード：質問の言い回しと、読み取り済みの語を除いた残り
  for (const re of QUESTION_PHRASES) rest = rest.replace(re, "");
  rest = rest
    .replace(FILLER, " ")
    .replace(TOPIC_WORDS, " ")
    .replace(/(誰|だれ|どなた)(が|は)?|したか|か$/g, " ")
    .replace(/[、。，．！!？?「」]/g, " ")
    .split(/\s+/)
    .map((w) => w.replace(/^(の|を|に|は|が|で|と|や)+/, "").replace(/(の|を|に|は|が|で|と|や|した|して|する|された|だった|でした)+$/, ""))
    .filter((w) => !/^(だった|でした|について|など)$/.test(w))
    .filter((w) => w.length > 0)
    .map((w) => w.replace(/〔Q(\d+)〕/g, (_m, i: string) => quoted[Number(i)] ?? ""))
    .filter((w) => w.length > 0)
    .join(" ");
  out.keywords = rest;
  if (rest) readings.unshift(`キーワード：${rest}`);
  return out;
}

/** 検索結果のURL・IDから人物を取り出す（一般質問・発言は /members/{id}/… や question-gq…-{id}）。 */
export function personIdFromResult(url: string, id: string): string | null {
  const m = url.match(/^\/members\/([a-z]+\d+)(\/|$)/);
  if (m) return m[1];
  const q = id.match(/^question-gq\d{4}-\d{2}-([a-z]+\d+)$/);
  if (q) return q[1];
  return null;
}

/**
 * 検索ページと評価スクリプト（scripts/eval-ai-answer.mjs）で共通の、質問の読み取りを試すかどうかの判定。
 * 実際に質問として扱うかは understandQuery の isQuestion で決まる（短い語・語の並びは読み替えない）。
 */
export function isQuestionCandidate(query: string): boolean {
  return query.trim().replace(/\s/g, "").length >= 4;
}
