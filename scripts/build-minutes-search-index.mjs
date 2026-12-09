// 会議録検索（第1段階：書誌情報）の索引を作る。
//
// 入力：取得済みの会議録を発言単位に分けた内部データ（Git管理外の .claude/minutes-raw/speeches/*.jsonl）。
// 出力：public/data/minutes-index/{西暦年}.json（年ごとに分割。ページを開いて検索したときだけ読み込む）。
//
// 出力に含めるのは書誌情報だけ：会議日・会議録ファイル名・発言の順番・発言位置（公式の会議録へのリンク用）・
// 発言者の氏名・発言当時の役職・発言区分。発言の本文・抜粋・本文由来の語は一切含めない（第2・第3段階は公開しない）。
// 人物IDは、議員・議長等の発言で、氏名が人物データの1人だけに完全一致し、かつ選挙の当選記録で発言日に在任していたと確認できた場合に限って付ける。
//
// 内部データがない環境（CIなど）では何もしない（既存の索引を消さない）。
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const RAW = join(ROOT, ".claude/minutes-raw/speeches");
const OUT = join(ROOT, "public/data/minutes-index");
if (!existsSync(RAW)) {
  console.log("[minutes-search-index] 内部データがないため、索引の再生成をしません（既存の索引を使います）");
  process.exit(0);
}
const read = (p) => JSON.parse(readFileSync(join(ROOT, p), "utf8"));
const ledger = read("src/data/minutesLedger.json");
const dayToSession = new Map();
const dayLabel = new Map();
for (const s of ledger.sessions) for (const d of s.meetingDays) { dayToSession.set(d.fileName, s.id); dayLabel.set(d.fileName, d.label); }
const norm = (s) => (s ?? "").replace(/[\s　]/g, "").replace(/瀨/g, "瀬").replace(/髙/g, "高").replace(/﨑/g, "崎").replace(/櫻/g, "桜");
const people = [...read("src/data/members.json"), ...read("src/data/formerMembers.json")];
const byName = new Map();
for (const p of people) byName.set(norm(p.name), [...(byName.get(norm(p.name)) ?? []), p.id]);

// 在任の裏付け：市議会議員選挙（補欠選挙を含む）の当選者（electionResults.json の linkedProfileId）。
// 一般選挙の日から次の一般選挙の前日までを、その選挙の当選者の任期とみなす（補欠選挙の当選者は当選日から次の一般選挙まで）。
// 候補者名は投票用紙の表記（ひらがな等）のため、氏名ではなく当選者に結び付いた人物ID（linkedProfileId）で照合する。
// 合併の在任特例など、選挙を経ない在任は確認できないため人物IDを付けない。
const elections = read("src/data/electionResults.json").filter((e) => e.electionType !== "mayor").sort((a, b) => a.electionDate.localeCompare(b.electionDate));
const generals = elections.filter((e) => !/byelection/.test(e.id)).map((e) => e.electionDate);
const nextGeneral = (d) => generals.find((g) => g > d) ?? "9999-12-31";
const terms = []; // { personId, from, to }
for (const e of elections) for (const c of e.candidates) if (c.elected && c.linkedProfileId) terms.push({ personId: c.linkedProfileId, from: e.electionDate, to: nextGeneral(e.electionDate) });
const inOffice = (personId, date) => terms.some((t) => t.personId === personId && t.from <= date && date < t.to);
// 市長：役職が「市長」の発言で、氏名が歴代市長の1人だけに一致し、発言日がその任期内（archiveMayorTerms.json）の場合だけ人物IDを付ける。
const mayors = read("src/data/archiveMayors.json");
const mayorTerms = read("src/data/archiveMayorTerms.json");
const mayorOn = (name, date) => {
  const c = mayors.filter((m) => norm(m.name) === name);
  if (c.length !== 1) return null;
  return mayorTerms.some((t) => t.mayorId === c[0].id && t.termStart <= date && date <= (t.termEnd ?? "9999-12-31")) ? c[0].id : null;
};
const CHAIR = /^(議長|副議長|臨時議長|仮議長|前議長)$/;
const kindOf = (role) => {
  if (!role) return 1; // 議員の発言（質問・質疑・討論・動議など。区分は本文を見ないと分からないため分けない）
  if (CHAIR.test(role)) return 0; // 議事進行
  if (/委員長$|副委員長$/.test(role)) return 2; // 委員長報告等
  return 3; // 市長・職員等の発言（答弁・説明など）
};
const KINDS = ["議事進行", "議員の発言", "委員長の報告等", "市長・職員等の発言"];
const MAX = { name: 20, role: 60 };

const years = new Map();
let total = 0, withPerson = 0;
for (const f of readdirSync(RAW).sort()) {
  const lines = readFileSync(join(RAW, f), "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
  if (!lines.length) continue;
  const fileName = f.replace(/\.jsonl$/, "");
  const date = lines[0].date;
  const y = Number(date.slice(0, 4));
  if (!years.has(y)) years.set(y, { names: [], roles: [], days: [] });
  const Y = years.get(y);
  const idx = (arr, v) => { let i = arr.indexOf(v); if (i < 0) { arr.push(v); i = arr.length - 1; } return i; };
  const sp = [];
  for (const s of lines) {
    const m = s.sourceUrl.match(/\/([A-Z]\d{6}[A-Z])\/(\d+)\//);
    if (!m || m[1] !== fileName) throw new Error(`発言位置を読めません: ${s.speechId}`);
    const name = norm(s.name); // 照合用（字体をそろえる）
    const display = (s.name ?? "").replace(/[\s　]/g, ""); // 表示用（会議録の表記のまま）
    const role = s.role ?? "";
    if (name.length > MAX.name || role.length > MAX.role) throw new Error(`書誌情報として長すぎる値: ${s.speechId}`);
    const kind = kindOf(role);
    // 人物ID：議員の発言（役職なし）・議長等で、氏名が1人だけに一致する場合のみ。
    // 人物データでも氏名が1人だけに一致し、かつ選挙の当選記録で発言日に在任していたことを確認できた場合だけ。
    const cand = kind <= 2 ? byName.get(name) ?? [] : [];
    const personId = role === "市長" ? mayorOn(name, date) : cand.length === 1 && inOffice(cand[0], date) ? cand[0] : null;
    if (personId) withPerson++;
    sp.push(personId ? [Number(m[2]), idx(Y.names, display), idx(Y.roles, role), kind, personId] : [Number(m[2]), idx(Y.names, display), idx(Y.roles, role), kind]);
    total++;
  }
  Y.days.push({ f: fileName, d: date, s: dayToSession.get(fileName) ?? null, l: dayLabel.get(fileName) ?? null, sp });
}
mkdirSync(OUT, { recursive: true });
const sessions = ledger.sessions.map((x) => ({ id: x.id, title: x.title.replace(/s+/g, " "), year: x.year, siteSessionId: x.siteSessionId ?? null }));
// 人物IDの表示用：議員・元議員の氏名と読み（人物データにあるもの）、市長のページのスラッグ。
const persons = {};
for (const p of people) persons[p.id] = { name: p.name.replace(/[\s　]/g, ""), kana: (p.nameKana ?? "").replace(/[\s　]/g, ""), path: `/members/${p.id}` };
for (const m of mayors) persons[m.id] = { name: m.name.replace(/[\s　]/g, ""), kana: (m.nameKana ?? "").replace(/[\s　]/g, ""), path: `/mayors/${m.slug}` };
const manifest = { persons, sessions, generatedAt: new Date().toISOString().slice(0, 10), stage: "bibliographic", kinds: KINDS, urlTemplate: "https://www.kensakusystem.jp/nobeoka/cgi-bin3/GetText3.exe?48o046ot0cia1xvtw7/{fileName}/{pos}/10/1//0/0", years: [], totalSpeeches: total, speechesWithPersonId: withPerson };
for (const [y, Y] of [...years.entries()].sort((a, b) => a[0] - b[0])) {
  const body = { year: y, names: Y.names, roles: Y.roles, days: Y.days };
  const json = JSON.stringify(body);
  writeFileSync(join(OUT, `${y}.json`), json + "\n");
  manifest.years.push({ year: y, days: Y.days.length, speeches: Y.days.reduce((a, d) => a + d.sp.length, 0), bytes: Buffer.byteLength(json) });
}
writeFileSync(join(OUT, "manifest.json"), JSON.stringify(manifest, null, 1) + "\n");
console.log(`[minutes-search-index] ${manifest.years.length}年分・発言${total}件（人物ID付き ${withPerson}件）`);
