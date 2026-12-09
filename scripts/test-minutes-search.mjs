// 会議録検索（第1段階：書誌情報）のテスト。
// 1) 表記ゆれ・和暦西暦・AND/OR/完全一致・議案番号・ハイライトの単体テスト
// 2) 公開する索引に本文が入っていないこと（項目の形・文字列の長さ、内部データがあれば本文の抜き取り照合）
// 3) 代表的な検索 100問以上を実データの索引で実行し、結果が条件を満たすこと
// 4) 複数AI独立照合の討論データの形（人による確認と表示しない・既存の確認済み43件と重複しない）
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  billIdMatches, billLabelFromId, detectMode, eraLabel, highlightParts, matchText, normalizeForMatch,
  parseBillNumber, parseYear, searchMinutesIndex, splitTerms, yearsForQuery, EMPTY_MINUTES_QUERY,
} from "../src/lib/minutesSearch.ts";

const ROOT = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const read = (p) => JSON.parse(readFileSync(join(ROOT, p), "utf8"));
let pass = 0;
const fails = [];
const t = (name, fn) => { try { fn(); pass++; } catch (e) { fails.push(`${name}: ${e.message}`); } };

// ---- 1. 単体テスト ----
for (const [inp, y] of [["2023", 2023], ["令和5年", 2023], ["令和元年", 2019], ["R5", 2023], ["r1", 2019], ["H30", 2018], ["平成30年度", 2018], ["平成12", 2000], ["平成31年", 2019], ["２０１９", 2019], ["昭和64", 1989], ["abc", null], ["", null], ["令和", null]])
  t(`parseYear ${inp}`, () => assert.equal(parseYear(inp), y));
t("eraLabel 2019", () => assert.equal(eraLabel(2019), "平成31年／令和元年"));
t("eraLabel 2023", () => assert.equal(eraLabel(2023), "令和5年"));
t("eraLabel 1989", () => assert.equal(eraLabel(1989), "平成元年"));
t("normalize 瀨", () => assert.equal(normalizeForMatch("早瀨 賢一"), normalizeForMatch("早瀬賢一")));
t("normalize kana", () => assert.equal(normalizeForMatch("ヒラタ"), "ひらた"));
t("normalize width", () => assert.equal(normalizeForMatch("ＡＢＣ　１"), "abc1"));
t("normalize 櫻", () => assert.equal(normalizeForMatch("櫻井"), normalizeForMatch("桜井")));
t("splitTerms quote", () => assert.deepEqual(splitTerms('市長 "第29回 定例会" OR 部長'), ["市長", "第29回 定例会", "部長"]));
t("detectMode or", () => assert.equal(detectMode("市長 OR 部長", "and"), "or"));
t("detectMode bar", () => assert.equal(detectMode("市長｜部長", "and"), "or"));
t("detectMode and", () => assert.equal(detectMode("市長 部長", "and"), "and"));
t("match and", () => assert.ok(matchText("健康福祉部長 令和5年", "健康 部長", "and")));
t("match and miss", () => assert.ok(!matchText("健康福祉部長", "健康 教育", "and")));
t("match or", () => assert.ok(matchText("健康福祉部長", "健康 教育", "or")));
t("match exact", () => assert.ok(matchText("令和 5年 第29回定例会", '"第29回定例会"', "exact")));
t("match exact miss", () => assert.ok(!matchText("第29回 臨時会", '"第29回定例会"', "exact")));
t("match empty", () => assert.ok(matchText("何でも", "", "and")));
for (const [inp, out] of [["議案第108号", { kind: "gian", number: 108 }], ["議案108", { kind: "gian", number: 108 }], ["決議第1号", { kind: "ketsugi", number: 1 }], ["108", { kind: null, number: 108 }], ["第９号", { kind: null, number: 9 }], ["意見書第7号", { kind: "ikensho", number: 7 }], ["請願 第3号", { kind: "seigan", number: 3 }], ["議案", null], ["abc", null]])
  t(`parseBillNumber ${inp}`, () => assert.deepEqual(parseBillNumber(inp), out));
t("billLabel", () => assert.equal(billLabelFromId("2023-03-gian-108"), "議案第108号"));
t("billLabel ketsugi", () => assert.equal(billLabelFromId("2024-12-ketsugi-6"), "決議第6号"));
t("billIdMatches", () => assert.ok(billIdMatches("2023-03-gian-108", { kind: "gian", number: 108 })));
t("billIdMatches kind", () => assert.ok(!billIdMatches("2023-03-ketsugi-108", { kind: "gian", number: 108 })));
t("billIdMatches any kind", () => assert.ok(billIdMatches("2023-03-ketsugi-1", { kind: null, number: 1 })));
t("highlight keeps original", () => assert.equal(highlightParts("早瀨賢一", "早瀬").map((p) => p.text).join(""), "早瀨賢一"));
t("highlight marks", () => assert.deepEqual(highlightParts("早瀨賢一", "早瀬").filter((p) => p.hit).map((p) => p.text), ["早瀨"]));
t("highlight no html", () => assert.ok(highlightParts("<script>市長</script>", "市長").every((p) => typeof p.text === "string")));

// ---- 2. 索引の形と本文の非公開 ----
const DIR = join(ROOT, "public/data/minutes-index");
const manifest = read("public/data/minutes-index/manifest.json");
const files = manifest.years.map((y) => read(`public/data/minutes-index/${y.year}.json`));
t("manifest totals", () => assert.equal(files.reduce((a, f) => a + f.days.reduce((b, d) => b + d.sp.length, 0), 0), manifest.totalSpeeches));
// 666会議日のうち4日は公式の会議録でも議事日程だけで発言がないため、索引は662日
t("manifest days 662", () => assert.equal(files.reduce((a, f) => a + f.days.length, 0), 662));
t("stage is bibliographic", () => assert.equal(manifest.stage, "bibliographic"));
const allowedYearKeys = ["days", "names", "roles", "year"];
const allowedDayKeys = ["d", "f", "l", "s", "sp"];
let maxStr = 0;
for (const f of files) {
  t(`year ${f.year} keys`, () => assert.deepEqual(Object.keys(f).sort(), allowedYearKeys));
  for (const d of f.days) {
    if (Object.keys(d).sort().join() !== allowedDayKeys.join()) fails.push(`day keys ${d.f}`);
    for (const sp of d.sp) if (!(sp.length === 4 || sp.length === 5) || sp.slice(0, 4).some((v) => !Number.isInteger(v))) fails.push(`speech shape ${d.f}`);
  }
  for (const s of [...f.names, ...f.roles]) maxStr = Math.max(maxStr, s.length);
}
t("no long strings in index (no body text)", () => assert.ok(maxStr <= 60, `最長 ${maxStr}字`));
for (const f of readdirSync(DIR)) t(`index file size ${f}`, () => assert.ok(statSync(join(DIR, f)).size < 200_000));

// 内部データがある環境（ローカル）では、本文から抜き出した文が公開物に含まれていないことを確かめる
const RAW = join(ROOT, ".claude/minutes-raw/speeches");
if (existsSync(RAW)) {
  const samples = [];
  const dayFiles = readdirSync(RAW).sort();
  for (let i = 0; i < dayFiles.length; i += 7) {
    const lines = readFileSync(join(RAW, dayFiles[i]), "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
    for (const s of lines.slice(1, 4)) {
      const sent = (s.normalized ?? "").split("。").find((x) => x.length >= 40);
      if (sent) samples.push(sent.slice(0, 30));
    }
  }
  const targets = [DIR, join(ROOT, "src/data/councilDebatesAiVerified.json"), join(ROOT, "src/data/billVoteEvents.json"), join(ROOT, "src/data/billMinutesVoteLinks.json")];
  if (existsSync(join(ROOT, "dist/assets"))) targets.push(join(ROOT, "dist/assets"), join(ROOT, "dist/data"), join(ROOT, "dist/council-minutes"));
  const texts = [];
  const walk = (p) => { if (!existsSync(p)) return; if (statSync(p).isDirectory()) for (const c of readdirSync(p)) walk(join(p, c)); else if (/\.(json|js|html)$/.test(p)) texts.push(readFileSync(p, "utf8")); };
  for (const p of targets) walk(p);
  const leaked = samples.filter((s) => texts.some((x) => x.includes(s)));
  t(`本文の抜き取り ${samples.length}文が公開物に含まれない`, () => assert.equal(leaked.length, 0, leaked.slice(0, 3).join(" / ")));
  t("内部フォルダが公開物の中にない", () => assert.ok(!existsSync(join(ROOT, "public/minutes-raw")) && !existsSync(join(ROOT, "dist/minutes-raw"))));
}

// ---- 3. 代表的な検索（100問以上） ----
const debates = read("src/data/councilDebateSpeeches.json").speeches;
const ai = read("src/data/councilDebatesAiVerified.json").debates;
const links = read("src/data/billMinutesVoteLinks.json").links;
const posKey = (u) => u.match(/\/([A-Z]\d{6}[A-Z])\/(\d+)\//)?.slice(1, 3).join("/") ?? "";
const billsByPos = new Map();
for (const [id, v] of Object.entries(links)) { const k = `${v[0]}/${v[1]}`; billsByPos.set(k, [...(billsByPos.get(k) ?? []), id]); }
const extras = { billsByPos, debateByPos: new Map(debates.map((d) => [posKey(d.sourceUrl), d])), aiDebateByPos: new Map(ai.map((d) => [posKey(d.sourceUrl), d])) };
const run = (q) => {
  const query = { ...EMPTY_MINUTES_QUERY, ...q };
  const { years } = yearsForQuery(manifest, query);
  return searchMinutesIndex(manifest, files.filter((f) => years.includes(f.year)), query, extras);
};
let queries = 0;
const qt = (name, q, check) => { queries++; t(`検索 ${name}`, () => check(run(q))); };
const nonEmpty = (r) => assert.ok(r.length > 0, "0件");

// 発言者（現職・元職の氏名）
const persons = Object.entries(manifest.persons).filter(([id]) => /^m\d/.test(id)).slice(0, 20);
for (const [id, p] of persons) qt(`発言者 ${p.name}`, { speaker: p.name }, (r) => { nonEmpty(r); assert.ok(r.every((x) => normalizeForMatch(x.name).includes(normalizeForMatch(p.name)) || x.personId === id)); });
// ふりがな
for (const [id, p] of persons.slice(0, 10)) qt(`ふりがな ${p.kana}`, { speaker: p.kana }, (r) => { nonEmpty(r); assert.ok(r.some((x) => x.personId === id)); });
// 人物ID（議員ページからの検索）
for (const [id] of persons.slice(0, 8)) qt(`人物 ${id}`, { person: id }, (r) => { nonEmpty(r); assert.ok(r.every((x) => x.personId === id)); });
// 市長（人物IDと任期）
const terms = read("src/data/archiveMayorTerms.json");
for (const mid of ["mayor-01", "mayor-02", "mayor-03", "mayor-13"]) qt(`市長 ${mid}`, { person: mid }, (r) => {
  nonEmpty(r);
  const ts = terms.filter((x) => x.mayorId === mid);
  assert.ok(r.every((x) => x.role === "市長" && ts.some((tm) => tm.termStart <= x.date && x.date <= (tm.termEnd ?? "9999"))));
});
// 役職
for (const role of ["市長", "教育長", "健康福祉部長", "総務部長", "委員長", "議長", "副市長", "消防長", "企画部長", "上下水道局長", "選挙管理委員会委員長", "農業委員会会長"]) qt(`役職 ${role}`, { role }, (r) => { nonEmpty(r); assert.ok(r.every((x) => normalizeForMatch(x.role).includes(normalizeForMatch(role)))); });
// 年（和暦・西暦）
for (const [inp, y] of [["2000", 2000], ["平成12年", 2000], ["H20", 2008], ["平成25", 2013], ["2016", 2016], ["平成31年", 2019], ["令和元年", 2019], ["R3", 2021], ["令和5年", 2023], ["2026", 2026]]) qt(`年 ${inp}`, { from: inp, to: inp }, (r) => { nonEmpty(r); assert.ok(r.every((x) => x.date.startsWith(String(y)))); });
// 期間
for (const [a, b] of [["H30", "R2"], ["2010", "2012"], ["令和3年", "令和4年"], ["平成20年", "平成21年"], ["2024", "2026"]]) qt(`期間 ${a}〜${b}`, { from: a, to: b }, (r) => { nonEmpty(r); const ya = parseYear(a), yb = parseYear(b); assert.ok(r.every((x) => +x.date.slice(0, 4) >= ya && +x.date.slice(0, 4) <= yb)); });
// 開催日（その日の発言数と一致）
const allDays = files.flatMap((f) => f.days);
for (let i = 0; i < allDays.length; i += 67) { const d = allDays[i]; qt(`開催日 ${d.d}`, { date: d.d }, (r) => assert.equal(r.length, allDays.filter((x) => x.d === d.d).reduce((a, x) => a + x.sp.length, 0))); }
// 会期
for (let i = 0; i < manifest.sessions.length; i += 18) { const s = manifest.sessions[i]; qt(`会期 ${s.title}`, { session: s.id }, (r) => { nonEmpty(r); assert.ok(r.every((x) => x.sessionId === s.id)); }); }
// 議案番号（採決を宣告した発言）
const linkEntries = Object.entries(links);
for (let i = 0; i < linkEntries.length; i += 90) {
  const [billId, v] = linkEntries[i];
  qt(`議案番号 ${billId}`, { bill: billLabelFromId(billId), date: (allDays.find((d) => d.f === v[0]) ?? {}).d ?? "" }, (r) => assert.ok(r.some((x) => x.fileName === v[0] && x.pos === v[1] && x.bills.includes(billId))));
}
// 討論の立場（確認済み＋複数AI照合の合計と一致）
for (const st of ["for", "against", "mixed"]) {
  const expected = new Set([...debates.filter((d) => d.stance === st).map((d) => posKey(d.sourceUrl)), ...ai.filter((d) => d.stance === st).map((d) => posKey(d.sourceUrl))]);
  qt(`討論 ${st}`, { debate: st }, (r) => assert.equal(r.length, expected.size));
}
// 区分
for (const k of ["0", "1", "2", "3"]) qt(`区分 ${k}`, { kind: k, from: "2025", to: "2025" }, (r) => { nonEmpty(r); assert.ok(r.every((x) => String(x.kindIndex) === k)); });
// キーワード（AND・OR・完全一致）
qt("AND 市長 第29回", { q: "市長 第29回定例会" }, (r) => { nonEmpty(r); assert.ok(r.every((x) => x.role.includes("市長") && x.sessionTitle.includes("第29回定例会"))); });
qt("OR 教育長 消防長", { q: "教育長 OR 消防長", from: "2024", to: "2024" }, (r) => { nonEmpty(r); assert.ok(r.every((x) => /教育長|消防長/.test(x.role))); });
qt("完全一致 第29回定例会", { q: '"第29回定例会"', mode: "exact" }, (r) => { nonEmpty(r); assert.ok(r.every((x) => x.sessionTitle.replace(/\s/g, "").includes("第29回定例会"))); });
qt("キーワード 臨時会", { q: "臨時会", from: "R5", to: "R5" }, (r) => { nonEmpty(r); assert.ok(r.every((x) => x.sessionTitle.includes("臨時会"))); });
qt("キーワード 会議日", { q: "2023-03-28" }, (r) => { nonEmpty(r); assert.ok(r.every((x) => x.date === "2023-03-28")); });
qt("キーワード 異体字", { q: "早瀬" }, (r) => { nonEmpty(r); assert.ok(r.every((x) => /早瀨|早瀬/.test(x.name))); });
// 組み合わせ
qt("発言者＋年", { speaker: "平田信広", from: "令和5年", to: "令和5年" }, (r) => { nonEmpty(r); assert.ok(r.every((x) => x.date.startsWith("2023") && x.name.includes("平田"))); });
qt("役職＋会期", { role: "市長", session: manifest.sessions.find((s) => s.title.includes("第29回定例会")).id }, (r) => { nonEmpty(r); assert.ok(r.every((x) => x.role.includes("市長"))); });
qt("議案＋討論", { bill: "議案第108号", debate: "for" }, (r) => assert.ok(r.every((x) => x.debate || x.aiDebate)));
qt("人物＋期間", { person: "m20", from: "2000", to: "2005" }, (r) => { nonEmpty(r); assert.ok(r.every((x) => x.personId === "m20" && x.date < "2006")); });
qt("再議の記名投票の日", { date: "2021-03-29", role: "議長" }, (r) => { nonEmpty(r); assert.ok(r.every((x) => x.role === "議長")); });
// 0件・不正な入力
qt("存在しない氏名", { speaker: "存在しない議員名" }, (r) => assert.equal(r.length, 0));
qt("不正な議案番号", { bill: "議案ABC" }, (r) => assert.equal(r.length, 0));
qt("未来の年", { from: "2030", to: "2031" }, (r) => assert.equal(r.length, 0));
qt("逆の期間", { from: "2025", to: "2020" }, (r) => assert.equal(r.length, 0));
qt("スクリプト文字列", { q: "<script>alert(1)</script>" }, (r) => assert.equal(r.length, 0));
t("不正な年の注記", () => assert.equal(yearsForQuery(manifest, { ...EMPTY_MINUTES_QUERY, from: "abc" }).notes.length, 1));

// ---- 4. 複数AI独立照合の討論 ----
const verifiedPos = new Set(debates.map((d) => posKey(d.sourceUrl)));
t("AI照合の討論：人による確認と表示しない", () => assert.ok(ai.every((d) => d.verificationStage === "multi-ai-collated" && d.humanVerifiedAt === null && d.verificationMethod)));
t("AI照合の討論：確認済み43件と重複しない", () => assert.ok(ai.every((d) => !verifiedPos.has(posKey(d.sourceUrl)))));
t("AI照合の討論：立場の根拠は80字以内", () => assert.ok(ai.every((d) => d.declarationQuote && d.declarationQuote.length <= 80)));
t("AI照合の討論：立場が確定したものだけ", () => assert.ok(ai.every((d) => ["for", "against", "mixed"].includes(d.stance))));
t("AI照合の討論：IDが重複しない", () => assert.equal(new Set(ai.map((d) => d.id)).size, ai.length));
const people = new Set([...read("src/data/members.json"), ...read("src/data/formerMembers.json")].map((p) => p.id));
t("AI照合の討論：人物IDが存在する", () => assert.ok(ai.every((d) => d.personId === null || people.has(d.personId))));

console.log(`[test-minutes-search] ${pass}件成功（うち代表的な検索 ${queries}問）`);
if (fails.length) { console.error(fails.slice(0, 30).join("\n")); console.error(`${fails.length}件失敗`); process.exit(1); }
