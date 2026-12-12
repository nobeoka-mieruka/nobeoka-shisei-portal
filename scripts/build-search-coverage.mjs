// 総合検索の対応状況を、実データから自動集計して src/data/searchCoverage.json に書く。
// 各データソースについて、公開データの件数・サイト内検索の索引に入っている件数・専用の検索・対応の段階を数える。
// 分母が分からない資料（取得可能な資料の総数が不明なもの）は網羅率を出さない。
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const read = (p) => JSON.parse(readFileSync(join(ROOT, p), "utf8"));
const has = (p) => existsSync(join(ROOT, p));
const arr = (x, key) => (Array.isArray(x) ? x : (key ? x[key] : null) ?? Object.values(x).find(Array.isArray) ?? []);
const idx = read("src/data/searchIndex.json");
const inIndex = (type) => idx.filter((e) => e.type === type).length;
const minutes = has("public/data/minutes-index/manifest.json") ? read("public/data/minutes-index/manifest.json") : null;

const S = [];
const add = (o) => S.push(o);
add({ id: "minutes", label: "市議会会議録（本会議の発言）", records: minutes?.totalSpeeches ?? 0, indexed: minutes?.totalSpeeches ?? 0, search: "/council-minutes/search", level: "書誌情報で検索可（本文は非公開）" });
add({ id: "questions", label: "一般質問（通告書）", records: arr(read("src/data/generalQuestions.json")).length, indexed: inIndex("question"), search: "/search", level: "検索可" });
add({ id: "answers", label: "一般質問と行政答弁（要約）", records: inIndex("speech"), indexed: inIndex("speech"), search: "/search", level: "検索可（要約は試験的）" });
add({ id: "bills", label: "議案・議決結果", records: read("src/data/billVotes.json").length, indexed: inIndex("bill"), search: "/bills/votes", level: "検索可" });
add({ id: "debates", label: "討論（確認済み・複数AI照合）", records: read("src/data/councilDebateSpeeches.json").speeches.length + (has("src/data/councilDebatesAiVerified.json") ? read("src/data/councilDebatesAiVerified.json").debates.length : 0), indexed: null, search: "/council-minutes/search", level: "会議録検索・質問の読み取りで検索可" });
add({ id: "rollcalls", label: "記名投票（議員ごとの賛否）", records: has("src/data/billVoteEvents.json") ? read("src/data/billVoteEvents.json").events.filter((e) => e.individualVotes).length : 0, indexed: null, search: "/search", level: "質問の読み取りで検索可" });
add({ id: "members", label: "現職議員", records: read("src/data/members.json").length, indexed: inIndex("member"), search: "/search", level: "検索可" });
add({ id: "former", label: "元議員", records: read("src/data/formerMembers.json").length, indexed: inIndex("former-member"), search: "/search", level: "検索可" });
add({ id: "mayors", label: "現職・歴代市長", records: read("src/data/archiveMayors.json").length, indexed: inIndex("mayor"), search: "/search", level: "検索可" });
add({ id: "promises", label: "市長公約", records: arr(read("src/data/mayorPromises.json"), "promises").length, indexed: inIndex("promise"), search: "/search", level: "検索可" });
add({ id: "pf-report-files", label: "政治資金収支報告書（報告書）", records: arr(read("src/data/politicalFundReports.json"), "reports").length, indexed: null, search: "/political-funds", level: "団体ページから参照可" });
add({ id: "pf-reports", label: "政治資金収支報告書（政治団体）", records: arr(read("src/data/politicalFundOrganizations.json")).length, indexed: inIndex("political-fund"), search: "/political-funds/search", level: "検索可" });
add({ id: "pf-transactions", label: "政治資金の明細", records: arr(read("src/data/politicalFundTransactions.json"), "transactions").length, indexed: null, search: "/political-funds/search", level: "明細検索で検索可" });
add({ id: "contracts", label: "公共工事・入札（建設工事等・清掃等業務の入札結果）", records: arr(read("src/data/bidResults.json"), "records").length, indexed: inIndex("bid"), search: "/bids", level: "サイト内検索・入札結果の一覧で検索可（物品は未収録）" });
add({ id: "audits", label: "監査結果（定期監査・財政援助団体等監査・健全化判断比率審査）", records: arr(read("src/data/auditReports.json"), "documents").filter((d) => d.structured).length, indexed: inIndex("audit"), search: "/audits", level: "サイト内検索・監査結果の一覧で検索可（決算審査意見書は書誌情報のみ）" });
add({ id: "designated", label: "指定管理者（指定の議案・施設ごと）", records: read("src/data/designatedManagers.json").totals.bills, indexed: inIndex("designated"), search: "/designated-managers", level: "サイト内検索・施設ごとの一覧で検索可（団体名は会議録で確認できたものだけ）" });
add({ id: "subsidies", label: "負担金・補助金・交付金（令和8年度当初予算の明細）", records: arr(read("src/data/subsidies.json"), "items").length, indexed: inIndex("subsidy"), search: "/subsidies", level: "サイト内検索・明細の一覧で検索可（予算額。交付実績・交付先一覧は市の公表なし）" });
add({ id: "evaluations", label: "行政評価（行財政改革の進捗評価・総合戦略KPIの効果検証）", records: arr(read("src/data/administrativePlans.json"), "evaluations").length, indexed: inIndex("plan"), search: "/plans", level: "公表された評価の件数を掲載（事務事業評価の個票は市の公表なし）" });
add({ id: "plans", label: "行政計画（書誌情報）", records: arr(read("src/data/administrativePlans.json"), "plans").length, indexed: inIndex("plan"), search: "/plans", level: "計画名・計画期間・担当課で検索可（本文は公式PDF）" });
add({ id: "companies", label: "企業", records: arr(read("src/data/companies.json"), "companies").length, indexed: null, search: "/companies", level: "一覧・明細検索で検索可" });
add({ id: "finance", label: "財政・予算・決算", records: inIndex("finance"), indexed: inIndex("finance"), search: "/search", level: "ページ単位で検索可（数値の横断集計は未対応）" });
add({ id: "committees", label: "委員会", records: read("src/data/committees.json").length, indexed: inIndex("committee"), search: "/search", level: "検索可" });
add({ id: "sessions", label: "会期（定例会・臨時会）", records: read("src/data/minutesLedger.json").sessions.length, indexed: inIndex("session"), search: "/council-minutes", level: "会期ページのある会期だけ検索可" });
add({ id: "council-docs", label: "議会の公式資料（PDF本文）", records: arr(read("src/data/documentPageTexts.json")).length, indexed: null, search: "/documents/search", level: "公開資料検索（試験版）で本文検索可" });
add({ id: "koho", label: "広報のべおか", records: arr(read("src/data/kohoNobeokaIssues.json")).length, indexed: null, search: "/koho-search", level: "広報検索で検索可" });
add({ id: "elections", label: "選挙結果", records: read("src/data/electionResults.json").length, indexed: inIndex("election"), search: "/search", level: "検索可" });
add({ id: "petitions", label: "請願・陳情（議案データ内で収録）", records: read("src/data/billVotes.json").filter((b) => /^(請願|陳情)/.test(b.billNumber)).length, indexed: null, search: "/bills/votes", level: "検索可" });

const searchable = S.filter((s) => s.search && s.records > 0).length;
const out = {
  generatedAt: new Date().toISOString().slice(0, 10),
  note: "公開データから自動集計した件数。取得可能な資料の総数が分からないものは網羅率を出していない。",
  totals: { sources: S.length, searchableSources: searchable, searchIndexEntries: idx.length },
  sources: S,
};
writeFileSync(join(ROOT, "src/data/searchCoverage.json"), JSON.stringify(out, null, 1) + "\n");
console.log(`[search-coverage] ${searchable}/${S.length} ソースが検索可能`);
