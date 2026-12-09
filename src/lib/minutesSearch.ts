/**
 * 会議録検索の共通処理（表記ゆれ・和暦西暦・AND/OR/完全一致・議案番号）。
 *
 * 第1段階（書誌情報）だけを公開する。検索対象は、会議日・会期名・発言者の氏名・発言当時の役職・発言区分・
 * 既存の確認済みデータ（議案の採決箇所・討論）であり、発言の本文は公開ビルドに含めない。
 */

import { toEraYearLabel } from "../config/site.ts";

/** 公開段階のフラグ。第2・第3段階は、本文や索引そのものを公開ビルドに含めていないため、true にしても本文は表示されない。 */
export const MINUTES_SEARCH_STAGES = {
  /** 第1段階：書誌情報・確認済みデータ・公式会議録へのリンク */
  bibliographic: true,
  /** 第2段階：本文のキーワード検索・短い抜粋（利用条件・個人情報・品質の確認待ち） */
  bodyKeyword: false,
  /** 第3段階：発言全文の掲載（公開しない方針） */
  fullText: false,
} as const;

/** 照合用の正規化：全角半角・空白・異体字（瀨・髙・﨑・櫻）・カタカナ→ひらがな。 */
export function normalizeForMatch(s: string): string {
  return (s ?? "")
    .normalize("NFKC")
    .replace(/[\s　]/g, "")
    .replace(/瀨/g, "瀬")
    .replace(/髙/g, "高")
    .replace(/﨑/g, "崎")
    .replace(/櫻/g, "桜")
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
    .toLowerCase();
}

const ERA: Record<string, number> = { 令和: 2018, 平成: 1988, 昭和: 1925, r: 2018, h: 1988, s: 1925 };

/** 「2023」「令和5年」「令和元年」「R5」「H30」などを西暦年に変換する。読めなければ null。 */
export function parseYear(input: string): number | null {
  const t = (input ?? "").normalize("NFKC").replace(/\s/g, "").replace(/年度?$/, "").toLowerCase();
  if (!t) return null;
  if (/^\d{4}$/.test(t)) return Number(t);
  const m = t.match(/^(令和|平成|昭和|r|h|s)(元|\d{1,2})$/);
  if (!m) return null;
  const n = m[2] === "元" ? 1 : Number(m[2]);
  return ERA[m[1]] + n;
}

/** 西暦年の和暦表記（2019年は改元の年のため「平成31年／令和元年」）。換算は src/config/site.ts に一本化。 */
export function eraLabel(year: number): string {
  return year === 2019 ? "平成31年／令和元年" : toEraYearLabel(year);
}

export type MatchMode = "and" | "or" | "exact";

/** 検索語を分ける。「"…"」で囲んだ部分は1語として扱う。 */
export function splitTerms(q: string): string[] {
  const out: string[] = [];
  const re = /"([^"]+)"|“([^”]+)”|「([^」]+)」|(\S+)/g;
  for (const m of (q ?? "").normalize("NFKC").matchAll(re)) {
    const t = (m[1] ?? m[2] ?? m[3] ?? m[4] ?? "").trim();
    if (t && !/^(and|or)$/i.test(t)) out.push(t);
  }
  return out;
}

/** 検索語の中に OR（大文字小文字・「｜」）があれば OR 検索とみなす。 */
export function detectMode(q: string, fallback: MatchMode): MatchMode {
  if (/(^|\s)or(\s|$)/i.test((q ?? "").normalize("NFKC")) || /[|｜]/.test(q ?? "")) return "or";
  return fallback;
}

/** 書誌情報の文字列（氏名・役職・会期名など）が検索語に一致するか。 */
export function matchText(haystack: string, q: string, mode: MatchMode): boolean {
  const h = normalizeForMatch(haystack);
  if (mode === "exact") {
    const t = normalizeForMatch((q ?? "").replace(/^["“「](.*)["”」]$/, "$1"));
    return t.length > 0 && h.includes(t);
  }
  const terms = splitTerms((q ?? "").replace(/[|｜]/g, " ")).map(normalizeForMatch).filter(Boolean);
  if (terms.length === 0) return true;
  return mode === "or" ? terms.some((t) => h.includes(t)) : terms.every((t) => h.includes(t));
}

/** 「議案第108号」「議案108」「決議第1号」「108」などを、議案IDの種別と番号に変換する。 */
export function parseBillNumber(input: string): { kind: string | null; number: number } | null {
  const t = (input ?? "").normalize("NFKC").replace(/\s/g, "");
  const m = t.match(/^(議案|決議|意見書|請願|陳情)?第?(\d{1,4})号?$/);
  if (!m) return null;
  const kinds: Record<string, string> = { 議案: "gian", 決議: "ketsugi", 意見書: "ikensho", 請願: "seigan", 陳情: "chinjo" };
  return { kind: m[1] ? kinds[m[1]] : null, number: Number(m[2]) };
}

const KIND_LABEL: Record<string, string> = { gian: "議案", ketsugi: "決議", ikensho: "意見書", seigan: "請願", chinjo: "陳情" };

/** 議案ID（例：2023-03-gian-108）から「議案第108号」の表記を作る。 */
export function billLabelFromId(billId: string): string {
  const m = billId.match(/-([a-z]+)-(\d+)$/);
  return m ? `${KIND_LABEL[m[1]] ?? m[1]}第${m[2]}号` : billId;
}

/** 議案IDが議案番号の指定に一致するか。 */
export function billIdMatches(billId: string, q: { kind: string | null; number: number }): boolean {
  const m = billId.match(/-([a-z]+)-(\d+)$/);
  if (!m) return false;
  return Number(m[2]) === q.number && (q.kind === null || q.kind === m[1]);
}

/** 検索語の該当箇所を強調表示するための分割（XSS を避けるため、HTML ではなく文字列の配列を返す）。 */
export function highlightParts(text: string, q: string): { text: string; hit: boolean }[] {
  const terms = splitTerms((q ?? "").replace(/[|｜]/g, " ")).filter(Boolean);
  if (!text || terms.length === 0) return [{ text, hit: false }];
  const norm = normalizeForMatch;
  // 文字ごとに正規化した位置を対応付けて、元の表記のまま該当箇所を切り出す。
  const chars = [...text];
  const normChars = chars.map((c) => norm(c));
  const joined = normChars.join("");
  const marks = new Array(chars.length).fill(false);
  const starts: number[] = [];
  let acc = 0;
  for (const nc of normChars) { starts.push(acc); acc += nc.length; }
  for (const t of terms.map(norm).filter(Boolean)) {
    let i = joined.indexOf(t);
    while (i >= 0) {
      const end = i + t.length;
      for (let k = 0; k < chars.length; k++) if (starts[k] < end && starts[k] + normChars[k].length > i) marks[k] = true;
      i = joined.indexOf(t, i + 1);
    }
  }
  const out: { text: string; hit: boolean }[] = [];
  for (let k = 0; k < chars.length; k++) {
    const last = out[out.length - 1];
    if (last && last.hit === marks[k]) last.text += chars[k];
    else out.push({ text: chars[k], hit: marks[k] });
  }
  return out;
}

// ---- 検索の中核（ページとテストで共有する純粋関数） ----

export type IndexSpeech = [number, number, number, number, string?];
export interface MinutesYearFile {
  year: number;
  names: string[];
  roles: string[];
  days: { f: string; d: string; s: string | null; l: string | null; sp: IndexSpeech[] }[];
}
export interface MinutesManifest {
  generatedAt: string;
  kinds: string[];
  urlTemplate: string;
  totalSpeeches: number;
  speechesWithPersonId: number;
  years: { year: number; days: number; speeches: number }[];
  sessions: { id: string; title: string; year: number; siteSessionId: string | null }[];
  persons: Record<string, { name: string; kana: string; path: string }>;
}
export interface MinutesQuery {
  q: string;
  mode: MatchMode;
  speaker: string;
  person: string;
  role: string;
  kind: string;
  from: string;
  to: string;
  date: string;
  session: string;
  bill: string;
  debate: string;
  page: number;
}
export const EMPTY_MINUTES_QUERY: MinutesQuery = { q: "", mode: "and", speaker: "", person: "", role: "", kind: "", from: "", to: "", date: "", session: "", bill: "", debate: "", page: 1 };
export const hasMinutesCondition = (q: MinutesQuery) =>
  !!(q.q || q.speaker || q.person || q.role || q.kind || q.from || q.to || q.date || q.session || q.bill || q.debate);

/** 会議録ファイル名＋発言位置（例：R050328A/20868）で引く、既存の確認済みデータ等の付加情報。 */
export interface MinutesExtras<D, A> {
  billsByPos: Map<string, string[]>;
  debateByPos: Map<string, D>;
  aiDebateByPos: Map<string, A>;
}
export interface MinutesHit<D, A> {
  key: string;
  date: string;
  fileName: string;
  pos: number;
  sessionId: string | null;
  sessionTitle: string;
  dayLabel: string | null;
  name: string;
  role: string;
  kindIndex: number;
  personId: string | null;
  bills: string[];
  debate: D | null;
  aiDebate: A | null;
}

/** 読み込むべき年（期間・開催日・会期で絞る）と、読めなかった入力の注記。 */
export function yearsForQuery(m: MinutesManifest, query: MinutesQuery): { years: number[]; notes: string[] } {
  const notes: string[] = [];
  let years = m.years.map((y) => y.year);
  const fromY = query.from ? parseYear(query.from) : null;
  const toY = query.to ? parseYear(query.to) : null;
  if (query.from && fromY === null) notes.push(`「${query.from}」を年として読めませんでした（例：2019、令和元年、H30）。`);
  if (query.to && toY === null) notes.push(`「${query.to}」を年として読めませんでした。`);
  if (fromY) years = years.filter((y) => y >= fromY);
  if (toY) years = years.filter((y) => y <= toY);
  if (query.date) years = years.filter((y) => String(y) === query.date.slice(0, 4));
  const session = query.session ? m.sessions.find((s) => s.id === query.session) : null;
  if (session) years = years.filter((y) => y === session.year);
  if (query.bill && !parseBillNumber(query.bill)) notes.push(`「${query.bill}」を議案番号として読めませんでした（例：議案第108号、決議第1号）。`);
  return { years, notes };
}

/** 書誌情報の索引を条件で絞り込む。結果は新しい会議日順。 */
export function searchMinutesIndex<D extends { stance: string; agendaBillId?: string | null }, A extends { stance: string }>(
  m: MinutesManifest,
  files: MinutesYearFile[],
  query: MinutesQuery,
  extras: MinutesExtras<D, A>,
): MinutesHit<D, A>[] {
  const session = query.session ? m.sessions.find((s) => s.id === query.session) ?? null : null;
  const billQ = query.bill ? parseBillNumber(query.bill) : null;
  if (query.bill && !billQ) return [];
  const fromY = query.from ? parseYear(query.from) : null;
  const toY = query.to ? parseYear(query.to) : null;
  const sessionTitle = new Map(m.sessions.map((s) => [s.id, s.title]));
  const mode = detectMode(query.q, query.mode);
  const speakerQ = normalizeForMatch(query.speaker);
  const kanaIds = speakerQ
    ? new Set(
        Object.entries(m.persons)
          .filter(([, p]) => p.kana && normalizeForMatch(p.kana).includes(speakerQ))
          .map(([id]) => id),
      )
    : new Set<string>();
  const out: MinutesHit<D, A>[] = [];
  for (const file of files) {
    for (const day of file.days) {
      if (query.date && day.d !== query.date) continue;
      if (session && day.s !== session.id) continue;
      const y = Number(day.d.slice(0, 4));
      if ((fromY !== null && y < fromY) || (toY !== null && y > toY)) continue;
      const title = (day.s && sessionTitle.get(day.s)) || "会期不明";
      for (const [pos, ni, ri, kind, personId] of day.sp) {
        const name = file.names[ni];
        const role = file.roles[ri] || "議員";
        const key = `${day.f}/${pos}`;
        if (query.person && personId !== query.person) continue;
        if (speakerQ && !normalizeForMatch(name).includes(speakerQ) && !(personId && kanaIds.has(personId))) continue;
        if (query.role && !matchText(role, query.role, "and")) continue;
        if (query.kind && String(kind) !== query.kind) continue;
        const bills = extras.billsByPos.get(key) ?? [];
        const debate = extras.debateByPos.get(key) ?? null;
        const aiDebate = extras.aiDebateByPos.get(key) ?? null;
        if (billQ && !bills.some((b) => billIdMatches(b, billQ)) && !(debate?.agendaBillId && billIdMatches(debate.agendaBillId, billQ))) continue;
        if (query.debate && (debate ?? aiDebate)?.stance !== query.debate) continue;
        if (query.q && !matchText(`${name} ${role} ${title} ${day.l ?? ""} ${day.d}`, query.q, mode)) continue;
        out.push({ key, date: day.d, fileName: day.f, pos, sessionId: day.s, sessionTitle: title, dayLabel: day.l, name, role, kindIndex: kind, personId: personId ?? null, bills, debate, aiDebate });
      }
    }
  }
  return out.sort((a, b) => b.date.localeCompare(a.date) || a.fileName.localeCompare(b.fileName) || a.pos - b.pos);
}
