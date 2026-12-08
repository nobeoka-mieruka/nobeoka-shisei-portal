/**
 * Phase135：サイト内の「件数」表示が実データとずれていないかを検証する軽量な回帰テスト。
 *
 * このプロジェクトには専用のテストランナー（vitest/jest等）が導入されていないため、
 * scripts/test-activity-radar.mjs と同じ「プレーンなNodeスクリプト＋assert」方式を踏襲する。
 *
 * ここでは2種類のチェックを行う。
 * 1. 過去に発見・修正した「固定文言のハードコード件数」が該当ファイルへ再度紛れ込んでいないかの
 *    退行防止チェック（該当ページのソースを直接grepし、修正前の文字列が存在しないことを確認する）。
 *    修正内容の一覧は scripts/generate-quality-summary.mjs の countConsistencyChecks を参照。
 * 2. 別々のJSONデータファイル間で「同じはずの件数」が一致しているかのクロスチェック
 *    （例：公約数と、公約進捗レコードが参照する公約IDの種類数）。
 *
 * 新しい不整合を見つけて修正した場合は、このファイルにもチェックを追記すること。
 *
 * 使い方: node scripts/test-count-consistency.mjs
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";

const ROOT = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const readSrc = (relPath) => readFileSync(join(ROOT, relPath), "utf8");
const readJson = (relPath) => JSON.parse(readSrc(relPath));

let passCount = 0;
function check(label, fn) {
  fn();
  passCount += 1;
  console.log(`  ok - ${label}`);
}

console.log("\n退行防止チェック（過去に修正した固定件数の再ハードコード検知）");

check("CouncilLeadershipHistoryPage.tsxのバナーに「議長6件・副議長11件」の固定文言が戻っていない", () => {
  const src = readSrc("src/pages/CouncilLeadershipHistoryPage.tsx");
  assert.ok(!/議長6件・副議長11件/.test(src), "固定文言「議長6件・副議長11件」が再び直書きされています");
  assert.ok(/\{chairs\.length\}/.test(src) && /\{viceChairs\.length\}/.test(src), "chairs.length／viceChairs.lengthを使った動的表示が見当たりません");
});

check("src/lib/seo.tsの/committees/leadership-history説明文に固定件数が戻っていない", () => {
  const src = readSrc("src/lib/seo.ts");
  assert.ok(!/議長6件・副議長11件/.test(src), "固定文言「議長6件・副議長11件」が再びseo.tsに直書きされています");
});

check("MayorsPage.tsxの空白期間注記に「13件」「2026年8月時点で」の固定文言が戻っていない", () => {
  const src = readSrc("src/pages/MayorsPage.tsx");
  assert.ok(!/2026年8月時点で\d+件の空白期間/.test(src), "固定文言「2026年8月時点で13件の空白期間」が再び直書きされています");
  assert.ok(/現時点で\{termGapCount\}件の空白期間/.test(src), "termGapCountを使った動的表示が見当たりません");
  assert.ok(/findMayorTermGaps/.test(src), "共通関数findMayorTermGapsの利用が見当たりません");
});

check("HistoryPage.tsxの「大きな転換点」注記に「152件」の固定文言が戻っていない", () => {
  const src = readSrc("src/pages/HistoryPage.tsx");
  assert.ok(!/152件の記録/.test(src), "固定文言「152件の記録」が再び直書きされています");
  assert.ok(/\{allEvents\.length\}件の記録/.test(src), "allEvents.lengthを使った動的表示が見当たりません");
});

console.log("\nクロスファイル件数整合性チェック");

check("市長公約（mayorPromises.json）の件数と、公約進捗（mayorPromiseMeasures.json）が参照する公約IDの種類数が一致する", () => {
  const promises = readJson("src/data/mayorPromises.json").promises;
  const measures = readJson("src/data/mayorPromiseMeasures.json");
  const referencedPromiseIds = new Set(measures.map((m) => m.promiseId));
  const promiseIds = new Set(promises.map((p) => p.id));
  assert.equal(promises.length, promiseIds.size, "mayorPromises.jsonにID重複があります");
  for (const id of referencedPromiseIds) {
    assert.ok(promiseIds.has(id), `mayorPromiseMeasures.jsonが未定義の公約ID「${id}」を参照しています`);
  }
  assert.equal(
    referencedPromiseIds.size,
    promiseIds.size,
    `公約数（${promiseIds.size}件）と、進捗レコードが参照する公約の種類数（${referencedPromiseIds.size}件）が一致しません（進捗が1件も登録されていない公約がある可能性）`,
  );
});

/**
 * Phase202：市長公約の「政策分野／個別公約／個別施策」の3階層について、
 * (1) データ側の件数がファイルをまたいで一致すること
 * (2) 表示側が単一情報源（src/lib/mayorPromiseTerms.ts）だけを参照し、
 *     件数・呼称をページごとに直書きしていないこと
 * を検証する。1つでも崩れると、ページごとに違う数字が「市長公約◯件」として並ぶ。
 */
const MAYOR_PROMISE_TERMS_FILE = "src/lib/mayorPromiseTerms.ts";
/** 市長公約の3階層を表示するページ・モジュール。すべて単一情報源を参照していること。 */
const MAYOR_PROMISE_DISPLAY_FILES = [
  "src/pages/HomePage.tsx",
  "src/pages/DashboardPage.tsx",
  "src/pages/MayorPage.tsx",
  "src/pages/MayorPolicyProgressPage.tsx",
  "src/pages/DataStatusPage.tsx",
  "src/lib/seo.ts",
];

check("市長公約の政策分野数が、mayorPromises.json（categories）・mayorPolicyProgress.json（policies）・mayor.json（pledges）の3ファイルで一致する", () => {
  const categories = readJson("src/data/mayorPromises.json").categories;
  const policies = readJson("src/data/mayorPolicyProgress.json").policies;
  const pledges = readJson("src/data/mayor.json").pledges;
  const categoryIds = categories.map((c) => c.id).sort();
  assert.equal(new Set(categoryIds).size, categories.length, "mayorPromises.jsonのcategoriesにID重複があります");
  assert.deepEqual(
    policies.map((p) => p.id).sort(),
    categoryIds,
    `政策分野のIDがmayorPolicyProgress.json（${policies.length}件）とmayorPromises.json（${categories.length}件）で一致しません`,
  );
  assert.deepEqual(
    pledges.map((p) => p.id).sort(),
    categoryIds,
    `政策分野のIDがmayor.jsonのpledges（${pledges.length}件）とmayorPromises.json（${categories.length}件）で一致しません`,
  );
});

check("全ての個別公約が実在する政策分野に属し、categoryTitleが政策分野のtitleと一致する（表示上だけ別名になるのを防ぐ）", () => {
  const { categories, promises } = readJson("src/data/mayorPromises.json");
  const titleById = new Map(categories.map((c) => [c.id, c.title]));
  for (const p of promises) {
    assert.ok(titleById.has(p.categoryId), `個別公約「${p.id}」が未定義の政策分野「${p.categoryId}」を参照しています`);
    assert.equal(
      p.categoryTitle,
      titleById.get(p.categoryId),
      `個別公約「${p.id}」のcategoryTitleが政策分野「${p.categoryId}」のtitleと一致しません`,
    );
  }
});

check("全ての個別施策のcategoryIdが、紐づく個別公約のcategoryIdと一致する（政策分野別に数えたとき合計がずれるのを防ぐ）", () => {
  const promises = readJson("src/data/mayorPromises.json").promises;
  const measures = readJson("src/data/mayorPromiseMeasures.json");
  const categoryByPromiseId = new Map(promises.map((p) => [p.id, p.categoryId]));
  for (const m of measures) {
    assert.ok(
      categoryByPromiseId.has(m.promiseId),
      `個別施策「${m.measureId}」が未定義の個別公約「${m.promiseId}」を参照しています`,
    );
    assert.equal(
      m.categoryId,
      categoryByPromiseId.get(m.promiseId),
      `個別施策「${m.measureId}」のcategoryIdが、個別公約「${m.promiseId}」の政策分野と一致しません`,
    );
  }
  const perCategoryTotal = new Set(measures.map((m) => m.categoryId)).size;
  assert.ok(perCategoryTotal > 0, "個別施策のcategoryIdが1件も設定されていません");
});

check(`${MAYOR_PROMISE_TERMS_FILE} が3階層の件数をすべてデータから算出しており、固定値を持たない`, () => {
  const src = readSrc(MAYOR_PROMISE_TERMS_FILE);
  // Phase273：全ページが読み込むモジュールのため、公約データは本文・状況だけの軽量インデックス
  // （mayorPromisesIndex.json）から数えるようになった。政策分野数は元データの categories.length を
  // 生成時に写した categoryCount を使う（値が一致することは下の項目と generate-data-indexes.mjs で保証）。
  for (const expr of ["promisesData.categoryCount", "promisesData.promises.length", "promiseMeasures.length"]) {
    assert.ok(src.includes(expr), `${MAYOR_PROMISE_TERMS_FILE} に ${expr} による自動算出が見当たりません`);
  }
  const countsBlock = src.slice(src.indexOf("export const mayorPromiseCounts"));
  assert.ok(
    !/:\s*\d+\s*,/.test(countsBlock.slice(0, countsBlock.indexOf("} as const"))),
    "mayorPromiseCountsに件数の固定値が直書きされています",
  );
  for (const level of ["policyArea", "promise", "measure"]) {
    assert.ok(src.includes(`${level}: {`), `MAYOR_PROMISE_LEVELS に「${level}」の定義が見当たりません`);
  }
});

check("市長公約の3階層を表示する全ページが、単一情報源（mayorPromiseTerms）を参照している", () => {
  for (const file of MAYOR_PROMISE_DISPLAY_FILES) {
    const src = readSrc(file);
    assert.ok(
      /from "\.\.?\/lib\/mayorPromiseTerms"|from "\.\/mayorPromiseTerms"/.test(src),
      `${file} が src/lib/mayorPromiseTerms.ts を参照していません（ページ独自に件数を数えている可能性があります）`,
    );
  }
});

check("市長公約の件数（政策分野・個別公約・個別施策）が、どのページにも固定値で直書きされていない", () => {
  const { categories, promises } = readJson("src/data/mayorPromises.json");
  const measures = readJson("src/data/mayorPromiseMeasures.json");
  const counts = [categories.length, promises.length, measures.length];
  for (const file of [...MAYOR_PROMISE_DISPLAY_FILES, "src/pages/MayorPromiseDetailPage.tsx"]) {
    const src = readSrc(file);
    for (const n of counts) {
      for (const pattern of [`公約${n}件`, `${n}件の公約`, `公約は${n}件`, `${n}つの公約`, `施策${n}件`, `${n}件の施策`]) {
        assert.ok(!src.includes(pattern), `${file} に固定文言「${pattern}」が直書きされています`);
      }
    }
  }
});

check("市長公約の旧ラベル（ページごとに別名だった表記）が復活していない", () => {
  // Phase202以前は同じ「市長公約」という言葉のまま、ページごとに数えている対象が違った。
  const OBSOLETE_LABELS = [
    "登録済み市長公約数",
    "市長公約の登録数",
    "進捗を確認できる公約項目数",
    "マニフェストの大項目",
    "マニフェスト上の大項目数",
    'label="公約分野"',
    'label="全公約数"',
    'label="個別公約数"',
    'label="個別施策数"',
  ];
  for (const file of MAYOR_PROMISE_DISPLAY_FILES) {
    const src = readSrc(file);
    for (const label of OBSOLETE_LABELS) {
      assert.ok(!src.includes(label), `${file} に統一前のラベル「${label}」が再び現れています`);
    }
  }
});

check("歴代議長・副議長（archiveCouncilLeadership.json）の議長件数＋副議長件数が総件数と一致する（role列挙の抜け漏れ検知）", () => {
  const rows = readJson("src/data/archiveCouncilLeadership.json");
  const chairs = rows.filter((r) => r.role === "議長").length;
  const viceChairs = rows.filter((r) => r.role === "副議長").length;
  assert.equal(chairs + viceChairs, rows.length, "role値が「議長」「副議長」以外のレコードが混入しています");
});

check("歴代市長（archiveMayors.json）の全レコードに、任期（archiveMayorTerms.json）が最低1件は存在する、または『確認中』相当のstatusである", () => {
  const mayors = readJson("src/data/archiveMayors.json");
  const terms = readJson("src/data/archiveMayorTerms.json");
  const mayorIdsWithTerms = new Set(terms.map((t) => t.mayorId));
  const orphanMayors = mayors.filter((m) => !mayorIdsWithTerms.has(m.id) && m.status !== "unknown");
  assert.equal(
    orphanMayors.length,
    0,
    `任期が1件も登録されておらずstatusも「unknown」でない市長があります：${orphanMayors.map((m) => m.name).join("、")}`,
  );
});

/**
 * Phase215：市長公約の「予算資料の確認待ち」まわりの件数を、ページに直書きさせないための
 * 退行防止チェック。
 *
 * 背景：Phase213 の記録では「重点8公約」と「資料待ち9件」が同じ「件」という単位で併記されていた。
 * 実データ上、9 は予算側が資料待ちの個別公約の総数、8 はそのうち「令和8年度 延岡市予算に関する
 * 説明書（当初予算）」を待っている数（残る1件は同説明書の総務費を待つ個別公約 1-3）で、
 * 8 は 9 の部分集合である。どちらかをページに直書きすると、資料が公表されて件数が動いたときに
 * ページ間で違う数字が並ぶため、必ず src/lib/mayorPromiseLinkage.ts の算出結果を使う。
 * 件数そのものの整合は scripts/test-mayor-promise-tracking.mjs で検証する。
 */
const PROMISE_LINKAGE_SOURCE_FILE = "src/lib/mayorPromiseLinkage.ts";
/** 確認待ち資料名・資料待ち件数を画面に出すファイル。 */
const PROMISE_LINKAGE_DISPLAY_FILES = [
  "src/pages/MayorPolicyProgressPage.tsx",
  "src/pages/MayorPromiseDetailPage.tsx",
  "src/components/mayor/PromiseCard.tsx",
];

check("確認待ちの資料名が、単一情報源（mayorPromiseLinkage.ts）以外に直書きされていない", () => {
  const libSrc = readSrc(PROMISE_LINKAGE_SOURCE_FILE);
  assert.ok(
    libSrc.includes("予算に関する説明書"),
    `${PROMISE_LINKAGE_SOURCE_FILE} に確認待ち資料名の定義が見当たりません`,
  );
  for (const file of PROMISE_LINKAGE_DISPLAY_FILES) {
    assert.ok(
      !readSrc(file).includes("予算に関する説明書"),
      `${file} に確認待ち資料名が直書きされています（表示は mayorPromiseLinkage.ts の値を使うこと）`,
    );
  }
});

check("「予算資料の確認待ち」の件数と、資料別の内訳がページに固定値で直書きされていない", () => {
  const src = readSrc("src/pages/MayorPolicyProgressPage.tsx");
  assert.ok(
    !/(資料待ち|確認待ち)[^<>{}]{0,10}\d+件/.test(src),
    "MayorPolicyProgressPage.tsx に資料待ちの件数が固定値で直書きされています",
  );
  assert.ok(
    /summarizeBudgetLinkage\(promises\)/.test(src) && /groupPromisesByAwaitingBudgetSource\(promises\)/.test(src),
    "資料待ちの総数・資料別の内訳が mayorPromiseLinkage.ts の算出結果から表示されていません",
  );
});

check("内部の呼び名（重点8公約）が公開ページの文言に混ざっていない", () => {
  for (const file of PROMISE_LINKAGE_DISPLAY_FILES) {
    const src = readSrc(file);
    assert.ok(!/重点\d*公約/.test(src), `${file} に内部の呼び名「重点◯公約」が現れています`);
  }
});

/**
 * Phase237：議案総数の「現在値」を単一情報源（実データ）に固定するチェック。
 *
 * 背景：議案は Phase225 で 1,177 件 → 1,178 件になった。延岡市議会公式ホームページの
 * 「定例会等での議案等審議結果」に令和8年9月定例会（第27回）分の審議結果PDF
 * （https://www.city.nobeoka.miyazaki.jp/uploaded/attachment/28811.pdf）が公開され、
 * 議案第48号「工事請負契約の締結（西階公園陸上競技場フィールド・走路改修工事）」
 * （議決日 2026-08-28、原案可決）を一次資料に基づき追加したためである。
 *
 * Phase262（TASK-191）：1,178 件 → 1,206 件。自動更新（2026-09-18 以降の「延岡市議会の最新資料を自動更新」
 * コミット）が、令和8年9月定例会（第27回）の審議結果PDF
 * （https://www.city.nobeoka.miyazaki.jp/uploaded/attachment/29070.pdf、令和8年9月18日現在）から
 * 議案第29〜47号・第49〜53号、意見書第9号・第10号、決議第10号の28件を追加した。2026-09-19 に同PDFを
 * 取得し、同会期の登録29件（Phase225の議案第48号を含む）すべてについて議案番号・件名・審議結果・議決日が
 * 一致することを確認した（件名は全角／半角数字の違いのみ。「原案同意」は抽出規則
 * scripts/lib/council-bill-extraction.mjs により既存の表記「同意」へ正規化されている）。報告第6〜21号は
 * 議案ではないため登録対象外。
 *
 * 1,206 件 → 1,215 件（2026-10-09）。同会期の審議結果PDFが令和8年10月5日現在の版
 * （https://www.city.nobeoka.miyazaki.jp/uploaded/attachment/29234.pdf）へ差し替えられ、
 * 議案第22〜28号（令和7年度決算。第22〜26号は「認定」、第27・28号は「原案可決及び認定」）、
 * 議案第55号（議員定数条例の一部改正、原案可決）、陳情第7号（採択）の9件（いずれも10月5日議決）を
 * 既存の抽出スクリプトで追加した。9月18日版の記載29件は新しい版にも同じ内容で載っていることを
 * 本文の照合で確認している。報告第22・23号は議案ではないため councilReports.json 側へ登録した。
 *
 * したがって 1,215 が現在値であり、1,177・1,178・1,206 は「当時の記録」としてのみ残してよい。
 * 画面に出す件数は必ず billVotes.json の実データから算出し、ページへ直書きしない。
 *
 * 議案が増えるのは、延岡市議会公式資料で新しい議案が確認できた場合だけである。
 * その場合に限り BILL_TOTAL を更新し、根拠（会期・議案番号・出典PDFのURL）を
 * このコメントへ追記すること。件数を推測で動かさない。
 *
 * 【2026-12-02】令和8年12月定例会（第28回）の議案第73号（工事請負変更契約の締結、11月27日原案可決）を
 * 日次の自動更新（2026-11-28）が議案等審議結果（https://www.city.nobeoka.miyazaki.jp/uploaded/attachment/29912.pdf）
 * から登録した（2026-12-gian-73）。TASK-215（Phase282）で同PDFと件名・議決結果・議決日を照合済み。1,215→1,216。
 */
const BILL_TOTAL = 1216;

/** 議案の件数を画面へ出す（または画面用の集計を組み立てる）ファイル。 */
const BILL_COUNT_DISPLAY_FILES = [
  "src/pages/HomePage.tsx",
  "src/pages/DashboardPage.tsx",
  "src/pages/DataStatusPage.tsx",
  "src/pages/BillVotesPage.tsx",
  "src/pages/CouncilDocumentsArchivePage.tsx",
  "src/lib/seo.ts",
  "src/lib/seoDetail.ts",
  "src/lib/dataCompletenessSummary.ts",
  "src/lib/homeSummary.ts",
  "src/lib/councilActivityBarometer.ts",
  "src/lib/billSourceRetrieval.ts",
];

check(`議案総数が実データ・軽量インデックス・検索索引で一致し、現在値（${BILL_TOTAL}件）である`, () => {
  const bills = readJson("src/data/billVotes.json");
  // publicBills() と同じ条件（src/lib/billVotes.ts）。非公開扱いの議案は画面に出ない。
  const publicBills = bills.filter((b) => b.publicationStatus !== "rejected" && b.publicationStatus !== "error");
  const billIndex = readJson("src/data/billVotesIndex.json");
  const searchBills = readJson("src/data/searchIndex.json").filter((e) => e.type === "bill");

  assert.equal(
    bills.length,
    BILL_TOTAL,
    `議案総数が${BILL_TOTAL}件ではありません（${bills.length}件）。` +
      "1,178件以下へ戻す変更は許されません（Phase262で令和8年9月定例会の28件を審議結果PDFと照合済み）。" +
      "公式資料で新しい議案を確認して増やした場合のみ、このテストのBILL_TOTALと根拠コメントを更新してください。",
  );
  assert.equal(publicBills.length, BILL_TOTAL, `公開対象の議案が${BILL_TOTAL}件ではありません（${publicBills.length}件）`);
  assert.equal(billIndex.length, BILL_TOTAL, `billVotesIndex.jsonが${BILL_TOTAL}件ではありません（${billIndex.length}件）`);
  assert.equal(searchBills.length, BILL_TOTAL, `検索索引の議案エントリが${BILL_TOTAL}件ではありません（${searchBills.length}件）`);
  assert.equal(new Set(bills.map((b) => b.id)).size, bills.length, "billVotes.jsonにID重複があります");
});

check("議案の件数を画面へ出すファイルに、議案総数が固定値で直書きされていない（現在値・旧値とも）", () => {
  // 1177・1178・1206・1215 は旧値、1216 は現在値。いずれも直書きしてはならない（増えたときに画面ごとの数字がずれる）。
  const forbidden = [/1,?177/, /1,?178/, /1,?206/, /1,?215/, /1,?216/];
  for (const file of BILL_COUNT_DISPLAY_FILES) {
    const src = readSrc(file);
    for (const re of forbidden) {
      const hit = src.match(re);
      assert.ok(
        !hit,
        `${file} に議案総数「${hit?.[0]}」が直書きされています（billVotes.length 等でデータから算出してください）`,
      );
    }
  }
});

check("議案の件数を画面へ出す主要ページが、データからの算出（billVotes.length）を使っている", () => {
  for (const file of [
    // Phase294：トップページの件数は src/lib/homeSummary.ts がビルド時に算出する（HomePage.tsxはその結果を表示する）。
    "src/lib/homeSummary.ts",
    "src/pages/DashboardPage.tsx",
    // TASK-272：データ収録状況ページの件数は src/lib/dataStatusHeavy.ts がビルド時に算出する。
    "src/lib/dataStatusHeavy.ts",
    "src/pages/CouncilDocumentsArchivePage.tsx",
  ]) {
    assert.ok(
      /billVotes\.length/.test(readSrc(file)),
      `${file} が billVotes.length による自動算出を使っていません（件数を直書きしている可能性があります）`,
    );
  }
});

check("画面へ出るデータ注記（市長公約の関連議案）に、古い議案総数が残っていない", () => {
  // 注記は humanizeDataNote() を通して表示され、そのとき「Phase◯◯で確認」という
  // 当時を示す語が取り除かれる。そのため注記に裸の件数が残っていると、読み手には
  // 現在値として読めてしまう。ここでは件数を書かず「全件」と表現する。
  // なお src/data/updateHistory.json は「更新履歴＝当時の記録」であり、この検査の対象外。
  const src = readSrc("src/data/mayorPromises.json");
  assert.ok(!/全1,?177件/.test(src), "mayorPromises.jsonの注記に古い議案総数「全1,177件」が残っています");
  assert.ok(!/全1,?178件/.test(src), "mayorPromises.jsonの注記に議案総数が直書きされています（「全件」と書いてください）");
});

console.log(`\n${passCount}件成功`);
/** 西暦の年月を「令和8年9月」のような和暦表記にする（このファイル内だけで使う）。 */
function eraYearMonth(isoDate) {
  const [year, month] = isoDate.split("-").map(Number);
  const eraYear = year - 2018;
  // 令和1年は公式表記どおり「令和元年」。画面の文言と突き合わせるため同じ表記にそろえる。
  return `令和${eraYear === 1 ? "元" : eraYear}年${month}月`;
}

const coverageSource = readSrc("src/data/dataCoverage.ts");
const readScope = (key) => {
  const match = coverageSource.match(new RegExp(key + "[^]*?scope:[^]*?\"([^\"]+)\""));
  if (!match) throw new Error(key + " の収録範囲を読み取れません");
  return match[1];
};

check("画面に出す「議案・審議結果の収録範囲」が、実際に登録されている会期まで届いている", () => {
  const bills = readJson("src/data/billVotes.json");
  // 収録範囲の文言は「〜令和8年9月の会期分」のように会期（sessionIdの年月）で書いている。
  // 議決日で比べると、9月定例会の決算認定（10月5日議決）のように会期の翌月にまたがる議決で
  // 「10月まで届いていない」と誤判定するため、会期の年月で突き合わせる。
  const sessionMonths = bills
    .map((b) => b.sessionId?.match(/^\d{4}-\d{2}/)?.[0])
    .filter(Boolean)
    .sort();
  const latest = eraYearMonth(sessionMonths[sessionMonths.length - 1]);
  const oldest = eraYearMonth(sessionMonths[0]);
  const scope = readScope("billVotes:");
  assert.ok(scope.includes(latest), `議案の収録範囲が最新の会期（${latest}）まで届いていません: 「${scope}」`);
  assert.ok(scope.includes(oldest), `議案の収録範囲の開始（${oldest}）が実データと合っていません: 「${scope}」`);
});

check("「議案・議決結果」「会議録・一般質問」「財政指標」の収録範囲を別々に示している", () => {
  // 議決結果を取得しただけの会期を、会議録まで収録済みであるかのように見せないための検査。
  for (const key of ["generalQuestions:", "billVotes:", "financeIndicators:"]) {
    assert.ok(coverageSource.includes(key), `収録範囲に ${key} が定義されていません`);
  }
  const billScope = readScope("billVotes:");
  assert.ok(
    billScope.includes("議決結果"),
    `議案の収録範囲に、議決結果の範囲であることが書かれていません: 「${billScope}」`,
  );
  const questionScope = readScope("generalQuestions:");
  assert.ok(
    questionScope.includes("会議録"),
    `一般質問の収録範囲に、会議録の扱いが書かれていません: 「${questionScope}」`,
  );
});

check("画面に出す「財政指標の対象年度」が、実際に登録されている年度と一致する", () => {
  const years = readJson("src/data/archiveFiscalYears.json");
  const soundnessYear = [...years].filter((y) => y.finance?.soundness).sort((a, b) => b.fiscalYear - a.fiscalYear)[0];
  const ratioYear = [...years]
    .filter((y) => y.finance?.currentAccountRatioPercent != null || y.finance?.financialStrengthIndex != null)
    .sort((a, b) => b.fiscalYear - a.fiscalYear)[0];
  const label = (fy) => `令和${fy - 2018}年度決算`;

  const headlineMatch = coverageSource.match(/financeIndicators:[^]*?headline:[^]*?"([^"]+)"/);
  assert.ok(headlineMatch, "財政指標の対象年度を読み取れません");
  assert.equal(
    headlineMatch[1],
    label(soundnessYear.fiscalYear),
    "財政指標の対象年度が、健全化判断比率の最新年度と一致しません",
  );

  const scope = readScope("financeIndicators:");
  assert.ok(scope.includes(label(soundnessYear.fiscalYear)), "説明文に健全化判断比率の対象年度がありません");
  assert.ok(scope.includes(label(ratioYear.fiscalYear)), "説明文に財政力指数・経常収支比率の対象年度がありません");
});

console.log("すべてのテストが成功しました。");
