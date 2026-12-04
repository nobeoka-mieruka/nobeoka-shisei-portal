// Phase114で新設、Phase118で状態遷移まで完成させたWAITING_EXTERNAL自動再確認スクリプト。
//
// 目的：TASK-004（令和8年5月臨時会・6月定例会の会議録待ち）について、会議録検索システム
// （kensakusystem.jp）に該当会期がまだ現れていないかを、既存の低レベルクライアント
// （scripts/lib/minutes-source.mjs）を使って確認する。サイト閲覧時（ユーザーアクセス時）に
// 毎回外部サイトへアクセスする設計は禁止のため、この確認はビルド時・自動更新ワークフロー
// （.github/workflows/update-council-documents.yml）側でのみ実行する。
//
// 【状態遷移】WAITING_EXTERNAL（資料自体が未公開）→ 新しい会期を検出したら
// MANUAL_REVIEW（資料は公開されたが、議案別voteMethod・committeeの抽出には氏名照合を伴う
// 手動確認が必要）※status=confirmed相当（COMPLETED）へは、実際にPhase101/107と同様の
// 抽出・確認作業が完了した回でのみ人手（AI含む）が進める。このスクリプトが自動でそこまで
// 進めることはない（誤登録防止のため）。
//
// 実行方法：node --experimental-strip-types scripts/check-pending-council-minutes.mjs
// 失敗時（ネットワークエラー等）も自動更新ワークフロー全体を止めないよう、常にexit 0とする。

import { readFileSync, writeFileSync } from "fs";
import { listSessionsForYear } from "./lib/minutes-source.mjs";

const CODE = "48o046ot0cia1xvtw7";
const BLOCKED_TASKS_PATH = "./src/data/blockedTaskClassification.json";

async function main() {
  const data = JSON.parse(readFileSync(BLOCKED_TASKS_PATH, "utf8"));
  const task004 = data.find((t) => t.taskId === "TASK-004");
  if (!task004) {
    console.log("[check-pending-council-minutes] TASK-004が見つかりません。何もしません。");
    return;
  }
  if (task004.status !== "WAITING_EXTERNAL") {
    console.log(
      `[check-pending-council-minutes] TASK-004は既にstatus="${task004.status}"のため、公開待ちの自動確認は対象外です。何もしません。`,
    );
    return;
  }

  const today = new Date().toISOString().slice(0, 10);
  let sessions;
  try {
    sessions = await listSessionsForYear({ code: CODE, year: 2026 });
  } catch (e) {
    console.log(`[check-pending-council-minutes] 確認に失敗しました（ネットワークエラー等の可能性）: ${e.message}`);
    console.log("[check-pending-council-minutes] blockedTaskClassification.jsonは変更しません（次回の自動実行で再試行します）。");
    return;
  }

  // まだ会議録が公開されていない会期が新たに現れたかを、会期ラベルで判定する
  // （既存のparseSessionLabel()が返すlabelには「令和8年 第◯回定例会」等の表記が含まれる）。
  //
  // 【2026-09-05更新】第25回臨時会（令和8年5月）・第26回定例会（令和8年6月）は会議録が公開され、
  // 該当24件のvoteMethod・committeeを会議録本文（R080508A／R080612A／R080626A／R080703A）から
  // 確認・登録済みのため、「既知（対応済み）」の集合へ移した。これを更新しないと、対応済みの
  // 会期を毎日「新しい会期」として誤検出し、statusを不要にMANUAL_REVIEWへ倒してしまう。
  // 次に待っているのは令和8年9月定例会（第27回相当、議案第48号のvoteMethod・committee）。
  // 【2026-12-04更新（TASK-228）】第27回定例会（令和8年9月）も会議録で議案38件・一般質問13件の
  // 登録を終えたため、既知（対応済み）の集合へ移した。
  const knownSessions = new Set([
    "令和 8年 第24回定例会",
    "令和 8年 第25回臨時会",
    "令和 8年 第26回定例会",
    "令和 8年 第27回定例会",
  ]);
  const newSessions = sessions.filter((s) => !knownSessions.has(s.label?.trim()));

  task004.lastCheckedAt = today;
  task004.attemptCount = (task004.attemptCount ?? 0) + 1;

  if (newSessions.length > 0) {
    const labels = newSessions.map((s) => s.label).join("、");
    console.log(`[check-pending-council-minutes] 新しい会期を検出しました: ${labels}`);
    // 状態遷移：WAITING_EXTERNAL（資料自体が未公開）→ MANUAL_REVIEW（資料は公開されたが、
    // 議案別voteMethod・committeeの抽出に氏名照合を伴う手動確認が必要）。
    // confirmed（COMPLETED）へは、実際の抽出作業が完了するまで進めない。
    task004.status = "MANUAL_REVIEW";
    task004.blockedReasonCode = "MANUAL_REVIEW_REQUIRED";
    // Phase250：遷移時に書き込む文言は「今まさに待っている対象」を指すようにする。
    // 旧文言は令和8年5月臨時会・6月定例会を待っていた頃のままで、当時の対象24件は
    // 2026-09-05に登録済み。いま待っているのは令和8年9月定例会（第27回）であり、
    // 会議録が公開されたら議案第48号のvoteMethod・committee（1件）に加えて、
    // 一般質問13件（gq2026-09-*、質問通告書ベースの「予定」として登録済み）の
    // 実際の質問内容・答弁を会議録本文で確認する作業が発生する。
    task004.reasonSummary = `令和8年9月定例会（第27回相当）の会議録が公開されたことを自動確認スクリプトが検出（${today}：${labels}）。議案第48号（2026-09-gian-48）のvoteMethod・committeeの確定と、同会期の一般質問13件（質問通告書ベースで登録済みの「予定」）の会議録本文による確認が必要。いずれも氏名・発言の照合を伴うため手動確認とする。`;
    task004.notes = `${task004.notes}\n【自動確認 ${today}：状態遷移】check-pending-council-minutes.mjsが新しい会期を検出し（${labels}）、status を WAITING_EXTERNAL から MANUAL_REVIEW へ自動遷移しました。対応する作業は次の2つで、いずれもこのスクリプトでは行いません。(1) 議案第48号のvoteMethod・committeeを会議録本文から確定する（Phase101/107と同じ手動確認プロセス）。(2) 令和8年9月定例会の一般質問13件について、既に「予定」として登録済みのレコード（gq2026-09-*）へ会議録の確認結果を紐付ける。**新しい質問レコードを13件作らないこと**（予定版と実績版の二重登録を禁止する）。`;
    // 「資料が公開されたか」の自動確認としての役目は終えたため、自動再確認は止める
    // （以後は人手（AI含む）による抽出作業の完了を待つ段階のため）。
    task004.autoRecheck = false;
    task004.autoRecheckMechanism = null;
  } else {
    console.log("[check-pending-council-minutes] 新しい会期は検出されませんでした（引き続きWAITING_EXTERNAL）。");
  }

  writeFileSync(BLOCKED_TASKS_PATH, JSON.stringify(data, null, 2) + "\n");
  console.log(`[check-pending-council-minutes] lastCheckedAt=${today}, attemptCount=${task004.attemptCount}, status=${task004.status}`);
}

main().catch((e) => {
  console.log(`[check-pending-council-minutes] 予期しないエラー（ワークフロー全体は継続します）: ${e.message}`);
});
