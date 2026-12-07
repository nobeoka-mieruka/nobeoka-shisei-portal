#!/usr/bin/env node
/**
 * Phase295：自動更新・監視の不具合修正の回帰テスト（ネットワークにはアクセスしない）。
 *
 *   A. sync-council-data.mjs：質問通告一覧の氏名セルの &nbsp; を空白として扱い、名簿と照合できる
 *      （2026-12-02、1402.html の「猪之鼻&nbsp;&nbsp;哲」が memberId=null になった件）。
 *   B. check-blocked-resume.mjs：review_required のまま監視対象がさらに変わったら再通知する。
 *      同じ内容なら再通知しない。status を "ready" にはしない。lastAcknowledgedHash は書き換えない。
 *   C. run-archive-crawler.mjs：古い既存実装レポートを今回の結果として統合しない（skipped）。
 *      キャッシュした前回の巡回結果がコミット済み state より新しければ、それを比較の基準にする。
 *   D. archiveCrawlerTargets.json：Phase295 で追加した監視対象が重複なく登録されている。
 */
import { readFileSync } from "node:fs";
import { htmlCellToText, normalizeNoticeMemberName } from "./sync-council-data.mjs";
import { matchSpeakerToMember } from "./lib/minutes-source.mjs";
import { evaluateBlockedWatch, notifiedHashesFromReport, OBSERVATION_LIMIT } from "./check-blocked-resume.mjs";
import {
  REPORT_STALE_HOURS,
  choosePreviousState,
  describeNoteworthyResults,
  mergeCrawlerState,
  resultFromCouncilDocumentReport,
  resultFromSyncCouncilReport,
  staleReportReason,
} from "./run-archive-crawler.mjs";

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

// ---------------------------------------------------------------- A
console.log("A. 質問通告一覧の氏名セル");
const members = [
  { id: "m02", name: "猪之鼻 哲" },
  { id: "m99", name: "延岡 太郎" },
];
check("&nbsp;&nbsp; を含む氏名が名簿と照合できる", matchSpeakerToMember(normalizeNoticeMemberName("猪之鼻&nbsp;&nbsp;哲"), members)?.memberId === "m02");
check("&#160; も空白として扱う", normalizeNoticeMemberName("猪之鼻&#160;哲") === "猪之鼻哲");
check("U+00A0（実体の改行なし空白）も除く", normalizeNoticeMemberName("猪之鼻 哲") === "猪之鼻哲");
check("全角空白・タグ混じりでも従来どおり照合できる", normalizeNoticeMemberName("<span>延岡　太郎</span>") === "延岡太郎");
check("会派名の &amp; を & に戻す", htmlCellToText("A&amp;B") === "A&B");
check("&amp;nbsp; は二重に変換しない", htmlCellToText("&amp;nbsp;") === "&nbsp;");
check("空セルは空文字", htmlCellToText("  <br> ") === "");
check("名簿に無い氏名は照合しない（推測で確定しない）", matchSpeakerToMember(normalizeNoticeMemberName("存在&nbsp;しない"), members) === undefined);

// ---------------------------------------------------------------- B
console.log("B. BLOCKED監視の再通知");
const ACK = "a".repeat(64);
const FIRST = "b".repeat(64);
const SECOND = "c".repeat(64);
const baseEntry = (over = {}) => ({
  taskId: "TASK-X",
  status: "blocked",
  detectionMode: "hash",
  crawlerTargetId: "t1",
  lastAcknowledgedHash: ACK,
  lastTransitionAt: null,
  lastCheckedAt: null,
  ...over,
});
const state = (hash, lastStatus = "changed") => ({ targets: [{ targetId: "t1", lastStatus, lastContentHash: hash }] });

{
  const list = [baseEntry()];
  const r = evaluateBlockedWatch({ watchList: list, crawlerState: state(FIRST), checkedAt: "2026-12-02T00:00:00.000Z" });
  check("blocked で承認済みと異なる → review_required へ遷移", r.anyTransition && list[0].status === "review_required" && r.results[0].action === "transitioned_to_review_required");
  check("遷移時に lastNotifiedHash を記録する", list[0].lastNotifiedHash === FIRST);
  check("lastAcknowledgedHash は書き換えない", list[0].lastAcknowledgedHash === ACK);

  const again = evaluateBlockedWatch({ watchList: list, crawlerState: state(FIRST), checkedAt: "2026-12-03T00:00:00.000Z" });
  check("同じ内容のままなら再通知しない（冪等）", !again.anyTransition && again.results[0].action === "already_flagged" && list[0].lastTransitionAt === "2026-12-02T00:00:00.000Z");

  const changed = evaluateBlockedWatch({ watchList: list, crawlerState: state(SECOND), checkedAt: "2026-12-04T00:00:00.000Z" });
  check("review_required の間にさらに変わったら再通知する", changed.anyTransition && changed.results[0].action === "renotified_review_required");
  check("再通知でも status は review_required のまま（ready にしない）", list[0].status === "review_required");
  check("再通知で lastTransitionAt・lastNotifiedHash を更新する", list[0].lastTransitionAt === "2026-12-04T00:00:00.000Z" && list[0].lastNotifiedHash === SECOND);
  check("再通知でも lastAcknowledgedHash は書き換えない", list[0].lastAcknowledgedHash === ACK);
}
{
  // 2026-12-04 の PR #11 と同じ流れ：承認済み ACK → 12/3 に FIRST（通知）→ 12/4 に ACK へ戻る。
  const list = [baseEntry()];
  evaluateBlockedWatch({ watchList: list, crawlerState: state(FIRST), checkedAt: "2026-12-03T00:00:00.000Z" });
  check("初めての変化は first_change として記録し通知する", list[0].hashObservations?.at(-1)?.kind === "first_change" && list[0].hashObservations.at(-1).notified === true);

  const back = evaluateBlockedWatch({ watchList: list, crawlerState: state(ACK), checkedAt: "2026-12-04T00:00:00.000Z" });
  check("確認済みの内容へ戻ったら通知しない（anyTransition=false）", !back.anyTransition && back.results[0].action === "returned_to_acknowledged");
  check("確認済みへの復帰は記録だけ残す（anyRecord=true、監査記録に残る）", back.anyRecord && list[0].hashObservations.at(-1).kind === "returned_to_acknowledged" && list[0].hashObservations.at(-1).notified === false);
  check("確認済みへの復帰でも status は人が確認するまで review_required のまま", list[0].status === "review_required");
  check("最後に人が確認したハッシュと、直近の取得ハッシュを区別して持つ", list[0].lastAcknowledgedHash === ACK && list[0].lastObservedHash === ACK && list[0].lastNotifiedHash === FIRST);
  check("確認済みへの復帰では lastTransitionAt（通知時刻）を更新しない", list[0].lastTransitionAt === "2026-12-03T00:00:00.000Z");

  const stay = evaluateBlockedWatch({ watchList: list, crawlerState: state(ACK), checkedAt: "2026-12-05T00:00:00.000Z" });
  check("確認済みの内容のままなら、次の回は何も記録しない（同じ記録を繰り返さない）", !stay.anyTransition && !stay.anyRecord && stay.results[0].action === "already_flagged");

  const flap = evaluateBlockedWatch({ watchList: list, crawlerState: state(FIRST), checkedAt: "2026-12-06T00:00:00.000Z" });
  check("以前に通知した内容へ戻った（表示の揺れ）ら再通知しない", !flap.anyTransition && flap.anyRecord && flap.results[0].action === "returned_to_seen");

  const fresh = evaluateBlockedWatch({ watchList: list, crawlerState: state(SECOND), checkedAt: "2026-12-07T00:00:00.000Z" });
  check("まだ見たことのない内容へ変わったら再通知する（未確認の新しい変化）", fresh.anyTransition && fresh.results[0].action === "renotified_review_required" && list[0].hashObservations.at(-1).kind === "unacknowledged_change");
  check("lastAcknowledgedHash は最後まで書き換えない", list[0].lastAcknowledgedHash === ACK);

  const many = [baseEntry()];
  for (let i = 0; i < 30; i++) {
    evaluateBlockedWatch({ watchList: many, crawlerState: state(String(i % 10).repeat(64)), checkedAt: `2026-12-${String(i + 1).padStart(2, "0")}T00:00:00.000Z` });
  }
  check("監査記録（hashObservations）は上限件数を超えない", many[0].hashObservations.length <= OBSERVATION_LIMIT);
}
{
  // lastNotifiedHash の無い既存エントリ（2026-10-23 に遷移した TASK-016B と同じ形）
  const legacy = [baseEntry({ taskId: "TASK-016B", status: "review_required", lastTransitionAt: "2026-10-23T21:53:28.667Z" })];
  const prevReport = { results: [{ taskId: "TASK-016B", action: "transitioned_to_review_required", newHash: FIRST }] };
  check("前回レポートから通知時のハッシュを拾う", notifiedHashesFromReport(prevReport).get("TASK-016B") === FIRST);
  check("notifiedHashes（引き継ぎ欄）も読む", notifiedHashesFromReport({ notifiedHashes: { "TASK-016B": SECOND } }).get("TASK-016B") === SECOND);
  const same = evaluateBlockedWatch({ watchList: legacy, crawlerState: state(FIRST), checkedAt: "2026-12-02T00:00:00.000Z", previousReport: prevReport });
  check("既存エントリ：前回レポートと同じなら再通知しない", !same.anyTransition);
  const diff = evaluateBlockedWatch({ watchList: legacy, crawlerState: state(SECOND), checkedAt: "2026-12-02T00:00:00.000Z", previousReport: prevReport });
  check("既存エントリ：前回レポートと違えば再通知する", diff.anyTransition && legacy[0].lastNotifiedHash === SECOND);
  const unknown = [baseEntry({ status: "review_required", lastTransitionAt: "2026-10-23T00:00:00.000Z" })];
  const u = evaluateBlockedWatch({ watchList: unknown, crawlerState: state(SECOND), checkedAt: "2026-12-02T00:00:00.000Z" });
  check("通知時のハッシュが分からない場合は再通知しない", !u.anyTransition && u.results[0].action === "already_flagged");
}
{
  const list = [baseEntry({ status: "review_required", lastNotifiedHash: FIRST, lastTransitionAt: "2026-10-23T00:00:00.000Z" })];
  const r = evaluateBlockedWatch({ watchList: list, crawlerState: state(null, "error"), checkedAt: "2026-12-02T00:00:00.000Z" });
  check("巡回がエラーの回は判定しない", !r.anyTransition && r.results[0].action === "skipped");
  const skip = evaluateBlockedWatch({ watchList: [baseEntry({ detectionMode: "existing-pipeline", crawlerTargetId: null })], crawlerState: state(FIRST), checkedAt: "x" });
  check("hash 以外の監視方式は対象外", skip.results[0].action === "skipped");
  const blockedSame = [baseEntry()];
  const s = evaluateBlockedWatch({ watchList: blockedSame, crawlerState: state(ACK, "unchanged"), checkedAt: "x" });
  check("blocked で承認済みと同じなら変化なし", !s.anyTransition && s.results[0].action === "no_change" && blockedSame[0].status === "blocked");
}

// ---------------------------------------------------------------- C
console.log("C. 自動巡回の古いレポートと比較の基準");
const now = "2026-12-02T03:00:00.000Z";
const gq = { id: "general-question", category: "generalQuestion", existingImplementation: "scripts/sync-council-data.mjs" };
const roster = { id: "member-roster", category: "memberRoster", existingImplementation: "scripts/sync-council-data.mjs" };
const bill = { id: "bill", category: "bill", existingImplementation: "scripts/fetch-nobeoka-council-documents.mjs" };
const staleSync = {
  runAt: "2026-10-20T08:58:41.242Z",
  ran: true,
  categories: [
    { category: "question-notice", status: "ok", detected: 13, new: 0, updated: 0, unchanged: 13 },
    { category: "member-roster-watch", status: "ok", changed: true },
  ],
};
const r1 = resultFromSyncCouncilReport(gq, now, staleSync);
check("43日前の sync-council-data レポートは統合しない（skipped）", r1.status === "skipped" && /古い/.test(r1.errorMessage ?? ""));
check("古いレポートの member-roster=changed を今回の結果にしない", resultFromSyncCouncilReport(roster, now, staleSync).status === "skipped");
const freshSync = { ...staleSync, runAt: "2026-11-30T00:32:00.000Z" };
check("新しいレポートは従来どおり統合する", resultFromSyncCouncilReport(gq, now, freshSync).status === "unchanged");
check("新しいレポートの member-roster=changed は changed", resultFromSyncCouncilReport(roster, now, freshSync).status === "changed");
check("120時間ゲートでスキップした回のレポートは skipped", resultFromSyncCouncilReport(gq, now, { runAt: "2026-12-01T00:00:00.000Z", ran: false, categories: [] }).status === "skipped");
check("レポートが無い場合は従来どおり error", resultFromSyncCouncilReport(gq, now, null).status === "error");
check("議案レポート：新しければ統合する", resultFromCouncilDocumentReport(bill, now, { checkedAt: "2026-12-01T09:38:22.760Z", new: 0, updated: 0 }).status === "unchanged");
check("議案レポート：古ければ skipped", resultFromCouncilDocumentReport(bill, now, { checkedAt: "2026-10-01T00:00:00.000Z", new: 1 }).status === "skipped");
check("実行日時の無いレポートは統合しない", staleReportReason(gq, undefined, now) !== null);
check("しきい値は5日ゲートより長い（7日）", REPORT_STALE_HOURS === 168);
check("ちょうど6日前は新しい扱い", staleReportReason(gq, "2026-11-26T03:00:00.000Z", now) === null);

const committed = {
  lastRunAt: "2026-08-10T04:28:42.446Z",
  lastSuccessfulRunAt: "2026-08-10T04:28:42.446Z",
  targets: [
    { targetId: "election-fund-report", lastStatus: "unchanged", lastContentHash: ACK, consecutiveNotFoundCount: 0 },
    { targetId: "population", lastStatus: "possiblyRemoved", lastContentHash: null, consecutiveNotFoundCount: 2 },
  ],
};
check("キャッシュが無ければコミット済み state を使う", choosePreviousState(committed, null) === committed);
const cached = {
  runAt: "2026-11-26T00:00:00.000Z",
  targets: [{ targetId: "election-fund-report", lastStatus: "changed", lastContentHash: FIRST, consecutiveNotFoundCount: 0 }],
};
const chosen = choosePreviousState(committed, cached);
check("キャッシュの方が新しければ対象ごとに上書きする", chosen.targets.find((t) => t.targetId === "election-fund-report").lastContentHash === FIRST);
check("キャッシュに無い対象はコミット済みの記録を残す", chosen.targets.find((t) => t.targetId === "population").consecutiveNotFoundCount === 2);
check("コミット済みの方が新しければそちらを使う", choosePreviousState({ ...committed, lastRunAt: "2026-12-01T00:00:00.000Z" }, cached).targets[0].lastContentHash === ACK);
check("壊れたキャッシュは無視する", choosePreviousState(committed, { runAt: "not-a-date", targets: [] }) === committed);

const log = {
  runAt: now,
  results: [
    { targetId: "election-fund-report", status: "changed", checkedAt: now, contentHash: SECOND },
    { targetId: "population", status: "unchanged", checkedAt: now, contentHash: FIRST },
  ],
};
const merged = mergeCrawlerState(chosen, log);
check("マージ後も lastContentHash は今回の値", merged.targets.find((t) => t.targetId === "election-fund-report").lastContentHash === SECOND);
const lines = describeNoteworthyResults(log.results, [{ id: "election-fund-report", categoryLabel: "政治資金", url: "https://www.pref.miyazaki.lg.jp/x.html" }, { id: "population", categoryLabel: "人口", url: null }]);
check("変化した対象だけを URL つきで列挙する", lines.length === 1 && lines[0].includes("https://www.pref.miyazaki.lg.jp/x.html") && lines[0].startsWith("変更"));

// ---------------------------------------------------------------- D
console.log("D. 監視対象の登録");
const targets = JSON.parse(readFileSync(new URL("../src/data/archiveCrawlerTargets.json", import.meta.url), "utf8"));
const ids = targets.map((t) => t.id);
check("巡回対象IDに重複がない", new Set(ids).size === ids.length);
const expected = {
  "mayor-entertainment-expenses": "https://www.city.nobeoka.miyazaki.jp/site/mayor/49506.html",
  "koho-nobeoka-backnumber": "https://www.city.nobeoka.miyazaki.jp/site/koho/1714.html",
  "finance-situation-index": "https://www.city.nobeoka.miyazaki.jp/soshiki/18/48505.html",
  "audit-settlement-opinion": "https://www.city.nobeoka.miyazaki.jp/soshiki/78/1210.html",
  "audit-committee-rss": "https://www.city.nobeoka.miyazaki.jp/rss/10/soshiki-12-78.xml",
};
for (const [id, url] of Object.entries(expected)) {
  const t = targets.find((x) => x.id === id);
  check(`${id} が ${url} で登録され、既存実装なし（自前で取得）`, t?.url === url && t.existingImplementation === null);
  check(`${id} のURLは他の対象と重複しない`, targets.filter((x) => x.url === url).length === 1);
}

// 2026-12-07：政治資金（宮崎県選管）の定期公表の目次・団体一覧の監視と、県サイトへの取得間隔の下限。
{
  const pf = targets.filter((t) => t.id.startsWith("political-fund-teiki-2025-"));
  check("令和7年分の定期公表の目次・資金管理団体・あ～わの一覧（10件）が監視対象にある", pf.length === 10, String(pf.length));
  check(
    "政治資金の監視対象は県選管の公表ページだけを指し、既存実装なし（自前でハッシュ監視）",
    pf.every(
      (t) =>
        t.category === "politicalFund" &&
        t.existingImplementation === null &&
        t.url.startsWith("https://www.pref.miyazaki.lg.jp/senkyo/kense/senkyo/seijishikin/public/teiki/2025/"),
    ),
  );
  check("政治資金の監視対象のURLは重複しない", new Set(pf.map((t) => t.url)).size === pf.length);
  const { hostPolicy } = await import("./lib/city-site-fetch.mjs");
  const pref = hostPolicy("https://www.pref.miyazaki.lg.jp/senkyo/kense/senkyo/seijishikin/public.html");
  check("宮崎県サイトは2秒以上の間隔で取得する", pref.minIntervalMs >= 2000);
  check("宮崎県サイトの429は60秒以上待つ", pref.min429BackoffMs >= 60000);
  const city = hostPolicy("https://www.city.nobeoka.miyazaki.jp/");
  check("延岡市サイトの既定の間隔は変えていない（500ms以上）", city.minIntervalMs >= 500);
}

console.log(`\n${passed} checks passed, ${failures.length} failures`);
if (failures.length > 0) {
  for (const f of failures) console.log(`  - ${f}`);
  process.exitCode = 1;
}
