#!/usr/bin/env node
/**
 * Phase253：GitHub Actionsワークフローの「ブランチを増やさない」運用ルールを回帰テストする。
 *
 * 【背景（実ログで確認した事実）】
 * auto-update-dryrun.yml は差分検出時に「ブランチ作成 → commit → push → gh pr create」を
 * 行っていたが、リポジトリ設定でActionsによるPR作成が許可されていないため
 *   GraphQL: GitHub Actions is not permitted to create or approve pull requests (createPullRequest)
 * で必ず失敗し、pushだけが成功して誰も読まないブランチが毎日1本ずつ増えていた。
 * 設定はワークフローからは変更できないため、「設定が無効でもブランチが増えない」ことを
 * ワークフロー側の性質として固定し、ここで回帰テストする。
 *
 * 【このテストが守るルール】
 *  1. dry-runワークフローは、既定でブランチもcommitも作らない（明示的なopt-in時のみ作る）。
 *  2. ブランチを作るステップは、PR作成に失敗したときに自分が作ったブランチを後始末する。
 *     その削除は「リモートのHEADが、たった今pushしたSHAと一致する」場合に限る。
 *  3. どのワークフローも --force / -f でのpush、リモートブランチの一括削除を行わない。
 *  4. dry-runワークフローは main へ直接pushしない。
 *  5. 差分の有無にかかわらず、結果がジョブ要約とArtifactに残る（ブランチを読む必要がない）。
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const WORKFLOW_DIR = ".github/workflows";
const DRYRUN_WORKFLOW = "auto-update-dryrun.yml";
const OPT_IN_EXPRESSION = "vars.BOT_PULL_REQUESTS_ENABLED == 'true'";

let checks = 0;
let failures = 0;
function ok(label, condition) {
  checks++;
  if (!condition) {
    failures++;
    console.error(`  [FAIL] ${label}`);
  }
}

/**
 * ワークフローYAMLを「ステップ単位」に粗く分解する。
 * YAMLパーサを新たに依存に追加しないため、`      - name:` の行を区切りとして扱う
 * （このリポジトリのワークフローはすべてこのインデントで書かれている）。
 */
function splitSteps(text) {
  const lines = text.split(/\r?\n/);
  const steps = [];
  let current = null;
  for (const line of lines) {
    if (/^ {6}- name:/.test(line)) {
      if (current) steps.push(current);
      current = { name: line.replace(/^ {6}- name:\s*/, "").trim(), lines: [line] };
    } else if (current) {
      // 次のジョブ/トップレベルキーに入ったらステップの並びは終わり。
      if (/^ {0,4}\S/.test(line) && line.trim() !== "") {
        steps.push(current);
        current = null;
      } else {
        current.lines.push(line);
      }
    }
  }
  if (current) steps.push(current);
  return steps.map((s) => ({ ...s, body: s.lines.join("\n") }));
}

console.log("[test-workflow-branch-policy] 開始");

const workflowFiles = readdirSync(WORKFLOW_DIR).filter((f) => f.endsWith(".yml") || f.endsWith(".yaml"));
ok("ワークフローファイルが見つかる", workflowFiles.length > 0);

/* --- ルール3：全ワークフロー共通の禁止事項 --- */
for (const file of workflowFiles) {
  const text = readFileSync(join(WORKFLOW_DIR, file), "utf8");
  ok(`${file}: git push に --force を使っていない`, !/git push[^\n]*--force/.test(text));
  ok(`${file}: git push に -f を使っていない`, !/git push[^\n]*\s-f(\s|$)/.test(text));
  ok(
    `${file}: リモートブランチを一括削除していない`,
    !/ls-remote[\s\S]{0,200}?(xargs|while read)[\s\S]{0,200}?--delete/.test(text),
  );
  ok(`${file}: ブランチ削除は --delete のみ（refspec形式の :branch を使わない）`, !/git push\s+origin\s+:/.test(text));
}

/* --- ルール1（全ワークフロー共通）：ブランチを作る経路はすべてopt-in変数で保護されている --- */
for (const file of workflowFiles) {
  const text = readFileSync(join(WORKFLOW_DIR, file), "utf8");
  for (const step of splitSteps(text)) {
    const createsBranch = /git checkout -b|git push origin "\$BRANCH"/.test(step.body);
    if (!createsBranch) continue;
    ok(`${file}: ブランチ作成ステップ「${step.name}」がopt-in変数で保護されている`, step.body.includes(OPT_IN_EXPRESSION));
  }
  if (/git checkout -b/.test(text)) {
    // ブランチを作らない場合でも検出結果が失われないこと。
    // 書き方は2通りある：(a) PR無効時だけ動く通知ステップ、(b) PR設定に関係なく常にジョブ要約へ出す。
    const hasDisabledPathNotice = /BOT_PULL_REQUESTS_ENABLED != 'true'[\s\S]{0,1200}?GITHUB_STEP_SUMMARY/.test(text);
    const hasUnconditionalSummary = splitSteps(text).some(
      (s) => /GITHUB_STEP_SUMMARY/.test(s.body) && !s.body.includes(OPT_IN_EXPRESSION),
    );
    ok(`${file}: ブランチを作らない場合でも検出結果がジョブ要約に残る`, hasDisabledPathNotice || hasUnconditionalSummary);
  }
}

/* --- dry-runワークフロー個別 --- */
const dryrunPath = join(WORKFLOW_DIR, DRYRUN_WORKFLOW);
const dryrunText = readFileSync(dryrunPath, "utf8");
const dryrunSteps = splitSteps(dryrunText);
ok(`${DRYRUN_WORKFLOW}: ステップを分解できる`, dryrunSteps.length > 5);

/* ルール4：mainへ直接pushしない */
ok(
  `${DRYRUN_WORKFLOW}: main へ直接pushしない`,
  !/git push\s+origin\s+HEAD:main/.test(dryrunText) && !/git push\s+origin\s+main/.test(dryrunText),
);

/* ルール1：ブランチを作る・pushするステップは必ずopt-inで保護されている
 * 2026-12-07：記録PRは固定ブランチ（bot/auto-update-dryrun）へ集約し、ブランチ・PRの操作は
 * 共通の apply-data-pr.sh に任せる（以前は実行ごとに日時つきブランチを作り、PRが毎日増えていた）。 */
ok(
  `${DRYRUN_WORKFLOW}: 記録PRのブランチ名は固定（日時つきブランチを毎回作らない）`,
  /^ {2}BOT_BRANCH:\s*bot\/auto-update-dryrun\s*$/m.test(dryrunText) && !/bot\/auto-update-dryrun-\$\(date/.test(dryrunText),
);
const branchCreatingSteps = dryrunSteps.filter((s) =>
  /apply-data-pr\.sh|git checkout -b|git push origin "\$BRANCH"/.test(s.lines.filter((l) => !/^\s*#/.test(l)).join("\n")),
);
ok(`${DRYRUN_WORKFLOW}: ブランチを作るステップは1つだけ`, branchCreatingSteps.length === 1);
for (const step of branchCreatingSteps) {
  ok(
    `${DRYRUN_WORKFLOW}: ブランチ作成ステップ「${step.name}」がopt-in変数で保護されている`,
    step.body.includes(OPT_IN_EXPRESSION),
  );
  ok(`${DRYRUN_WORKFLOW}: ブランチ作成は共通の apply-data-pr.sh で行う`, /bash scripts\/auto-update\/bot-pr\/apply-data-pr\.sh/.test(step.body));
  ok(`${DRYRUN_WORKFLOW}: PRに含めてよいのは reports/auto-update だけ`, /ALLOWED_PATHS:\s*reports\/auto-update\s*$/m.test(step.body));
}
ok(
  `${DRYRUN_WORKFLOW}: 日時の項目だけが変わった実行ではPRを作らない（実質的な変化の判定を使う）`,
  /dryrun-substance\.mjs/.test(dryrunText) &&
    /open-pr:[\s\S]*?^ {4}if:.*needs\.dryrun\.outputs\.substantive == 'true'/m.test(dryrunText),
);
/* ルール2：PR作成に失敗したら、自分がpushしたブランチをSHA一致確認のうえ削除する（apply-data-pr.sh） */
{
  const applyText = readFileSync("scripts/auto-update/bot-pr/apply-data-pr.sh", "utf8");
  ok("apply-data-pr.sh: PR作成失敗時にpushしたSHAを記録している", /PUSHED_SHA=/.test(applyText) && /REMOTE_SHA=/.test(applyText));
  ok(
    "apply-data-pr.sh: リモートSHAが一致する場合だけブランチを削除する",
    /if\s+\[\s+"\$REMOTE_SHA"\s+=\s+"\$PUSHED_SHA"\s+\][\s\S]{0,200}?git push origin --delete/.test(applyText),
  );
  ok("apply-data-pr.sh: SHAが一致しない場合は削除せず警告する", /else[\s\S]{0,300}?::warning::[\s\S]{0,200}?削除しませんでした/.test(applyText));
  ok("apply-data-pr.sh: push先は bot/ で始まるブランチだけ", /case "\$BOT_BRANCH" in\s*\n\s*bot\/\*\)/.test(applyText));
}
/* 実質的な変化の判定（dryrun-substance.mjs）の動作 */
{
  const { compareReports } = await import("./auto-update/bot-pr/dryrun-substance.mjs");
  const base = {
    target: "finance",
    startedAt: "2026-12-04T00:00:00Z",
    overallLevel: "YELLOW",
    summary: { green: 1, yellow: 1 },
    entries: [
      { sourceUrl: "a", level: "GREEN", lastCheckedAt: "2026-12-04T00:00:00Z" },
      { sourceUrl: "b", level: "YELLOW", lastCheckedAt: "2026-12-04T00:00:00Z" },
    ],
  };
  const sameButLater = {
    ...base,
    startedAt: "2026-12-06T00:00:00Z",
    entries: [...base.entries].reverse().map((e) => ({ ...e, lastCheckedAt: "2026-12-06T00:00:00Z" })),
  };
  const levelChanged = { ...base, entries: [base.entries[0], { ...base.entries[1], level: "RED" }] };
  const prev = new Map([["finance", base]]);
  ok("dryrun-substance: 日時の項目と並び順だけの違いは変化なし", compareReports([{ target: "finance", report: sameButLater }], prev).substantive === false);
  ok("dryrun-substance: 判定（level）が変われば変化あり", compareReports([{ target: "finance", report: levelChanged }], prev).substantive === true);
  ok("dryrun-substance: 比較元に記録が無いtargetは変化あり", compareReports([{ target: "bills", report: base }], prev).substantive === true);
}

/* opt-in変数が未設定なら、ブランチを作る経路が存在しないこと */
const unguardedBranchSteps = dryrunSteps.filter(
  (s) => /git checkout -b|git push origin "\$BRANCH"/.test(s.body) && !s.body.includes(OPT_IN_EXPRESSION),
);
ok(`${DRYRUN_WORKFLOW}: opt-inで保護されていないブランチ作成が存在しない`, unguardedBranchSteps.length === 0);

/* ルール5：差分の有無にかかわらず結果が残る */
ok(
  `${DRYRUN_WORKFLOW}: 差分ありの結果をジョブ要約へ出す`,
  dryrunSteps.some((s) => /steps\.diff\.outputs\.changed == 'true'/.test(s.body) && /GITHUB_STEP_SUMMARY/.test(s.body)),
);
ok(
  `${DRYRUN_WORKFLOW}: 差分なしの場合もジョブ要約へ記録する`,
  dryrunSteps.some((s) => /steps\.diff\.outputs\.changed != 'true'/.test(s.body) && /GITHUB_STEP_SUMMARY/.test(s.body)),
);
ok(
  `${DRYRUN_WORKFLOW}: レポートを常にArtifactとして保存する（if: always()）`,
  dryrunSteps.some((s) => /upload-artifact/.test(s.body) && /if:\s*always\(\)/.test(s.body)),
);

/* --- Phase259：ワークフローファイルがGitHubに読める形であること ---
 *
 * 【背景（実ログで確定した事実）】
 * Phase253の編集で、1行形式の `run: echo "... dry-run: レポート..."` を書いてしまった。
 * YAMLのプレーンスカラーは「コロン＋空白」を含められないため、この1行でファイル全体が
 * 解析不能になり、GitHubはワークフロー名を読めず（実行一覧の名前がファイルパスになる）、
 * scheduleは一切起動せず、mainへpushするたびに0秒・ジョブ0件の失敗runだけが記録されていた。
 * 実行ログ上は「何も動いていない」ので原因が見えにくい。形の段階で止める。
 *
 * YAMLパーサを依存に追加せず、この壊れ方（1行スカラー内のコロン＋空白）だけを検出する。
 * 複数行にしたい場合はブロックスカラー（`run: |`）を使うこと。
 */
const PLAIN_SCALAR_KEYS = ["run", "name", "if"];
for (const file of workflowFiles) {
  const text = readFileSync(join(WORKFLOW_DIR, file), "utf8");
  const offenders = [];
  for (const [i, line] of text.split(/\r?\n/).entries()) {
    const m = line.match(/^\s*(?:- )?(run|name|if):\s+(.*)$/);
    if (!m) continue;
    const [, key, rawValue] = m;
    if (!PLAIN_SCALAR_KEYS.includes(key)) continue;
    const value = rawValue.trim();
    // ブロックスカラー（| や >）と、値全体が引用符で囲まれている場合は対象外。
    if (/^[|>]/.test(value)) continue;
    if (/^"(?:[^"\\]|\\.)*"$/.test(value) || /^'(?:[^']|'')*'$/.test(value)) continue;
    if (value.includes(": ")) offenders.push(`${i + 1}行目: ${key}: ${value.slice(0, 60)}`);
  }
  ok(
    `${file}: 1行で書いたスカラーに「コロン＋空白」が無い（YAMLが解析不能になる書き方をしていない）${
      offenders.length ? ` — ${offenders.join(" / ")}` : ""
    }`,
    offenders.length === 0,
  );
}

/* ワークフロー名が読める形で定義されていること（GitHub上で名前がファイルパスに退化しない）。 */
for (const file of workflowFiles) {
  const text = readFileSync(join(WORKFLOW_DIR, file), "utf8");
  ok(`${file}: トップレベルに name: が定義されている`, /^name:\s*\S/m.test(text));
}

/* --- Phase271：dry-runワークフローの最小権限 ---
 * dry-run本体はブランチもcommitも作らないため、書き込み権限は不要。
 * 書き込み権限（contents: write / pull-requests: write）は、opt-in変数で保護された
 * PR作成専用ジョブ（open-pr）にだけ与える。
 */
{
  const lines = dryrunText.split(/\r?\n/);
  const jobsLine = lines.findIndex((l) => /^jobs:\s*$/.test(l));
  const topLevel = lines.slice(0, jobsLine).join("\n");
  ok(`${DRYRUN_WORKFLOW}: ワークフロー全体の既定権限は contents: read`, /^permissions:\s*\n\s+contents:\s*read\s*$/m.test(topLevel));
  ok(`${DRYRUN_WORKFLOW}: ワークフロー全体の既定権限に write が無い`, !/^permissions:[\s\S]*?:\s*write/m.test(topLevel.replace(/#.*$/gm, "")));

  // ジョブ単位に分解（2スペースのインデントの「名前:」行が各ジョブの始まり）。
  const jobs = {};
  let currentJob = null;
  for (const line of lines.slice(jobsLine + 1)) {
    const m = line.match(/^ {2}([A-Za-z0-9_-]+):\s*$/);
    if (m) {
      currentJob = m[1];
      jobs[currentJob] = [];
    } else if (currentJob) {
      jobs[currentJob].push(line);
    }
  }
  const jobText = (name) => (jobs[name] ?? []).filter((l) => !/^\s*#/.test(l)).join("\n");
  ok(`${DRYRUN_WORKFLOW}: dryrunジョブがある`, "dryrun" in jobs);
  ok(`${DRYRUN_WORKFLOW}: dryrunジョブに write 権限が無い`, !/:\s*write\b/.test(jobText("dryrun")));
  ok(`${DRYRUN_WORKFLOW}: dryrunジョブでブランチを作らない`, !/git checkout -b|git push/.test(jobText("dryrun")));
  for (const [name] of Object.entries(jobs)) {
    const text = jobText(name);
    if (!/:\s*write\b/.test(text)) continue;
    ok(
      `${DRYRUN_WORKFLOW}: write権限を持つジョブ「${name}」は、ジョブ単位でopt-in変数により保護されている`,
      new RegExp(`^ {4}if:.*${OPT_IN_EXPRESSION.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "m").test(text),
    );
  }
}

/* 会議録公開監視（Phase252）が日次ワークフローへ組み込まれていること */
const dailyText = readFileSync(join(WORKFLOW_DIR, "update-council-documents.yml"), "utf8");
ok(
  "update-council-documents.yml: 会議録公開監視を実行している",
  dailyText.includes("scripts/check-question-transcript-publication.mjs"),
);
ok(
  "update-council-documents.yml: 監視が失敗してもワークフローを止めない",
  /check-question-transcript-publication\.mjs[\s\S]{0,200}?continue-on-error:\s*true/.test(dailyText),
);

/* --- Phase300/306：自動PRの安全性（自動承認・自動マージ禁止、最小権限、インジェクション対策） --- */
const stripComments = (text) =>
  text
    .split(/\r?\n/)
    .filter((l) => !/^\s*#/.test(l))
    .join("\n");

/** トップレベル（jobs: より前）と、ジョブごとの本文（コメント行を除く）に分ける。 */
function splitJobs(text) {
  const lines = text.split(/\r?\n/);
  const jobsLine = lines.findIndex((l) => /^jobs:\s*$/.test(l));
  const topLevel = stripComments(lines.slice(0, jobsLine).join("\n"));
  const jobs = {};
  let currentJob = null;
  for (const line of lines.slice(jobsLine + 1)) {
    const m = line.match(/^ {2}([A-Za-z0-9_-]+):\s*$/);
    if (m) {
      currentJob = m[1];
      jobs[currentJob] = [];
    } else if (currentJob) {
      jobs[currentJob].push(line);
    }
  }
  const jobTexts = Object.fromEntries(Object.entries(jobs).map(([k, v]) => [k, stripComments(v.join("\n"))]));
  return { topLevel, jobs: jobTexts };
}

for (const file of workflowFiles) {
  const text = readFileSync(join(WORKFLOW_DIR, file), "utf8");
  const code = stripComments(text);
  ok(`${file}: pull_request_target を使っていない（forkのコードを書き込み権限付きで実行しない）`, !/pull_request_target/.test(code));
  ok(`${file}: PRを自動マージしない（gh pr merge / --auto を使わない）`, !/gh pr merge|gh\s+pr\s+[^\n]*--auto\b|enable-?auto-?merge/i.test(code));
  ok(`${file}: PRを自動承認しない（gh pr review を使わない）`, !/gh pr review|reviews.*APPROVE/i.test(code));
  ok(`${file}: ワークフロー全体に write-all / permissions: write を与えていない`, !/permissions:\s*write-all/.test(code));

  // スクリプトインジェクション対策：run: の本文へ、利用者が入力できる値を ${{ }} で直接展開しない。
  const offenders = [];
  for (const step of splitSteps(text)) {
    const runIndex = step.lines.findIndex((l) => /^\s+run:/.test(l));
    if (runIndex === -1) continue;
    // run: 以降で、同じ深さの次のキー（env: 等）が来るまでを run の本文とみなす。
    const runIndent = step.lines[runIndex].match(/^(\s*)/)[1].length;
    const runLines = [step.lines[runIndex]];
    for (const l of step.lines.slice(runIndex + 1)) {
      if (l.trim() !== "" && l.match(/^(\s*)/)[1].length <= runIndent) break;
      runLines.push(l);
    }
    const runText = runLines.join("\n");
    if (/\$\{\{\s*(github\.event\.(inputs|pull_request|issue|comment|head_commit|review)|inputs\.|github\.head_ref)/.test(runText)) {
      offenders.push(step.name);
    }
  }
  ok(
    `${file}: 利用者入力・イベント本文を run: へ直接展開していない（env経由で渡す）${offenders.length ? ` — ${offenders.join(" / ")}` : ""}`,
    offenders.length === 0,
  );
}

/* sync-council-data.yml：自動PRの最小権限・重複防止・CI起動 */
{
  const file = "sync-council-data.yml";
  const text = readFileSync(join(WORKFLOW_DIR, file), "utf8");
  const { topLevel, jobs } = splitJobs(text);
  ok(`${file}: ワークフロー全体の既定権限は contents: read`, /^permissions:\s*\n\s+contents:\s*read\s*$/m.test(topLevel));
  ok(`${file}: ワークフロー全体の既定権限に write が無い`, !/:\s*write\b/.test(topLevel));
  ok(`${file}: 巡回ジョブ（sync）がある`, "sync" in jobs);
  ok(`${file}: 巡回ジョブに write 権限が無い`, !/:\s*write\b/.test(jobs.sync ?? ""));
  ok(`${file}: 巡回ジョブはトークンを.git/configへ残さない`, /persist-credentials:\s*false/.test(jobs.sync ?? ""));
  ok(`${file}: 巡回ジョブでブランチ作成・pushをしない`, !/git checkout -b|git push/.test(jobs.sync ?? ""));
  for (const [name, body] of Object.entries(jobs)) {
    if (!/:\s*write\b/.test(body)) continue;
    ok(
      `${file}: write権限を持つジョブ「${name}」は、ジョブ単位でopt-in変数により保護されている`,
      new RegExp(`^ {4}if:.*${OPT_IN_EXPRESSION.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "m").test(body),
    );
    ok(`${file}: write権限を持つジョブ「${name}」は依存パッケージ（npm ci）を実行しない`, !/npm ci|npm install/.test(body));
  }
  const openPr = jobs["open-pr"] ?? "";
  ok(`${file}: PR作成専用ジョブ（open-pr）がある`, openPr.length > 0);
  ok(`${file}: 自動PRのブランチ名は固定（日時付きブランチを毎回作らない）`, /BOT_BRANCH:\s*bot\/sync-council-data\s*$/m.test(text) && !/bot\/sync-council-data-\$\(date/.test(text));
  ok(`${file}: 既存の自動PRがあれば作り直さず本文を更新する（gh pr edit）`, /gh pr list[\s\S]{0,300}?--state open/.test(openPr) && /gh pr edit/.test(openPr));
  ok(`${file}: forkからの同名ブランチPRを対象にしない（isCrossRepository == false）`, /isCrossRepository == false/.test(openPr) && /isCrossRepository == false/.test(jobs.sync ?? ""));
  ok(`${file}: PR作成・更新後に必須チェック（checks・workflow-lint）を workflow_dispatch で起動する（dispatch-required-checks.sh）`, /bash scripts\/auto-update\/bot-pr\/dispatch-required-checks\.sh/.test(openPr));
  ok(`${file}: workflow_dispatch に必要な actions: write は open-pr ジョブにだけ与える`, /actions:\s*write/.test(openPr) && !/actions:\s*write/.test(jobs.sync ?? ""));
  ok(`${file}: 検証（npm run check）を通過した後にだけPR用データを渡す`, /npm run check/.test(jobs.sync ?? "") && /needs:\s*sync/.test(openPr));
  ok(`${file}: PR用データは許可したファイル以外を拒否する`, /想定外のファイル/.test(openPr));
  ok(`${file}: 自動PRの作成履歴をArtifactへ保存する`, /bot-pr-history-/.test(openPr) && /record-history\.mjs/.test(openPr));
  ok(`${file}: 巡回スクリプトの異常終了を tee で握りつぶさない（pipefail）`, /set -o pipefail[\s\S]{0,300}?sync-council-data\.mjs[^\n]*\| tee/.test(jobs.sync ?? ""));
}

/* pr-checks.yml：PR上の検証（人のPRは pull_request、botのPRは workflow_dispatch） */
{
  const file = "pr-checks.yml";
  const text = readFileSync(join(WORKFLOW_DIR, file), "utf8");
  const code = stripComments(text);
  ok(`${file}: pull_request と workflow_dispatch で起動できる`, /^\s{2}pull_request:/m.test(code) && /^\s{2}workflow_dispatch:/m.test(code));
  ok(`${file}: write 権限を持たない`, !/:\s*write\b/.test(code));
  ok(`${file}: Secrets を使わない`, !/secrets\./.test(code));
  for (const cmd of ["npm run validate:data", "npm run typecheck", "npm run lint", "npm test", "npm run build"]) {
    ok(`${file}: ${cmd} を実行する`, code.includes(cmd));
  }
}

/* workflow-lint.yml：actionlint と ShellCheck を固定版・SHA-256照合つきで実行する */
{
  const file = "workflow-lint.yml";
  const text = readFileSync(join(WORKFLOW_DIR, file), "utf8");
  const code = stripComments(text);
  ok(`${file}: pull_request と workflow_dispatch で起動できる`, /^\s{2}pull_request:/m.test(code) && /^\s{2}workflow_dispatch:/m.test(code));
  ok(`${file}: write 権限を持たない`, !/:\s*write\b/.test(code));
  ok(`${file}: Secrets を使わない`, !/secrets\./.test(code));
  ok(`${file}: checkout で認証情報を残さない`, /persist-credentials:\s*false/.test(code));
  for (const [tool, repo] of [["ACTIONLINT", "rhysd/actionlint"], ["SHELLCHECK", "koalaman/shellcheck"]]) {
    ok(`${file}: ${tool} のバージョンを固定している`, new RegExp(`${tool}_VERSION:\\s*"\\d+\\.\\d+\\.\\d+"`).test(code));
    ok(`${file}: ${tool} の SHA-256 を固定している`, new RegExp(`${tool}_SHA256:\\s*"[0-9a-f]{64}"`).test(code));
    ok(`${file}: ${tool} を公式の GitHub Releases から取得する`, code.includes(`https://github.com/${repo}/releases/download/`));
  }
  ok(`${file}: ダウンロードした配布物を sha256sum -c で照合する`, (code.match(/sha256sum -c -/g) ?? []).length === 2);
  ok(`${file}: 照合前に set -euo pipefail で失敗を止める`, /set -euo pipefail[\s\S]*?sha256sum -c -/.test(code));
  ok(`${file}: actionlint を実行する`, /^\s*run:\s*actionlint\b/m.test(code));
  ok(
    `${file}: 失敗にする ShellCheck の基準（ジョブ全体）を warning より緩めていない`,
    /^\s{6}SHELLCHECK_OPTS:\s*"--severity=(warning|error)"/m.test(code),
  );
  {
    const blocking = splitSteps(text).find((s) => /actionlint \(all workflows/.test(s.name));
    ok(`${file}: 失敗にする actionlint のステップがある`, Boolean(blocking));
    ok(
      `${file}: 失敗にする actionlint のステップは continue-on-error・|| で失敗を握りつぶさない`,
      Boolean(blocking) && !/continue-on-error/.test(blocking.body) && !/\|\|/.test(blocking.body),
    );
  }
  ok(`${file}: リポジトリ内の *.sh を ShellCheck で検査する`, /git ls-files '\*\.sh'[\s\S]*?shellcheck "\$\{files\[@\]\}"/.test(code));
  ok(`${file}: インストール先は一時ディレクトリで、sudo を使わない`, code.includes("$RUNNER_TEMP/lint-tools") && !/\bsudo\b/.test(code));
}

console.log(`[test-workflow-branch-policy] ${checks} checks, ${failures} failures`);
if (failures > 0) process.exit(1);
