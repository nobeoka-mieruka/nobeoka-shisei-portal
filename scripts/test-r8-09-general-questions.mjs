/**
 * TASK-228：令和8年9月定例会（第27回）の一般質問13件を会議録と照合して登録したデータの回帰テスト。
 *
 * 確かめること（いずれも実データ）：
 * 1. 質問レコード13件（gq2026-09-*）と議員ページの発言記録13件が1対1で対応し、新しい質問IDを作っていない
 * 2. 要約の出典は、質問日の会議録ファイルの発言位置（pos）を指し、会議録の発言順に並んでいる
 * 3. 質問（議員）と答弁（市長・部長等）が区別されている：質問のやり取りは本人のmemberId、答弁は答弁者名を持つ
 * 4. 答弁の状態は既定の語彙のみ。「実施済み」は答弁が既に行った取組を述べている場合に限り、
 *    意向（〜たい・検討）だけの答弁を実施済み・実施予定にしていない
 * 5. 通告したが質問されなかった項目は、議長の宣告の位置とともに注記され、発言記録に含めていない
 * 6. 会期（8/28〜10/5）と本会議6日分が、会議録の会期決定の宣告と会議日一覧に基づいて登録されている
 *
 * 使い方: node scripts/test-r8-09-general-questions.mjs
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";

const ROOT = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const readJson = (p) => JSON.parse(readFileSync(join(ROOT, p), "utf8"));

let passCount = 0;
function check(label, fn) {
  fn();
  passCount += 1;
  console.log(`  ok - ${label}`);
}

const questions = readJson("src/data/generalQuestions.json").filter((q) => q.id.startsWith("gq2026-09-"));
const speeches = readJson("src/data/councilSpeechSummaries.json")
  .members.flatMap((m) => m.speeches.map((s) => ({ ...s, recordMemberId: m.memberId })))
  .filter((s) => s.sessionId === "2026-09");
const session = readJson("src/data/councilSessions.json").find((s) => s.id === "2026-09");
const fileOf = (date) => `R08${date.slice(5, 7)}${date.slice(8, 10)}A`;
const posOf = (src) => Number(src.speakerSection.replace("pos=", ""));

console.log("\nTASK-228：令和8年9月定例会の一般質問（会議録照合）");

check("質問レコード13件と発言記録13件が1対1で対応する（新しい質問IDを作っていない）", () => {
  assert.equal(questions.length, 13);
  assert.equal(speeches.length, 13);
  for (const q of questions) {
    assert.match(q.id, /^gq2026-09-m\d{2}$/);
    const matched = speeches.filter((s) => s.memberId === q.memberId && s.date === q.questionDate);
    assert.equal(matched.length, 1, `${q.id}: 対応する発言記録が1件ではありません（${matched.length}件）`);
    assert.equal(matched[0].recordMemberId, q.memberId, `${q.id}: 発言記録が別の議員のレコードに入っています`);
    assert.equal(matched[0].id, `${q.memberId}-${q.questionDate}-ippan-shitsumon`);
  }
});

check("要約の出典は質問日の会議録の発言位置を指し、発言順に並び、重複がない", () => {
  for (const s of speeches) {
    const file = fileOf(s.date);
    const positions = s.summarySources.map(posOf);
    assert.ok(positions.length >= 2, `${s.id}: 出典が質問と答弁の両方を含んでいません`);
    assert.equal(new Set(positions).size, positions.length, `${s.id}: 同じ発言位置が重複しています`);
    assert.deepEqual([...positions].sort((a, b) => a - b), positions, `${s.id}: 出典が会議録の発言順に並んでいません`);
    for (const src of s.summarySources) {
      assert.equal(src.sourceType, "official-minutes-html");
      assert.equal(
        src.sourceUrl,
        `https://www.kensakusystem.jp/nobeoka/cgi-bin3/GetText3.exe?48o046ot0cia1xvtw7/${file}/${posOf(src)}/10/1//0/0`,
        `${s.id}: 出典URLが質問日の会議録（${file}）の発言位置を指していません`,
      );
    }
  }
});

check("質問は議員本人、答弁は答弁者名で区別され、各質問項目に質問と答弁がそろっている", () => {
  const allowedTypes = new Set(["question", "answer", "follow-up-question", "follow-up-answer"]);
  for (const s of speeches) {
    for (const item of s.questionItems) {
      assert.equal(item.questionAnswerLinkStatus, "confirmed", `${s.id} ${item.id}: 質問と答弁の対応が未確定です`);
      assert.deepEqual(item.exchanges.map((e) => e.order), item.exchanges.map((_, i) => i + 1), `${s.id} ${item.id}: やり取りの順番が連番ではありません`);
      assert.equal(item.exchanges[0].type, "question", `${s.id} ${item.id}: 最初のやり取りが質問ではありません`);
      for (const e of item.exchanges) {
        assert.ok(allowedTypes.has(e.type), `${s.id} ${item.id}: 不明なやり取りの種類 ${e.type}`);
        if (e.type.endsWith("question")) {
          assert.equal(e.speakerId, s.memberId, `${s.id} ${item.id}: 質問の発言者が本人ではありません`);
          assert.equal(e.speakerName, undefined);
        } else {
          assert.ok(e.speakerName, `${s.id} ${item.id}: 答弁者名がありません`);
          assert.ok(!/君|議員/.test(e.speakerName), `${s.id} ${item.id}: 答弁者名が役職名ではありません（${e.speakerName}）`);
          assert.ok(item.answerers?.includes(e.speakerName), `${s.id} ${item.id}: 答弁者一覧に${e.speakerName}がありません`);
        }
        assert.ok(e.summary?.trim(), `${s.id} ${item.id}: やり取りの要約が空です`);
      }
    }
  }
});

check("答弁の状態は既定の語彙のみで、意向だけの答弁を実施済み・実施予定にしていない", () => {
  const allowedStatus = new Set(["実施済み", "実施中", "実施予定", "検討中", "調査・研究", "関係機関と協議", "継続対応", "現時点では予定なし", "制度上対応困難", "回答のみで方針不明"]);
  const allowedApproach = new Set(["現状確認", "制度内容の確認", "予算・数値の確認", "実施時期の確認", "今後の方針の確認", "改善提案", "事業導入の提案", "対応の要望", "課題の指摘", "再質問による追加確認"]);
  for (const s of speeches) {
    for (const item of s.questionItems) {
      if (item.answerStatus !== undefined) assert.ok(allowedStatus.has(item.answerStatus), `${s.id} ${item.id}: 答弁の状態「${item.answerStatus}」は既定の語彙にありません`);
      if (item.questionApproach !== undefined) assert.ok(allowedApproach.has(item.questionApproach), `${s.id} ${item.id}: 質問の取り上げ方「${item.questionApproach}」は既定の語彙にありません`);
      if (item.answerStatus === "実施済み") {
        // 既に行った取組（〜した・〜している・〜を終えた 等）が答弁に書かれていること。
        assert.match(item.answerSummary, /(した|している|しており|行った|終えた|至った|算定している)/, `${s.id} ${item.id}: 実施済みとしたのに、答弁の要約に既に行った取組が書かれていません`);
      }
      if (item.answerStatus === "実施予定") {
        // 予定の時期または具体的な内容（年度・予算・事業名等）が示されていること。
        assert.match(item.answerSummary, /(令和\d+年度|年度中|今年度|補正予算|予定|実施する|事業)/, `${s.id} ${item.id}: 実施予定としたのに、予定の時期・内容が答弁の要約にありません`);
      }
    }
  }
});

check("通告したが質問されなかった項目は、議長の宣告の位置とともに注記し、発言記録に含めていない", () => {
  const expected = { m21: { item: "観光誘客（2）", pos: 71381 }, m26: { item: "豪雨災害", pos: 134427 } };
  for (const q of questions) {
    const s = speeches.find((x) => x.memberId === q.memberId);
    const omitted = expected[q.memberId];
    if (!omitted) {
      assert.equal(s.questionItems.length, q.questionItems.length, `${q.id}: 通告の項目数と発言記録の項目数が違いますが、未質問の注記がありません`);
      assert.match(q.summary, /について質問した。$/);
      continue;
    }
    assert.equal(s.questionItems.length, q.questionItems.length - 1);
    assert.ok(!s.questionItems.some((i) => i.title.startsWith(omitted.item)), `${q.id}: 質問されなかった「${omitted.item}」が発言記録に入っています`);
    assert.ok(q.summary.includes(`「${omitted.item}」は、持ち時間の終了により質問・答弁が行われていない`), `${q.id}: 概要に未質問の項目が明記されていません`);
    assert.ok(q.notes.includes(`R080908A、pos=${omitted.pos}`), `${q.id}: 未質問の根拠（議長の宣告の位置）が注記にありません`);
  }
});

check("会期（8/28〜10/5）と本会議6日分が、会議録の会期決定の宣告と会議日一覧に基づいて登録されている", () => {
  assert.equal(session.startDate, "2026-08-28");
  assert.equal(session.endDate, "2026-10-05");
  assert.equal(session.meetingDaysStatus, undefined, "会議日を登録したのに、未登録の理由が残っています");
  assert.match(session.periodSourceRef.quote, /十月五日までの三十九日間と決定/);
  assert.ok(session.periodSourceRef.url.includes("/R080828A/"), "会期の根拠が初日の会議録を指していません");
  assert.deepEqual(
    session.meetingDays.map((d) => [d.date, d.meetingNumber, d.fileName]),
    [
      ["2026-08-28", "第1号", "R080828A"],
      ["2026-09-08", "第2号", "R080908A"],
      ["2026-09-09", "第3号", "R080909A"],
      ["2026-09-10", "第4号", "R080910A"],
      ["2026-09-18", "第5号", "R080918A"],
      ["2026-10-05", "第6号", "R081005A"],
    ],
  );
  for (const q of questions) {
    assert.ok(session.meetingDays.some((d) => d.date === q.questionDate), `${q.id}: 質問日が本会議の開催日にありません`);
  }
});

console.log(`\n[test-r8-09-general-questions] ${passCount} check(s) passed.`);
