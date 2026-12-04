/**
 * Phase171：一般質問（質問通告書ベースの「予定」／会議録ベースの「確認済み」）の
 * データ分離と、公開後の安全な遷移（予定→実施確認→会議録本文確認済み）についての回帰テスト。
 *
 * 目的：
 * 1. 令和8年6月定例会（14件・Phase256で会議録本文と照合済み）と令和8年9月定例会（13件・2026-12-04に会議録本文と照合済み）が、
 *    データ構造上（generalQuestions.jsonのnewsletterConfirmedフィールド・sessionName・transcriptUrl）で
 *    明確に区別されたままであることを固定する。会議録を確認済みかどうかは
 *    questionCollectionStatus.jsonのtranscriptAvailableを単一情報源として判定し、会期名を直接書かない。
 * 2. 質問通告書公式ページ（総括質疑及び一般質問発言通告一覧表、1416.html→1402.html）が、
 *    既存の定期巡回台帳（src/data/archiveCrawlerTargets.json）に重複なく1件だけ登録されており、
 *    実際の取得ロジックは既存資産（scripts/sync-council-data.mjs）を再利用していることを確認する。
 * 3. scripts/auto-update/questions/update-questions.mjsのevaluateQuestionNoticeRecord()を
 *    実際に呼び出し、「会議録が公開された会期の質問通告書は、通告書だけの情報では
 *    絶対に確認済み（登壇済み）へ自動昇格しない（anomalyDetected=true→classifyItem()でRED固定）」
 *    ことを実データに近い形で検証する。
 * 4. GREEN自動反映エンジン（apply-green.mjs）が、AUTO_APPLY_GREEN=trueであっても
 *    本番データ（src/data/generalQuestions.json・councilSpeechSummaries.json）へは
 *    一切書き込まない設計であることを、ソースコード上の書き込み先を検査して確認する。
 * 5. 件数回帰（最新会期予定質問者数・未公開会期合計・登壇確認済み件数・質問項目数）を固定する。
 *
 * 使い方: node scripts/test-question-notice-lifecycle.mjs
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
import { deriveSessionInfo, evaluateQuestionNoticeRecord, isResolvedQuestionNoticeRecord } from "./auto-update/questions/update-questions.mjs";
import { classifyItem } from "./auto-update/core/classify.mjs";
import { readAutoApplyGreenFlag, listApplicableGreenItems, isEligibleForAutoApply } from "./auto-update/integration/apply-green.mjs";
import { isWithinCouncilSpeechPeriod } from "./lib/council-speech-period.mjs";

const ROOT = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const readSrc = (relPath) => readFileSync(join(ROOT, relPath), "utf8");
const readJson = (relPath) => JSON.parse(readSrc(relPath));

let passCount = 0;
function check(label, fn) {
  fn();
  passCount += 1;
  console.log(`  ok - ${label}`);
}

// src/lib/questionLikeSpeechTypes.tsはVite依存のimportを持たない単純なconst定義のため、
// scripts/validate-data.mjsと同じ方法（Node 24のTS直接import）で読み込む。
const { QUESTION_LIKE_SPEECH_TYPES } = await import("../src/lib/questionLikeSpeechTypes.ts");

console.log("\nPhase171-1：令和8年6月定例会（14件）と9月定例会（13件）のデータ分離");

const generalQuestions = readJson("src/data/generalQuestions.json");

check("generalQuestions.jsonの令和8年6月定例会は14件、全件newsletterConfirmed:true（市議会だよりで開催確認済み）", () => {
  const juneQuestions = generalQuestions.filter((q) => q.sessionName === "令和8年6月定例会");
  assert.equal(juneQuestions.length, 14, `令和8年6月定例会が14件ではありません（${juneQuestions.length}件）`);
  assert.ok(
    juneQuestions.every((q) => q.newsletterConfirmed === true),
    "令和8年6月定例会の一部がnewsletterConfirmed:trueではありません",
  );
});

check("generalQuestions.jsonの令和8年9月定例会は13件、全件newsletterConfirmed:true（のべおか市議会だより第109号で開催確認済み）", () => {
  const septQuestions = generalQuestions.filter((q) => q.sessionName === "令和8年9月定例会");
  assert.equal(septQuestions.length, 13, `令和8年9月定例会が13件ではありません（${septQuestions.length}件）`);
  assert.ok(
    septQuestions.every((q) => q.newsletterConfirmed === true),
    "令和8年9月定例会の一部がnewsletterConfirmed:trueではありません（第109号で13名・質問日を確認済み）",
  );
});

check("generalQuestions.jsonの令和8年12月定例会は16件、全件newsletterConfirmed:false（通告に基づく予定）", () => {
  const decQuestions = generalQuestions.filter((q) => q.sessionName === "令和8年12月定例会");
  assert.equal(decQuestions.length, 16, `令和8年12月定例会が16件ではありません（${decQuestions.length}件）`);
  assert.ok(
    decQuestions.every((q) => q.newsletterConfirmed === false && !q.transcriptUrl),
    "令和8年12月定例会の一部が予定（newsletterConfirmed:false・会議録URLなし）ではありません",
  );
});

check("会議録を確認していない会期の質問レコードは1件もtranscriptUrlを持たない（会議録未確認のまま「確認済み」情報を混入させていない）", () => {
  // 「会議録を確認済みの会期」は収録状況（questionCollectionStatus.json）を単一情報源として導出し、
  // 会期名をハードコードしない（照合が進んだ会期でこの検査が誤って失敗しないようにするため）。
  const confirmedSessionIds = new Set(
    readJson("src/data/questionCollectionStatus.json")
      .sessions.filter((s) => s.transcriptAvailable === true)
      .map((s) => s.sessionId),
  );
  const withTranscript = generalQuestions.filter((q) => {
    const info = deriveSessionInfoFromSessionName(q.sessionName);
    return q.transcriptUrl && (!info || !confirmedSessionIds.has(info.sessionId));
  });
  assert.equal(withTranscript.length, 0, `会議録URLを持つ予定質問が${withTranscript.length}件あります（${withTranscript.map((q) => q.id).join("、")}）`);
});

check("generalQuestions.jsonの予定質問合計（scheduledCount）は43件（6月14件＋9月13件＋12月16件）", () => {
  assert.equal(generalQuestions.length, 43, `予定質問の合計が43件ではありません（${generalQuestions.length}件）`);
});

console.log("\nPhase171-2：questionCollectionStatus.jsonとの整合（会議録公開状況の単一情報源）");

const questionCollectionStatus = readJson("src/data/questionCollectionStatus.json");

/**
 * 対象会期は件数ではなく会期IDの集合で固定する（件数だけだと、別の会期が入れ替わっても気づけない）。
 * 現議員任期（2023-04-23以降）に閉会した定例会をすべて並べたもの。
 */
const EXPECTED_COLLECTION_SESSION_IDS = [
  "2023-06", "2023-09", "2023-12", "2024-03", "2024-06", "2024-09", "2024-12",
  "2025-03", "2025-06", "2025-09", "2025-12", "2026-03", "2026-06", "2026-09",
];

check("questionCollectionStatus.jsonは閉会済みの定例会をすべて対象とし、令和8年6月定例会（2026-06）は会議録照合済み（transcriptAvailable:true）である", () => {
  const actual = questionCollectionStatus.sessions.map((s) => s.sessionId).sort();
  assert.deepEqual(
    actual,
    [...EXPECTED_COLLECTION_SESSION_IDS].sort(),
    `対象会期が想定と異なります（${actual.join("、")}）`,
  );
  const june = questionCollectionStatus.sessions.find((s) => s.sessionId === "2026-06");
  assert.ok(june, "questionCollectionStatus.jsonに2026-06が登録されていません");
  assert.equal(june.sessionTitle, "令和8年6月定例会");
  assert.equal(june.transcriptAvailable, true, "2026-06がtranscriptAvailable:trueになっていません（Phase256で会議録本文と照合済み）");
  assert.ok(june.registeredSpeakerCount > 0, "2026-06の登録質問者数が0件のままです");
});

check("会議録照合済みの会期の質問レコードには、全件に会議録リンク（transcriptUrl）が登録されている", () => {
  const confirmedSessionIds = new Set(
    questionCollectionStatus.sessions.filter((s) => s.transcriptAvailable === true).map((s) => s.sessionId),
  );
  const missing = generalQuestions.filter((q) => {
    const info = deriveSessionInfoFromSessionName(q.sessionName);
    return info && confirmedSessionIds.has(info.sessionId) && !q.transcriptUrl;
  });
  assert.equal(missing.length, 0, `会議録照合済み会期なのに会議録リンクがない質問が${missing.length}件あります（${missing.map((q) => q.id).join("、")}）`);
});

check("令和8年9月定例会（2026-09）は、質問・答弁の要約が会議録の該当箇所と結びついた場合にだけ確認済みになっている（予定と確認済みを混ぜていない）", () => {
  // 第27回定例会の会議録は2026-12-03に公開を検知し、2026-12-04に一般質問3日間の発言者一覧で
  // 13件の議員・質問日・質問順が一致することを確認した（PR #5）。同日、本文を精読して質問項目ごとの
  // 質問・答弁の要約を councilSpeechSummaries.json へ登録した（TASK-228）。確認済み（transcriptAvailable）
  // にしてよいのは、13件すべてについて「質問日の会議録ファイル」「議員の最初の発言位置（PR #5 で記録した
  // pos）」「要約の出典（同じ会議録ファイルの発言位置）」が揃っている場合だけ。
  const sept = questionCollectionStatus.sessions.find((s) => s.sessionId === "2026-09");
  assert.ok(sept, "questionCollectionStatus.jsonに2026-09が登録されていません");
  assert.equal(sept.sessionTitle, "令和8年9月定例会");
  const septQuestions = generalQuestions.filter((q) => q.id.startsWith("gq2026-09-"));
  assert.equal(septQuestions.length, 13, "2026-09の質問レコードが13件ではありません（予定版と実績版の二重登録をしていないか確認）");
  if (sept.transcriptAvailable === true) {
    const speechRecords = readJson("src/data/councilSpeechSummaries.json").members.flatMap((m) => m.speeches);
    let itemTotal = 0;
    for (const q of septQuestions) {
      const fileName = `R08${q.questionDate.slice(5, 7)}${q.questionDate.slice(8, 10)}A`;
      const pos = q.notes.match(/【2026-12-04】.*?最初の発言位置 pos=(\d+)）/)?.[1];
      assert.ok(pos, `${q.id}: 会議録の発言者一覧で確認した最初の発言位置の記録がありません`);
      assert.equal(
        q.transcriptUrl,
        `https://www.kensakusystem.jp/nobeoka/cgi-bin3/GetText3.exe?48o046ot0cia1xvtw7/${fileName}/${pos}/10/1//0/0`,
        `${q.id}: 会議録リンクが、質問日の会議録（${fileName}）の議員の最初の発言位置（pos=${pos}）を指していません`,
      );
      assert.doesNotMatch(q.summary, /予定/, `${q.id}: 会議録で確認済みなのに、概要が「予定」の表現のままです`);
      const speech = speechRecords.find((s) => s.memberId === q.memberId && s.sessionId === "2026-09" && s.date === q.questionDate);
      assert.ok(speech, `${q.id}: 議員ページの発言記録（councilSpeechSummaries.json）に、この質問の要約がありません`);
      assert.equal(speech.summaryStatus, "verified");
      assert.ok(speech.questionItems.length > 0, `${q.id}: 質問項目の要約が0件です`);
      assert.equal(speech.summarySources[0]?.sourceUrl, q.transcriptUrl, `${q.id}: 要約の最初の出典が、質問レコードの会議録リンクと一致しません`);
      for (const src of speech.summarySources) {
        assert.ok(src.sourceUrl.includes(`/${fileName}/`), `${q.id}: 要約の出典に別の日の会議録が混じっています（${src.sourceUrl}）`);
        assert.match(src.speakerSection ?? "", /^pos=\d+$/, `${q.id}: 要約の出典に発言位置がありません`);
      }
      for (const item of speech.questionItems) {
        assert.ok(item.questionSummary && item.answerSummary, `${speech.id} ${item.id}: 質問または答弁の要約が空です`);
        assert.ok(item.exchanges.some((e) => e.type === "question"), `${speech.id} ${item.id}: 質問のやり取りがありません`);
        assert.ok(item.exchanges.some((e) => e.type === "answer" && e.speakerName), `${speech.id} ${item.id}: 答弁者のある答弁がありません`);
      }
      itemTotal += speech.questionItems.length;
    }
    assert.equal(sept.registeredSpeakerCount, 13, "2026-09の登録質問者数が、要約を登録した13名と一致しません");
    assert.equal(sept.registeredQuestionCount, itemTotal, "2026-09の登録質問項目数が、要約を登録した質問項目の合計と一致しません");
    assert.equal(sept.expectedSpeakerCount, null, "公式側の質問者数は未確認のためnullのままにしてください");
    return;
  }
  assert.equal(sept.status, "needsReview", `2026-09のstatusが想定と異なります（会議録は公開済みで照合待ち）: ${sept.status}`);
  assert.equal(sept.registeredSpeakerCount, 0, "照合登録前なのに登録質問者数が0件ではありません");
  assert.equal(sept.registeredQuestionCount, 0, "照合登録前なのに登録質問項目数が0件ではありません");
  assert.equal(sept.expectedSpeakerCount, null, "公式側の質問者数は未確認のためnullのままにしてください");
  for (const q of septQuestions) {
    assert.ok(!q.transcriptUrl, `${q.id}に会議録リンクがありますが、答弁の要約が未登録のため確認済み扱いにできません`);
    assert.match(
      q.notes ?? "",
      /【2026-12-04】.*会議録（第\d号、令和8年9月\d+日、R0809\d{2}A）で、.+議員がこの日\d人目（会期を通じて\d+番目）に登壇/,
      `${q.id}の注記に、会議録で議員・質問日・質問順を確認した記録がありません`,
    );
  }
});

check("会議録確認済みの会期の質問レコードは、いずれも新規IDではなく質問通告書由来の既存IDのまま更新されている（二重登録していない）", () => {
  const transcriptAvailableSessionIds = new Set(
    questionCollectionStatus.sessions.filter((s) => s.transcriptAvailable === true).map((s) => s.sessionId),
  );
  const seen = new Set();
  for (const q of generalQuestions) {
    assert.ok(!seen.has(q.id), `質問IDが重複しています: ${q.id}`);
    seen.add(q.id);
    const info = deriveSessionInfoFromSessionName(q.sessionName, q.questionDate);
    if (!info || !transcriptAvailableSessionIds.has(info.sessionId)) continue;
    // 会議録確認済みへ移行しても、IDは質問通告書登録時（gq{年}-{月}-{議員ID}）のまま維持する。
    assert.match(
      q.id,
      /^gq\d{4}-\d{2}-m\d{2}$/,
      `会議録確認済みの質問${q.id}のIDが、質問通告書登録時の形式から変わっています（新規レコードを作っていないか確認が必要）`,
    );
    assert.ok(q.noticeUrl, `会議録確認済みの質問${q.id}から質問通告書の出典が失われています`);
  }
});

// generalQuestions.jsonのsessionName（例："令和8年6月定例会"）からsessionId（例："2026-06"）を
// 導出する。update-questions.mjsのderiveSessionInfo()はcouncilWatchedDocuments.jsonのtitle文字列
// （末尾に「（6月23日 個人質問）」を含む）を対象とした関数のため、ここではsessionNameのみから
// 導出する軽量な別ロジックを使う（令和換算式はderiveSessionInfo()と同じREIWA_START_YEAR=2019）。
function deriveSessionInfoFromSessionName(sessionName) {
  const m = sessionName.match(/令和(\d+)年(\d{1,2})月(定例会|臨時会)/);
  if (!m) return null;
  const year = 2019 + Number(m[1]) - 1;
  const sessionId = `${year}-${String(Number(m[2])).padStart(2, "0")}${m[3] === "臨時会" ? "-extraordinary" : ""}`;
  return { sessionId };
}

console.log("\nPhase171-3：質問通告書公式ページ（総括質疑及び一般質問発言通告一覧表）の定期巡回登録確認（重複登録なし）");

const crawlerTargets = readJson("src/data/archiveCrawlerTargets.json");

check("src/data/archiveCrawlerTargets.jsonに、質問通告一覧ページ（1416.html）を対象とするエントリ（id: general-question）が重複なくちょうど1件登録されている", () => {
  const matches = crawlerTargets.filter((t) => t.url === "https://www.city.nobeoka.miyazaki.jp/site/gikai/1416.html");
  assert.equal(matches.length, 1, `1416.htmlを対象とするcrawlerTargetsエントリが1件ではありません（${matches.length}件）`);
  assert.equal(matches[0].id, "general-question");
  assert.equal(
    matches[0].existingImplementation,
    "scripts/sync-council-data.mjs",
    "general-questionターゲットが既存実装（sync-council-data.mjs）以外を指しています（重複実装の可能性）",
  );
});

check("scripts/sync-council-data.mjs内で、質問通告一覧の入口URL（1416.html）を定義している箇所は1箇所のみ（重複実装検知）", () => {
  const src = readSrc("scripts/sync-council-data.mjs");
  const matches = src.match(/"https:\/\/www\.city\.nobeoka\.miyazaki\.jp\/site\/gikai\/1416\.html"/g) ?? [];
  assert.equal(matches.length, 1, `1416.htmlのURL文字列リテラルが1箇所ではありません（${matches.length}箇所）。indexUrl定義の重複を確認してください`);
});

check("scripts/auto-update/questions/update-questions.mjsは、1416.html／1402.htmlへの独自HTTP取得ロジックを持たず、既存資産（sync-council-data.mjs）をサブプロセス実行で再利用するのみ（巡回の重複実装なし）", () => {
  const src = readSrc("scripts/auto-update/questions/update-questions.mjs");
  assert.ok(src.includes('execFileSync("node", [scriptPath, "--dry-run"]'), "sync-council-data.mjsをdry-runでサブプロセス実行する既存の再利用箇所が見当たりません");
  assert.ok(!/fetchCitySiteText|extractMainBody/.test(src), "update-questions.mjsがHTML解析ロジック（sync-council-data.mjs固有の関数名）を独自に持っています（重複実装の疑い）");
  // fetchWithRetryはprobeNewDocument内で、新規検出済みの個別PDF1件への到達確認のみに使う
  // （一覧ページや詳細ページの取得には使わない）。
  const probeSection = src.slice(src.indexOf("async function probeNewDocument"), src.indexOf("async function main"));
  assert.ok(!probeSection.includes("1416.html") && !probeSection.includes("1402.html"), "probeNewDocument内で一覧・詳細ページへ直接アクセスしています");
});

console.log("\nPhase171-4：会議録公開後の安全な遷移（予定→実施確認→会議録本文確認済み）の実処理テスト");

const membersJson = readJson("src/data/members.json");
const memberIdSet = new Set(membersJson.map((m) => m.id));

check("deriveSessionInfo()：councilWatchedDocuments.json形式のtitle文字列から、令和8年6月・9月定例会それぞれのsessionId・questionDate・sessionNameを正しく導出する", () => {
  const june = deriveSessionInfo("第26回延岡市議会(令和8年6月定例会)（6月23日 個人質問）");
  assert.deepEqual(june, { sessionId: "2026-06", questionDate: "2026-06-23", sessionName: "令和8年6月定例会" });
  const sept = deriveSessionInfo("第27回延岡市議会(令和8年9月定例会)（9月8日 個人質問）");
  assert.deepEqual(sept, { sessionId: "2026-09", questionDate: "2026-09-08", sessionName: "令和8年9月定例会" });
});

check("evaluateQuestionNoticeRecord()：会議録が未公開の会期の新規質問通告書は、outcome=new・anomalyDetected=false・人間確認必須（自動で確認済み扱いにしない）", () => {
  const record = {
    title: "第26回延岡市議会(令和8年6月定例会)（6月23日 個人質問）",
    memberName: "宮田博徳",
    memberId: "m24",
    status: "published",
    sourceUrl: "https://www.city.nobeoka.miyazaki.jp/uploaded/attachment/99999.pdf",
    speakerIdentificationStatus: "confirmed",
  };
  const result = evaluateQuestionNoticeRecord(record, {
    generalQuestionsByUrl: new Map(), // まだgeneralQuestions.jsonに未登録＝新規候補
    transcriptAvailableSessionIds: new Set(), // 会議録はまだ未公開
    memberIdSet,
    allowedHosts: new Set(["www.city.nobeoka.miyazaki.jp"]),
  });
  assert.equal(result.outcome, "new");
  assert.equal(result.anomalyDetected, false);
  assert.equal(result.sessionTranscriptAlreadyPublic, false);
  assert.equal(result.requiresHumanReview, true, "新規検出の質問通告書は必ず人間確認が必要（自動で確認済みへ昇格しないため）のはずです");
  assert.match(result.humanReviewReason, /会議録は未公開のため確認済みへの昇格は行わない/);
});

check("evaluateQuestionNoticeRecord()＋classifyItem()：会議録公開後（questionCollectionStatus.jsonでtranscriptAvailable:trueへ遷移した後）に同じ会期の質問通告書を検出した場合、通告書の内容だけでは絶対にGREEN（自動反映）にならず、無条件でRED（人間確認・自動反映対象外）になる（新規検出の場合）", () => {
  const record = {
    title: "第26回延岡市議会(令和8年6月定例会)（6月23日 個人質問）",
    memberName: "宮田博徳",
    memberId: "m24",
    status: "published",
    sourceUrl: "https://www.city.nobeoka.miyazaki.jp/uploaded/attachment/99999.pdf",
    speakerIdentificationStatus: "confirmed",
  };
  // 会議録公開後を模擬：2026-06がtranscriptAvailable:trueになったと仮定する。
  const evalResult = evaluateQuestionNoticeRecord(record, {
    generalQuestionsByUrl: new Map(),
    transcriptAvailableSessionIds: new Set(["2026-06"]),
    memberIdSet,
    allowedHosts: new Set(["www.city.nobeoka.miyazaki.jp"]),
  });
  assert.equal(evalResult.sessionTranscriptAlreadyPublic, true);
  assert.equal(evalResult.anomalyDetected, true, "会議録公開済み会期の通告書検出はanomalyDetected=trueになるはずです");
  assert.match(evalResult.anomalyReason, /予定」と「確認済み」の混同防止のため自動反映不可/);

  const classified = classifyItem({
    schemaValid: true,
    schemaErrors: [],
    outcome: evalResult.outcome,
    isOfficialPrimarySource: true,
    reachable: true,
    httpStatus: 200,
    requiresHumanReview: evalResult.requiresHumanReview,
    humanReviewReason: evalResult.humanReviewReason,
    anomalyDetected: evalResult.anomalyDetected,
    anomalyReason: evalResult.anomalyReason,
  });
  assert.equal(classified.level, "RED", "会議録公開済み会期の質問通告書はREDでなければなりません（GREEN自動反映は絶対禁止）");
});

check("evaluateQuestionNoticeRecord()＋classifyItem()：既にgeneralQuestions.jsonへ「予定」として登録済み（outcome=unchanged）の通告書であっても、会期が後から会議録確認済みになった場合は同様にRED（既存の「予定」レコードを自動で「確認済み」へ書き換えない安全装置）", () => {
  const record = {
    title: "第26回延岡市議会(令和8年6月定例会)（6月23日 個人質問）",
    memberName: "宮田博徳",
    memberId: "m24",
    status: "published",
    sourceUrl: "https://www.city.nobeoka.miyazaki.jp/uploaded/attachment/27613.pdf", // generalQuestions.jsonの実データと同一URL
    speakerIdentificationStatus: "confirmed",
    fileHash: "unchanged-hash",
  };
  const existingGq = generalQuestions.find((q) => q.id === "gq2026-06-m24");
  assert.ok(existingGq, "テスト前提となる既存レコードgq2026-06-m24が見つかりません");
  const evalResult = evaluateQuestionNoticeRecord(record, {
    generalQuestionsByUrl: new Map([[existingGq.sourceUrl, existingGq]]),
    transcriptAvailableSessionIds: new Set(["2026-06"]), // 会議録公開後を模擬
    memberIdSet,
    allowedHosts: new Set(["www.city.nobeoka.miyazaki.jp"]),
  });
  assert.equal(evalResult.outcome, "unchanged", "既存レコードと差分がないため、outcomeはunchangedのはずです");
  assert.equal(evalResult.anomalyDetected, true);

  const classified = classifyItem({
    schemaValid: true,
    schemaErrors: [],
    outcome: evalResult.outcome,
    isOfficialPrimarySource: true,
    reachable: true,
    httpStatus: null,
    requiresHumanReview: evalResult.requiresHumanReview,
    humanReviewReason: evalResult.humanReviewReason,
    anomalyDetected: evalResult.anomalyDetected,
    anomalyReason: evalResult.anomalyReason,
  });
  assert.equal(
    classified.level,
    "RED",
    "outcome=unchangedであっても、会議録公開済み会期であればanomalyDetectedによりREDになるはずです（GREENの機械的確定ルールより異常検知が優先される）",
  );
});

check("evaluateQuestionNoticeRecord()：話者（議員）自動特定ができていない通告書（speakerIdentificationStatus!==confirmed）は、既存の予定質問と内容が一致（outcome=unchanged）していても常に人間確認が必要", () => {
  const existingGq = generalQuestions.find((q) => q.id === "gq2026-06-m24");
  assert.ok(existingGq, "テスト前提となる既存レコードgq2026-06-m24が見つかりません");
  const record = {
    title: "第26回延岡市議会(令和8年6月定例会)（6月23日 個人質問）",
    memberName: "宮田博徳",
    memberId: existingGq.memberId,
    status: "published",
    sourceUrl: existingGq.sourceUrl, // 既存登録済みと同一URL→outcomeはunchangedになる
    speakerIdentificationStatus: "要確認", // それでも話者自動特定が未確定なら人間確認は省略しない
  };
  const evalResult = evaluateQuestionNoticeRecord(record, {
    generalQuestionsByUrl: new Map([[existingGq.sourceUrl, existingGq]]),
    transcriptAvailableSessionIds: new Set(),
    memberIdSet,
    allowedHosts: new Set(["www.city.nobeoka.miyazaki.jp"]),
  });
  assert.equal(evalResult.outcome, "unchanged");
  assert.equal(evalResult.requiresHumanReview, true);
  assert.match(evalResult.humanReviewReason, /議員）の自動特定ができていない/);
});

check("evaluateQuestionNoticeRecord()：会議録未公開の会期の新規検出（outcome=new）は、話者特定が済んでいても常に人間確認が必要（予定質問への追加登録前に必ず人が確認する設計）", () => {
  const record = {
    title: "第26回延岡市議会(令和8年6月定例会)（6月23日 個人質問）",
    memberName: "未登録太郎",
    memberId: null,
    status: "published",
    sourceUrl: "https://www.city.nobeoka.miyazaki.jp/uploaded/attachment/88888.pdf",
    speakerIdentificationStatus: "confirmed",
  };
  const evalResult = evaluateQuestionNoticeRecord(record, {
    generalQuestionsByUrl: new Map(),
    transcriptAvailableSessionIds: new Set(),
    memberIdSet,
    allowedHosts: new Set(["www.city.nobeoka.miyazaki.jp"]),
  });
  assert.equal(evalResult.outcome, "new");
  assert.equal(evalResult.requiresHumanReview, true);
  assert.match(evalResult.humanReviewReason, /会議録は未公開のため確認済みへの昇格は行わない/);
});

check("evaluateQuestionNoticeRecord()：members.jsonに存在しないmemberIdが付与された通告書はanomalyDetected=true（誤った議員紐付けを自動確定しない）", () => {
  const record = {
    title: "第26回延岡市議会(令和8年6月定例会)（6月23日 個人質問）",
    memberName: "架空太郎",
    memberId: "m9999-not-exist",
    status: "published",
    sourceUrl: "https://www.city.nobeoka.miyazaki.jp/uploaded/attachment/77777.pdf",
    speakerIdentificationStatus: "confirmed",
  };
  const evalResult = evaluateQuestionNoticeRecord(record, {
    generalQuestionsByUrl: new Map(),
    transcriptAvailableSessionIds: new Set(),
    memberIdSet,
    allowedHosts: new Set(["www.city.nobeoka.miyazaki.jp"]),
  });
  assert.equal(evalResult.anomalyDetected, true);
  assert.match(evalResult.anomalyReason, /members\.jsonに存在しない/);
});

check("isResolvedQuestionNoticeRecord()：判定対象から外すのは人手で取得不能と確定した通告書（removed-confirmed）だけで、消失の疑い段階（removed-suspected等）や公開中の通告書は外さない", () => {
  assert.equal(isResolvedQuestionNoticeRecord({ status: "removed-confirmed" }), true);
  for (const status of ["published", "removed-suspected", "removed-confirmed-suspected", undefined]) {
    assert.equal(isResolvedQuestionNoticeRecord({ status }), false, `status=${status}は判定対象に残すべきです`);
  }
});

check("councilWatchedDocuments.jsonの公開中（published）の質問通告書は判定対象から外れない（会議録確認済み会期の安全装置〈RED〉は公開中の通告書に引き続き効く）", () => {
  const notices = readJson("src/data/councilWatchedDocuments.json").filter((r) => r.category === "question-notice");
  const published = notices.filter((r) => r.status === "published");
  assert.ok(published.length > 0, "公開中の質問通告書が0件です");
  assert.ok(published.every((r) => !isResolvedQuestionNoticeRecord(r)));
});

console.log("\nPhase171-5：GREEN自動反映エンジン（apply-green.mjs）が本番データへ一切書き込まないことの確認");

check("apply-green.mjsのソースコードに、src/data配下（本番データ）へのwriteFileSync呼び出しが存在しない（書き込み先はreports/auto-update/配下のdry-run記録のみ）", () => {
  const src = readSrc("scripts/auto-update/integration/apply-green.mjs");
  const writeCalls = src.match(/writeFileSync\([^)]*\)/g) ?? [];
  assert.ok(writeCalls.length > 0, "writeFileSync呼び出しが1件も見つかりません（dry-run記録の書き出し処理自体が無い可能性）");
  for (const call of writeCalls) {
    assert.ok(!/src["'`]?\s*,\s*["'`]?data/.test(call) && !call.includes("src/data"), `apply-green.mjsが本番データへ書き込んでいる可能性があります: ${call}`);
  }
  assert.ok(src.includes("AUTO_UPDATE_DIR"), "書き込み先がAUTO_UPDATE_DIR（reports/auto-update/）配下であることを確認できません");
});

check("readAutoApplyGreenFlag()：AUTO_APPLY_GREEN=\"true\"（文字列完全一致）のときのみtrue、それ以外（未設定・false・大文字小文字違い等）はすべてfalse（安全側デフォルト）", () => {
  assert.equal(readAutoApplyGreenFlag({}), false, "環境変数未設定時はfalseであるべきです");
  assert.equal(readAutoApplyGreenFlag({ AUTO_APPLY_GREEN: "false" }), false);
  assert.equal(readAutoApplyGreenFlag({ AUTO_APPLY_GREEN: "TRUE" }), false, "大文字小文字違いはfalse扱いであるべきです");
  assert.equal(readAutoApplyGreenFlag({ AUTO_APPLY_GREEN: "1" }), false);
  assert.equal(readAutoApplyGreenFlag({ AUTO_APPLY_GREEN: "true" }), true);
});

check("listApplicableGreenItems()／isEligibleForAutoApply()：GREEN以外の項目を含めず、RED/YELLOWが1件でもあれば連続正常実行回数によらず適用不可と判定する", () => {
  const report = {
    summary: { red: 0, yellow: 1 },
    circuitBreakerTripped: false,
    entries: [
      { level: "GREEN", sourceUrl: "https://example/1.pdf" },
      { level: "YELLOW", sourceUrl: "https://example/2.pdf" },
      { level: "RED", sourceUrl: "https://example/3.pdf" },
    ],
  };
  const greenItems = listApplicableGreenItems(report);
  assert.equal(greenItems.length, 1);
  assert.equal(greenItems[0].sourceUrl, "https://example/1.pdf");
  assert.equal(
    isEligibleForAutoApply({ consecutiveSuccessfulRuns: 10 }, report),
    false,
    "YELLOWが1件でもある場合はisEligibleForAutoApply=falseであるべきです",
  );
});

console.log("\nPhase171-6：件数回帰（トップページ・データ収録状況・一般質問一覧が共有する集計値の固定）");

const speechData = readJson("src/data/councilSpeechSummaries.json");

function isExemptFromCurrentTermCutoff(record, speech) {
  return !!record.isFormerMember || speech.term === "previous";
}

// src/lib/councilSpeeches.tsのallPublicSpeeches()+questionLikeSpeeches()と同じ条件
// （isPublished && questionLikeSpeechType && (旧任期として明示、または収録対象期間内)）を、
// scripts/配下の既存JS実装（council-speech-period.mjs）を使って複製する
// （このスクリプトはVite専用のTS importを直接使えないため、validate-data.mjsと同じ方式）。
function computeConfirmedStats() {
  let confirmedCount = 0;
  let totalQuestionItemCount = 0;
  for (const record of speechData.members) {
    for (const speech of record.speeches ?? []) {
      if (!speech.isPublished || !QUESTION_LIKE_SPEECH_TYPES.has(speech.speechType)) continue;
      if (!(isExemptFromCurrentTermCutoff(record, speech) || isWithinCouncilSpeechPeriod(speech.date))) continue;
      confirmedCount += 1;
      totalQuestionItemCount += (speech.questionItems ?? []).length;
    }
  }
  return { confirmedCount, totalQuestionItemCount };
}

check("確認済み一般質問（councilSpeechSummaries.json、公開・収録対象期間内・一般質問系区分）の累計件数と質問項目数を固定する（トップページ・データ収録状況・一般質問一覧の「登壇・確認済み件数」と同じ集計条件）", () => {
  const { confirmedCount, totalQuestionItemCount } = computeConfirmedStats();
  // 2026-09-23：同じ登壇の一部だけを要約した代表質問の記録7件（14項目）が、全項目の記録と重複して
  // 数えられていたため公開対象から外した（432→425件、1717→1703項目）。
  // 同日：関連質問を一般質問としても二重に登録していた3件（9項目）も外した（425→422件、1703→1694項目）。
  // 2026-12-04（TASK-228）：令和8年9月定例会の13件（110項目）を会議録と照合して登録した（422→435件、1694→1804項目）。
  // 増えた分がちょうど2026-09の13件・110項目であることも確かめる（他の会期の件数が動いていないこと）。
  const sept = speechData.members.flatMap((r) => r.speeches ?? []).filter((s) => s.sessionId === "2026-09" && s.isPublished && QUESTION_LIKE_SPEECH_TYPES.has(s.speechType));
  assert.equal(sept.length, 13, `2026-09の確認済み一般質問が13件ではありません（${sept.length}件）`);
  assert.equal(sept.reduce((n, s) => n + s.questionItems.length, 0), 110, "2026-09の確認済み質問項目が110件ではありません");
  assert.equal(confirmedCount - sept.length, 422, "2026-09以外の会期の確認済み件数（422件）が変わっています");
  assert.equal(confirmedCount, 435, `確認済み一般質問の件数が435件ではありません（${confirmedCount}件）。src/lib/generalQuestionStats.tsのconfirmedCountの実データが変化した場合は、意図した変更か確認したうえで期待値を更新してください`);
  assert.equal(totalQuestionItemCount, 1804, `確認済み一般質問の質問項目数が1804件ではありません（${totalQuestionItemCount}件）`);
});

check("質問通告書ベースで登録した令和8年6月定例会14名・9月定例会13名の質問者数が、会議録照合後も変わっていない（予定版と実績版の二重登録をしていない）", () => {
  const juneMembers = new Set(generalQuestions.filter((q) => q.sessionName === "令和8年6月定例会").map((q) => q.memberId));
  const septMembers = new Set(generalQuestions.filter((q) => q.sessionName === "令和8年9月定例会").map((q) => q.memberId));
  assert.equal(juneMembers.size, 14, `令和8年6月定例会の質問者数（議員の種類数）が14名ではありません（${juneMembers.size}名）`);
  assert.equal(septMembers.size, 13, `令和8年9月定例会の質問者数（議員の種類数）が13名ではありません（${septMembers.size}名）`);
});

check("質問通告書ベースの質問レコード合計（scheduledCount=43件）と確認済み件数（confirmedCount=435件）は、それぞれ独立した集計値として固定される（generalQuestionStats.tsの設計方針どおり、対象が重ならない別々の集合として扱われ、単純合算した「合計478件」等の値をどこにも表示していないことを、この2つの期待値そのものが担保する）", () => {
  const scheduledCount = generalQuestions.length;
  const { confirmedCount } = computeConfirmedStats();
  assert.equal(scheduledCount, 43);
  assert.equal(confirmedCount, 435);
});

console.log("\nPhase203：「直近の確認済み会期」と「次回・開催予定の会期」の分離");

// src/lib/councilSessions.tsは型importのみ（実行時importを持たない）ため、
// questionLikeSpeechTypes.tsと同じ方法（Node 24のTS直接import）で読み込める。
const { councilSessionIdFromSessionName, latestConfirmedCouncilSession } = await import(
  "../src/lib/councilSessions.ts"
);
// Phase221：市民向けの表示ラベルはsrc/lib/councilSessionSchedule.tsへ移した（日付は引数で受け取る）。
const { councilSessionScheduleStateLabel } = await import("../src/lib/councilSessionSchedule.ts");
const councilSessions = readJson("src/data/councilSessions.json");

check("councilSessionIdFromSessionName()は、generalQuestions.jsonの全会期名から会期IDを導出できる（導出できない表記があれば会期の状態判定が推測になるため許容しない）", () => {
  for (const sessionName of new Set(generalQuestions.map((q) => q.sessionName))) {
    const sessionId = councilSessionIdFromSessionName(sessionName);
    assert.ok(sessionId, `会期名「${sessionName}」から会期IDを導出できません`);
    assert.match(sessionId, /^\d{4}-\d{2}(-extraordinary)?$/, `会期ID「${sessionId}」の形式が想定外です`);
  }
});

check("latestConfirmedCouncilSession()は、councilSessions.json（公式資料を確認済みの会期）の中で最も新しい会期を返す", () => {
  const latest = latestConfirmedCouncilSession(councilSessions);
  assert.ok(latest, "councilSessions.jsonが空です");
  for (const s of councilSessions) {
    assert.ok(s.id <= latest.id, `${s.id}がlatestConfirmedCouncilSession()の返した${latest.id}より新しくなっています`);
  }
});

check("市民向けの表示ラベルは内部状態から変換して得ており、状態ごとに別の日本語が割り当てられている（Phase221で開催予定／開催中／結果確認中を分離）", () => {
  const labels = ["completed", "upcoming", "ongoing", "awaiting-results", "pending"].map((state) =>
    councilSessionScheduleStateLabel(state, "question-dates"),
  );
  for (const label of labels) assert.equal(typeof label, "string");
  assert.equal(new Set(labels).size, labels.length, `状態ごとのラベルが重複しています: ${labels.join("、")}`);
});

check("予定質問の会期は「開催済み（questionCollectionStatus.jsonへ登録済み）」と「次回・開催予定（未登録）」に漏れなく重複なく分かれ、件数の合計がgeneralQuestions.jsonの総数と一致する", () => {
  const registeredSessionIds = new Set(questionCollectionStatus.sessions.map((s) => s.sessionId));
  const sessionNames = [...new Set(generalQuestions.map((q) => q.sessionName))];
  const completed = sessionNames.filter((n) => registeredSessionIds.has(councilSessionIdFromSessionName(n)));
  const upcoming = sessionNames.filter((n) => !registeredSessionIds.has(councilSessionIdFromSessionName(n)));
  assert.equal(completed.length + upcoming.length, sessionNames.length, "会期がどちらの区分にも入っていない、または重複しています");
  const countOf = (names) => generalQuestions.filter((q) => names.includes(q.sessionName)).length;
  assert.equal(countOf(completed) + countOf(upcoming), generalQuestions.length, "予定質問の件数の合計が総数と一致しません");
});

/*
 * 【Phase225で判定条件を精密化】
 * もともとは「次回・開催予定の会期はcouncilSessions.jsonに一切存在しない」という条件だった。
 * しかし延岡市議会は、会期の途中で議決した議案がある場合、会期の終了を待たずに
 * 「議案等審議結果」PDFを公開する（令和8年9月定例会は令和8年8月28日に議案第48号を議決し、
 * 同日現在の審議結果PDF〈28811.pdf〉が公開された。一般質問は同年9月8日〜10日の予定）。
 * この実際の運用では「審議結果が一部公開済み ＋ 一般質問はこれから」という状態が正常に起こるため、
 * 存在そのものを禁止すると、公開済みの一次資料を登録できなくなってしまう。
 *
 * このテストが本来検出したいのは「会議録まで公開されているのに収録状況（questionCollectionStatus.json）
 * が更新されていない＝データが古い」状態なので、判定条件をそこへ絞る。
 */
check("「次回・開催予定」の会期は、会議録（minutes）が登録された状態でcouncilSessions.jsonに残っていない（会議録公開後に収録状況の更新を忘れていないか）", () => {
  const registeredSessionIds = new Set(questionCollectionStatus.sessions.map((s) => s.sessionId));
  const councilSessionById = new Map(councilSessions.map((s) => [s.id, s]));
  const upcomingSessionIds = [...new Set(generalQuestions.map((q) => q.sessionName))]
    .map((n) => councilSessionIdFromSessionName(n))
    .filter((id) => !registeredSessionIds.has(id));
  for (const sessionId of upcomingSessionIds) {
    const session = councilSessionById.get(sessionId);
    if (!session) continue;
    const minutes = (session.documents ?? []).filter((d) => d.category === "minutes");
    assert.equal(
      minutes.length,
      0,
      `会期${sessionId}は「次回・開催予定」と判定されているのに、councilSessions.jsonへ会議録（minutes）が${minutes.length}件登録されています（questionCollectionStatus.jsonが古い可能性があります）`,
    );
  }
});

console.log(`\n${passCount}件成功`);
console.log("すべてのテストが成功しました。");
