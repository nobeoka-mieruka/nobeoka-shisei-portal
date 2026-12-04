#!/usr/bin/env node
/**
 * Phase305：第28回定例会（令和8年12月定例会）の自動監視の回帰テスト（ネットワークにはアクセスしない）。
 *
 * 12月定例会の重点日（12/8〜10 一般質問、12/11 予算審査特別委員会、12/14〜15 常任委員会、
 * 12/16 特別委員会、12/18 最終日）と閉会後の資料（議案等審議結果・会議録・市議会だより・
 * 12月補正予算の議決結果・第27回の会議録）が、既存または追加した監視で検知できる状態を保つ。
 *
 *   A. archiveCrawlerTargets.json：Phase305 で追加した2件（市議会だより・議会新着RSS）が
 *      重複なく登録され、巡回可能（許可ドメイン・既存実装なし＝実取得）である。
 *   B. 既存の監視（重複させない対象）が残っている：議案等審議結果（1456.html）は日次の既存実装、
 *      会議日程（6758.html）の日程案・開催予定表は sync-council-data の台帳に登録済み。
 *   C. 一般質問（12/8〜10）の予定16件があり、会議録公開監視が会期 2026-12 を待ち対象にする。
 *   D. 第27回の会議録公開を検知できる（既知会期に第27回が入っていない）。日次ワークフローに
 *      審議結果の再取得と会議録の公開確認の手順が残っている。
 *   E. 未実施の会議・未議決の予算を確定情報として登録していない（12月定例会の会期の開催日が
 *      未登録、第28回の議案は先議の議案第73号のみ）。
 */
import { readFileSync } from "node:fs";
import { isAllowedUrl } from "./lib/city-site-fetch.mjs";
import { collectPendingSessions } from "./check-question-transcript-publication.mjs";
import { determineFetchStatus } from "./run-archive-crawler.mjs";

const readJson = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url), "utf8"));
const readText = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

let passed = 0;
const failures = [];
function check(name, condition, detail) {
  if (condition) {
    passed++;
    console.log(`  ok - ${name}`);
  } else {
    failures.push(`${name}${detail ? `（${detail}）` : ""}`);
    console.log(`  NG - ${name}${detail ? `（${detail}）` : ""}`);
  }
}

const BASE = "https://www.city.nobeoka.miyazaki.jp";
const targets = readJson("src/data/archiveCrawlerTargets.json");
const watched = readJson("src/data/councilWatchedDocuments.json");

// ---------------------------------------------------------------- A
console.log("A. Phase305 で追加した巡回対象");
const ids = targets.map((t) => t.id);
check("巡回対象のIDに重複がない", new Set(ids).size === ids.length);
const added = [
  { id: "council-newsletter", url: `${BASE}/site/gikai/1457.html` },
  { id: "council-news-rss", url: `${BASE}/rss/10/site-26.xml` },
];
for (const { id, url } of added) {
  const t = targets.find((x) => x.id === id);
  check(`${id} が登録されている`, Boolean(t));
  if (!t) continue;
  check(`${id} のURLが想定どおり`, t.url === url, t.url);
  check(`${id} のURLは他の対象と重複しない`, targets.filter((x) => x.url === url).length === 1);
  check(`${id} は許可ドメインで実取得の対象（既存実装なし）`, isAllowedUrl(t.url) && t.existingImplementation === null);
  check(`${id} の category は publication`, t.category === "publication");
  check(`${id} の categoryLabel・notes が空でない`, Boolean(t.categoryLabel?.trim()) && Boolean(t.notes?.trim()));
}
check("市議会だよりのページは councilWatchedDocuments（sync-council-data）では監視していない（二重監視なし）", !watched.some((r) => r.sourceUrl === `${BASE}/site/gikai/1457.html`));
check("内容が変われば changed、同じなら unchanged と判定する", determineFetchStatus("a", "b") === "changed" && determineFetchStatus("a", "a") === "unchanged");

// ---------------------------------------------------------------- B
console.log("B. 既存の監視（重複させない対象）");
const results = targets.filter((t) => t.url === `${BASE}/site/gikai/1456.html`);
check("議案等審議結果（1456.html）は既存実装の対象だけが指している", results.length >= 1 && results.every((t) => t.existingImplementation === "scripts/fetch-nobeoka-council-documents.mjs"));
// 会議日程・開催予定表は、市が新しい版を別URLで掲載し旧版を取り下げることがある（2026-12-04 に実際に発生：
// 29821.pdf→30072.pdf、29939.pdf→30080.pdf。旧URLは404）。検査するのは次の2点：
//  (1) 登録済みの版はハッシュつきで台帳に残る（404になっても削除しない。状態は published か url-change-suspected）
//  (2) 旧版が掲載から外れた場合は、同じ表題の新しい版がハッシュつき・published で台帳にある（差し替えを検知できている）
const scheduleAll = watched.filter((r) => r.category === "session-schedule");
const HASH = /^[0-9a-f]{64}$/;
const baseTitle = (t) => String(t ?? "").replace(/\s*\[PDFファイル／[^\]]*\]\s*$/, "").trim();
const scheduleRecord = (n) => scheduleAll.find((r) => r.sourceUrl === `${BASE}/uploaded/attachment/${n}.pdf`);
for (const [n, label] of [[29821, "第28回の会議日程（案）29821.pdf"], [29939, "開催予定表（11月27日現在）29939.pdf"]]) {
  const rec = scheduleRecord(n);
  check(`${label} がハッシュつきで台帳に残っている（掲載終了・404でも削除しない）`, Boolean(rec) && HASH.test(rec.fileHash ?? ""));
  check(
    `${label} の状態は掲載中・差し替え疑い・削除疑い・取得不能確定のいずれか（自動で削除・空欄化しない）`,
    Boolean(rec) && ["published", "url-change-suspected", "removed-confirmed-suspected", "removed-confirmed"].includes(rec.status),
    rec?.status,
  );
  if (rec && rec.status !== "published") {
    const successor = scheduleAll.find(
      (r) => r !== rec && r.status === "published" && HASH.test(r.fileHash ?? "") && baseTitle(r.title) === baseTitle(rec.title) && (r.firstDetectedAt ?? "") >= (rec.firstDetectedAt ?? ""),
    );
    check(`${label} が掲載から外れたので、同じ表題の新しい版がハッシュつきで台帳にある（差し替えを検知できている）`, Boolean(successor), successor?.sourceUrl);
    check(
      `${label} と新しい版が supersededBy／supersedes で双方向に関連付けられている`,
      Boolean(successor) && rec.supersededBy === successor.id && successor.supersedes === rec.id,
      `${rec.supersededBy} / ${successor?.supersedes}`,
    );
  }
}
const scheduleUrls = watched.filter((r) => r.category === "session-schedule").map((r) => r.sourceUrl);
check("会議日程の資料はURLの重複登録がない", new Set(scheduleUrls).size === scheduleUrls.length);
const watchedIds = watched.map((r) => r.id);
check("監視台帳のIDに重複がない", new Set(watchedIds).size === watchedIds.length);
const decNotices = watched.filter((r) => r.category === "question-notice" && /第28回/.test(r.title) && /12月(8|9|10)日/.test(r.title));
check("12/8〜10 の質問通告書16件が台帳にある", decNotices.length === 16, String(decNotices.length));

// ---------------------------------------------------------------- C
console.log("C. 一般質問（12/8〜10）の会議録公開監視");
const questions = readJson("src/data/generalQuestions.json");
const decQuestions = questions.filter((q) => /^2026-12-(08|09|10)$/.test(q.questionDate ?? ""));
check("12/8〜10 の一般質問の予定が16件ある", decQuestions.length === 16, String(decQuestions.length));
// 会議録の公開を人が確認した会期（transcriptAvailable=true）は待ち対象から外れるのが正しいため、
// 未確認の会期だけを検査する（公開後にこのテストが誤って失敗しないようにする）。
const collectionStatus = readJson("src/data/questionCollectionStatus.json");
const transcriptConfirmed = (id) => (collectionStatus.sessions ?? []).some((s) => s.sessionId === id && s.transcriptAvailable === true);
const pending = collectPendingSessions(questions, collectionStatus);
for (const id of ["2026-09", "2026-12"]) {
  if (transcriptConfirmed(id)) {
    check(`会期 ${id} は会議録の公開を確認済み（待ち対象から外れている）`, !pending.some((s) => s.sessionId === id));
    continue;
  }
  check(`会議録公開監視が会期 ${id} を待ち対象にしている`, pending.some((s) => s.sessionId === id));
}
if (!transcriptConfirmed("2026-12")) {
  check("会議録の公開確認前に、12/8〜10 の一般質問へ会議録URLを登録していない（未公開の答弁を確定扱いしない）", decQuestions.every((q) => !q.transcriptUrl));
}

// ---------------------------------------------------------------- D
console.log("D. 第27回の会議録・日次ワークフロー");
const pendingMinutes = readText("scripts/check-pending-council-minutes.mjs");
const known = pendingMinutes.match(/const knownSessions = new Set\(\[([^\]]*)\]\)/);
check("既知会期の一覧を読み取れる", Boolean(known));
if (!transcriptConfirmed("2026-09")) {
  check("第27回の会議録の公開確認前は、既知会期に第27回が入っていない（公開されたら通知される）", Boolean(known) && !/第27回/.test(known[1]));
}
if (!transcriptConfirmed("2026-12")) {
  check("第28回の会議録の公開確認前は、既知会期に第28回が入っていない", Boolean(known) && !/第28回/.test(known[1]));
}
const daily = readText(".github/workflows/update-council-documents.yml");
check("日次ワークフローが議案等審議結果を再取得する", daily.includes("npm run fetch:council-documents"));
check("日次ワークフローが会議録の公開を確認する", daily.includes("scripts/check-pending-council-minutes.mjs") && daily.includes("scripts/check-question-transcript-publication.mjs"));
const watch = readJson("src/data/blockedTaskWatch.json");
const t004 = watch.find((w) => w.taskId === "TASK-004");
// 第27回の会議録は2026-12-03に公開を検知済み（議案は2026-12-04に登録済み）。監視エントリ自体は
// 新しいハッシュ監視を作らず、既存の仕組み（existing-pipeline）の扱いのまま残っていることを確かめる。
check("TASK-004 の監視エントリは既存の仕組みでの検知のまま（ハッシュ監視を新設していない）", t004?.status === "blocked" && t004?.detectionMode === "existing-pipeline");

// ---------------------------------------------------------------- E
console.log("E. 未実施・未議決の情報を確定扱いしていない");
const sessions = readJson("src/data/councilSessions.json");
const sessionList = Array.isArray(sessions) ? sessions : (sessions.sessions ?? []);
const dec = sessionList.find((s) => s.id === "2026-12");
check("会期 2026-12 が登録されている", Boolean(dec));
const SCHEDULE_DRAFT_URL = `${BASE}/uploaded/attachment/29821.pdf`;
{
  // 会期ページが示す日程案は、台帳にある最新の掲載中の会議日程（案）であること（古い版や404の版を指さない）。
  const latestDraft = scheduleAll
    .filter((r) => r.status === "published" && /会議日程/.test(r.title) && /第28回/.test(r.title))
    .sort((a, b) => String(b.firstDetectedAt).localeCompare(String(a.firstDetectedAt)))[0];
  check(
    "会期 2026-12 が示す会議日程（案）は、台帳で掲載中の最新版である",
    Boolean(dec) && Boolean(latestDraft) && dec.meetingDaysScheduleSourceUrl === latestDraft.sourceUrl,
    `${dec?.meetingDaysScheduleSourceUrl} / ${latestDraft?.sourceUrl}`,
  );
  check("会期 2026-12 の日程案に「○月○日現在」の日付がある", Boolean(dec) && /^\d{4}-\d{2}-\d{2}$/.test(dec.meetingDaysScheduleAsOf ?? ""));
}
const decHasDays = Boolean(dec) && (Boolean(dec.endDate) || (Array.isArray(dec.meetingDays) && dec.meetingDays.length > 0));
check(
  "会期 2026-12 の開催日・会期末は、日程案（29821.pdf）だけを根拠に登録していない",
  Boolean(dec) && (!decHasDays || dec.meetingDaysStatus !== "minutesNotYetPublished"),
  decHasDays ? "開催日が登録されたのに状態が会議録公開待ちのまま" : undefined,
);
const bills = readJson("src/data/billVotes.json");
const billList = Array.isArray(bills) ? bills : (bills.bills ?? []);
const decBills = billList.filter((b) => String(b.id ?? "").startsWith("2026-12-"));
check("第28回の議案（先議の議案第73号）が登録されている", decBills.some((b) => b.id === "2026-12-gian-73"));
check(
  "第28回の議案の根拠に日程案（29821.pdf）を使っていない（採決結果は議案等審議結果で確認する）",
  decBills.every((b) => !JSON.stringify(b).includes(SCHEDULE_DRAFT_URL)),
);
check(
  "第28回の議案はすべて議決日が 11/27 以降で、結果が登録されている（未議決の議案を可決扱いしない）",
  decBills.every((b) => (b.votingDate ?? "") >= "2026-11-27" && Boolean(b.result) && Boolean(b.resultDocumentUrl)),
  decBills.map((b) => b.id).join(","),
);

console.log(`\n${passed} checks, ${failures.length} failures`);
if (failures.length > 0) {
  for (const f of failures) console.error(`FAIL: ${f}`);
  process.exit(1);
}
