import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { toPublicData } from "../src/lib/publicNote.ts";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, "..");

// 公開する検索インデックスには内部調査記録（再確認ログ・BLOCKED・UNR・Phase・TASK）を含めない（Phase108〜110）。
function readJson(relPath) {
  return toPublicData(JSON.parse(readFileSync(join(root, relPath), "utf8")));
}

function truncate(text, max) {
  if (!text) return "";
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/**
 * 日付を検索インデックス用に整形する。precisionがday未満の場合は「ごろ」を付け、
 * 日付そのものが確定した事実ではないことを明示する（src/lib/archiveMayors.ts の
 * formatArchiveDateWithPrecision と同じ方針。このスクリプトはビルド時のプレーンJSで
 * TypeScriptを直接importできないため、同等のロジックをここに複製している）。
 */
function formatDateWithPrecisionForIndex(date, precision) {
  if (date === null || date === undefined) return "現在";
  if (precision === undefined || precision === "day") return date;
  return `${date}ごろ（${precision === "month" ? "月まで確認・日は未確定" : "年のみ確認・月日は未確定"}）`;
}

const entries = [];

// --- members ---
const members = readJson("src/data/members.json");
const factions = readJson("src/data/factions.json");
const factionName = (id) => factions.find((f) => f.id === id)?.name ?? "";

for (const m of members) {
  entries.push({
    id: `member-${m.id}`,
    type: "member",
    title: m.name,
    description: [factionName(m.factionId), ...(m.committees ?? [])].filter(Boolean).join("／"),
    url: `/members/${m.id}`,
    // 議員ページのtitleは氏名だけなので、「議員」で検索したときにも現職議員が見つかるようにする。
    // Phase199：「市議」（市議会議員の一般的な略称）でも見つかるよう見出し語に加える。
    // 表記ゆれ辞書での相互展開は行わない（「市議」は「市議会」の一部にも含まれてしまい、
    // 「市議会議員」の検索に「市議会」だけの資料が混ざるため）。
    keywords: ["市議会議員", "市議", "議員", "現職議員", m.nameKana, factionName(m.factionId), ...(m.committees ?? []), m.district].filter(
      Boolean,
    ),
    content: [m.profile, ...(m.sns ?? []).map((s) => s.platform)].filter(Boolean).join(" "),
    sourceId: m.id,
  });
}

// --- archive: former members ---
// archiveMemberProfiles.jsonは現職・元議員の両方を収録する（Phase35で現職分を追加）。
// legacyMemberId（現職）が設定されたプロフィールは、ここでは元議員として索引化しない
// （現職議員が検索結果で「元議員」と誤表示されるのを防ぐ）。
try {
  const archiveMemberProfiles = readJson("src/data/archiveMemberProfiles.json").filter((p) => !p.legacyMemberId);
  // Phase309：archiveMemberProfiles.json には読み（nameKana）が無いため、IDで対応するformerMembers.jsonの読みを使う
  // （ひらがなの読みでも元議員を検索できるようにする。氏名の文字列一致では対応付けない）。
  const formerMemberKanaById = new Map(readJson("src/data/formerMembers.json").map((fm) => [fm.id, fm.nameKana]));
  for (const p of archiveMemberProfiles) {
    const nameKana = p.nameKana ?? (p.legacyFormerMemberId ? formerMemberKanaById.get(p.legacyFormerMemberId) : undefined);
    entries.push({
      id: `former-member-${p.id}`,
      type: "former-member",
      title: `${p.name}（元議員）`,
      description: "現職ではない過去の延岡市議会議員。公式資料で確認できた在職・活動の記録を掲載しています。",
      url: `/members/former/${p.slug}`,
      keywords: [nameKana, p.name, ...(p.alternateNames ?? []), "元議員", "過去の議員"].filter(Boolean),
      content: p.notes ?? "",
      date: p.lastVerifiedAt,
      sourceId: p.id,
    });
  }
} catch {
  // データがない場合はスキップ
}

// --- archive: mayors（延岡市政アーカイブ：歴代市長） ---
try {
  const archiveMayors = readJson("src/data/archiveMayors.json");
  const archiveMayorTerms = readJson("src/data/archiveMayorTerms.json");
  for (const m of archiveMayors) {
    const terms = archiveMayorTerms
      .filter((t) => t.mayorId === m.id)
      .sort((a, b) => a.termStart.localeCompare(b.termStart));
    const tenure = terms
      .map(
        (t) =>
          `${formatDateWithPrecisionForIndex(t.termStart, t.termStartPrecision)}〜${formatDateWithPrecisionForIndex(t.termEnd, t.termEndPrecision)}`,
      )
      .join("、");
    const fiscalYearsInvolved = [
      ...new Set(
        terms.flatMap((t) => {
          const startYear = Number.parseInt(t.termStart.slice(0, 4), 10);
          const endYear = t.termEnd ? Number.parseInt(t.termEnd.slice(0, 4), 10) : new Date().getFullYear();
          const years = [];
          for (let y = startYear; y <= endYear; y++) years.push(y);
          return years;
        }),
      ),
    ];
    // 全任期が職務代理（acting/temporaryActing）のみの人物は、公選の元市長と混同しないよう表記を分ける。
    const isActingOnly = terms.length > 0 && terms.every((t) => t.mayorRole === "acting" || t.mayorRole === "temporaryActing");
    const roleLabel = m.isCurrentMayor ? "現市長" : isActingOnly ? "元市長職務代理者" : "元市長";
    entries.push({
      id: `mayor-${m.id}`,
      type: "mayor",
      title: `${m.name}（${roleLabel}）`,
      description: tenure ? `在任期間：${tenure}` : "任期は確認中です。",
      url: `/mayors/${m.slug}`,
      keywords: [
        m.nameKana,
        ...(m.alternateNames ?? []),
        isActingOnly ? "市長職務代理者" : "市長",
        roleLabel,
        ...fiscalYearsInvolved.map((y) => `${y}年度`),
      ].filter(Boolean),
      content: [m.profile, m.manifestoSummary].filter(Boolean).join(" "),
      date: m.lastVerifiedAt,
      sourceId: m.id,
    });
  }
} catch {
  // データがない場合はスキップ
}

// --- archive: policies ---
// AI生成コンテンツ（aiAnalysis）は、公式資料（summary/sourceOriginalText）と混同しないよう
// content/description/keywordsには一切含めない（検索インデックスをAI生成文で汚染しない）。
try {
  const archivePolicies = readJson("src/data/archivePolicies.json");
  const archivePolicyCategories = readJson("src/data/archivePolicyCategories.json");
  const archivePolicyQuestionRelations = readJson("src/data/archivePolicyQuestionRelations.json");
  const archiveMayors = readJson("src/data/archiveMayors.json");
  const formerMembers = readJson("src/data/formerMembers.json");
  const generalQuestionsForPolicies = readJson("src/data/generalQuestions.json");

  const categoryLabel = (id) => archivePolicyCategories.find((c) => c.id === id)?.label ?? "";
  const questionTitle = (id) => generalQuestionsForPolicies.find((q) => q.id === id)?.title ?? "";

  const POLICY_OWNER_TYPE_LABELS = {
    mayor: "市長",
    member: "議員",
    formerMember: "元議員",
    faction: "会派",
    city: "市",
  };
  const POLICY_SOURCE_TYPE_LABELS = {
    electionManifesto: "選挙公約",
    policyDocument: "政策文書",
    councilQuestion: "一般質問",
    mayorPolicySpeech: "市長施政方針",
    budgetDocument: "予算資料",
    settlementDocument: "決算資料",
    comprehensivePlan: "総合計画",
    ordinance: "条例",
    bill: "議案",
    officialStatement: "公式発表",
    otherOfficialSource: "その他公式資料",
  };

  function policyOwnerName(p) {
    if (p.ownerType === "city") return "延岡市";
    if (!p.ownerId) return "";
    if (p.ownerType === "mayor") return archiveMayors.find((m) => m.id === p.ownerId)?.name ?? "";
    if (p.ownerType === "member") return members.find((m) => m.id === p.ownerId)?.name ?? "";
    if (p.ownerType === "formerMember") return formerMembers.find((m) => m.id === p.ownerId)?.name ?? "";
    if (p.ownerType === "faction") return factionName(p.ownerId);
    return "";
  }

  for (const p of archivePolicies) {
    const relatedQuestionIds = [
      ...new Set([
        ...(p.relatedQuestionIds ?? []),
        ...archivePolicyQuestionRelations.filter((r) => r.policyId === p.id).map((r) => r.questionId),
      ]),
    ];
    const relatedQuestionTitles = relatedQuestionIds.map(questionTitle).filter(Boolean);
    const announcedYear = p.announcedDate ? p.announcedDate.slice(0, 4) : undefined;

    entries.push({
      id: `policy-${p.id}`,
      type: "policy",
      title: p.title,
      description: p.summary,
      url: `/policies/${p.slug}`,
      keywords: [
        policyOwnerName(p),
        POLICY_OWNER_TYPE_LABELS[p.ownerType],
        ...(p.categoryIds ?? []).map(categoryLabel),
        POLICY_SOURCE_TYPE_LABELS[p.sourceType],
        announcedYear ? `${announcedYear}年度` : undefined,
        ...(p.relatedFiscalYears ?? []).map((y) => `${y}年度`),
        ...relatedQuestionTitles,
      ].filter(Boolean),
      // 公式資料（要約・原文）のみを全文検索対象にする。AI生成の要約・分類はここに含めない。
      content: [p.summary, p.sourceOriginalText].filter(Boolean).join(" "),
      date: p.announcedDate ?? p.lastVerifiedAt,
      sourceId: p.id,
      fiscalYear: announcedYear ? Number(announcedYear) : (p.relatedFiscalYears ?? [])[0],
      verificationStatus: p.sourceRefs[0]?.verificationStatus,
    });
  }
} catch {
  // データがない場合はスキップ
}

// --- archive: council documents（議案・条例・請願・陳情アーカイブ、フェーズ7） ---
// AI生成情報はこの文書アーカイブにはまだ存在しないが、将来追加された場合も公式原文
// （title/summary）と混同しないよう、AI由来のフィールドはcontent/keywordsに含めない方針を踏襲する。
try {
  const archiveCouncilDocuments = readJson("src/data/archiveCouncilDocuments.json");
  const councilSessionsForDocs = readJson("src/data/councilSessions.json");
  const archivePoliciesForDocs = readJson("src/data/archivePolicies.json");
  const archivePolicyCategoriesForDocs = readJson("src/data/archivePolicyCategories.json");

  const DOCUMENT_TYPE_LABELS = { bill: "議案", ordinance: "条例", petition: "請願", request: "陳情" };
  const DOCUMENT_BASE_PATHS = { bill: "/bills", ordinance: "/ordinances", petition: "/petitions", request: "/requests" };
  const PROPOSER_TYPE_LABELS_FOR_DOCS = { mayor: "市長提出", member: "議員提出", committee: "委員会提出", other: "その他" };
  const PETITION_OUTCOME_LABELS = {
    submitted: "提出",
    accepted: "受理",
    referred: "委員会付託",
    continuedReview: "継続審査",
    adopted: "採択",
    partiallyAdopted: "一部採択",
    rejected: "不採択",
    withdrawn: "取下げ",
    unresolved: "審議未了",
    sourceUnavailable: "資料未確認",
  };
  const sessionTitleFor = (id) => councilSessionsForDocs.find((s) => s.id === id)?.title ?? id;
  const policyCategoryLabel = (id) => archivePolicyCategoriesForDocs.find((c) => c.id === id)?.label ?? "";
  const archiveAiCategoryCandidatesForDocs = readJson("src/data/archiveAiCategoryCandidates.json");

  for (const d of archiveCouncilDocuments) {
    const relatedPolicies = (d.relatedPolicyIds ?? [])
      .map((id) => archivePoliciesForDocs.find((p) => p.id === id))
      .filter(Boolean);
    const relatedPolicyThemes = relatedPolicies.flatMap((p) => (p.categoryIds ?? []).map(policyCategoryLabel));
    // ルールベース分類候補（外部AI API不使用）のみをaiCandidateKeywordsへ入れる。公式keywordsとは分離する。
    const aiCandidateKeywords = archiveAiCategoryCandidatesForDocs
      .filter((c) => c.sourceEntityType === d.documentType && c.sourceEntityId === d.id)
      .map((c) => policyCategoryLabel(c.categoryId))
      .filter(Boolean);

    entries.push({
      id: `council-document-${d.id}`,
      type: "council-document",
      title: d.title,
      description: d.summary,
      url: `${DOCUMENT_BASE_PATHS[d.documentType]}/${d.slug}`,
      keywords: [
        DOCUMENT_TYPE_LABELS[d.documentType],
        d.number,
        `${d.fiscalYear}年度`,
        d.sessionId ? sessionTitleFor(d.sessionId) : undefined,
        d.proposerType ? PROPOSER_TYPE_LABELS_FOR_DOCS[d.proposerType] : undefined,
        d.result ? (PETITION_OUTCOME_LABELS[d.result] ?? d.result) : undefined,
        ...relatedPolicies.map((p) => p.title),
        ...relatedPolicyThemes,
      ].filter(Boolean),
      // 公式資料（title/summary）のみを全文検索対象にする。
      content: [d.title, d.summary].filter(Boolean).join(" "),
      date: d.decisionDate ?? d.submittedDate,
      sourceId: d.id,
      fiscalYear: d.fiscalYear,
      verificationStatus: d.verificationStatus,
      aiCandidateKeywords: aiCandidateKeywords.length > 0 ? aiCandidateKeywords : undefined,
    });
  }
} catch {
  // データがない場合はスキップ
}

// --- mayor ---
const mayor = readJson("src/data/mayor.json");
// 資産公開は /mayor 内のセクション（専用URLを持たない）ため、mayor-main の索引へ含める。
// 件数・見出しはデータから組み立て、ここへ直書きしない。
let assetDisclosureKeywords = [];
let assetDisclosureContent = "";
try {
  const assetDisclosures = readJson("src/data/mayorAssetDisclosures.json");
  assetDisclosureKeywords = [
    "資産公開",
    "市長の資産などの公開",
    "資産報告書",
    ...(assetDisclosures.reportTypes ?? []).map((t) => t.name),
  ];
  assetDisclosureContent = [
    assetDisclosures.legalBasis,
    assetDisclosures.overview,
    ...(assetDisclosures.reportTypes ?? []).map((t) => `${t.name}：${t.description}`),
    ...(assetDisclosures.groups ?? []).flatMap((g) => (g.documents ?? []).map((d) => `${g.label} ${d.label}`)),
  ]
    .filter(Boolean)
    .join(" ");
} catch {
  // データがない場合はスキップ
}
entries.push({
  id: "mayor-main",
  type: "mayor",
  title: `延岡市長 ${mayor.name}`,
  description: "延岡市長のプロフィール、経歴、公約、市政方針、資産などの公開",
  url: "/mayor",
  keywords: [mayor.name, mayor.nameKana, "市長", "延岡市長", ...assetDisclosureKeywords].filter(Boolean),
  content: [mayor.profile, assetDisclosureContent].filter(Boolean).join(" "),
});

// --- mayor promises ---
try {
  const promisesData = readJson("src/data/mayorPromises.json");
  const categoryAnchor = new Map((promisesData.categories ?? []).map((c) => [c.id, c.anchor]));
  const documentByKey = new Map((promisesData.documents ?? []).map((d) => [d.key, d]));
  for (const p of promisesData.promises ?? []) {
    const anchor = categoryAnchor.get(p.categoryId);
    const evidenceLabels = (p.evidenceItems ?? [])
      .map((ev) => documentByKey.get(ev.documentKey)?.label)
      .filter(Boolean);
    entries.push({
      id: `promise-${p.id}`,
      type: "promise",
      title: truncate(p.promiseText, 60),
      description: `${p.categoryTitle}／${p.statusLabel}`,
      url: p.id ? `/mayor/policy-progress/${p.id}` : anchor ? `/mayor/policy-progress#${anchor}` : "/mayor/policy-progress",
      // 公約の本文（title）には「公約」という語が入らないため、区分名をキーワードとして持たせる
      // （「公約」で検索したときに個別の公約が見つからなかったため）。
      keywords: ["市長公約", "公約", p.categoryTitle, p.statusLabel, ...evidenceLabels],
      content: [p.citizenSummary, ...(p.progressSummary ?? []), p.notes].filter(Boolean).join(" "),
      date: p.lastVerified,
      sourceId: p.id,
    });
  }
} catch {
  // データがない場合はスキップ
}

// --- bills / votes ---
// rejected・errorのみ検索インデックスから除外する。pendingReview等（確認待ち）は「確認待ち」表示を
// 伴って一般公開しているため、検索対象にも含める。
const billVotes = readJson("src/data/billVotes.json").filter(
  (b) => b.publicationStatus !== "rejected" && b.publicationStatus !== "error",
);
for (const b of billVotes) {
  entries.push({
    id: `bill-${b.id}`,
    type: "bill",
    title: b.billTitle,
    description:
      b.verificationStatus && b.verificationStatus !== "verified"
        ? `${b.billNumber}／${b.result}（確認待ち）`
        : `${b.billNumber}／${b.result}`,
    url: `/bills/votes/${b.id}`,
    keywords: [
      b.billNumber,
      b.fiscalYear,
      b.session,
      b.category,
      b.result,
      b.committee,
      b.proposer,
      b.submittingDepartment,
      ...(b.topics ?? []),
      ...(b.memberVotes ?? []).map((v) => v.memberName),
    ].filter(Boolean),
    // Phase207：提出理由が会議録原文の引用そのもので、概要がその引用から始まる議案では、
    // 同じ文を検索索引へ二重に入れない（議案詳細ページ側も同じ条件で重複表示を避けている）。
    content: [b.summary, b.summary?.startsWith(b.reason ?? " ") ? null : b.reason, b.citizenImpact, ...(b.relatedOrdinances ?? [])]
      .filter(Boolean)
      .join(" "),
    date: b.votingDate || b.submittedDate,
    sourceId: b.id,
  });
}

// --- general questions ---
const generalQuestions = readJson("src/data/generalQuestions.json");
for (const q of generalQuestions) {
  entries.push({
    id: `question-${q.id}`,
    type: "question",
    title: q.title,
    description: truncate(q.summary, 80),
    url: `/questions/${q.id}`,
    // 質問のtitle（質問項目の並び）には「一般質問」という語が入らないため、区分名を持たせる。
    keywords: ["一般質問", q.memberName, q.sessionName, q.fiscalYear, ...(q.topics ?? [])].filter(Boolean),
    content: [...(q.questionItems ?? []), q.answerSummary].filter(Boolean).join(" "),
    date: q.questionDate,
    sourceId: q.id,
  });
}

// --- council speech summaries（会議録本文ベースの一般質問・答弁要約） ---
// 収録対象期間（councilSpeechPeriod.from）より前のデータ、および非公開（isPublished:false）
// のデータは検索対象に含めない。
try {
  const { councilSpeechPeriod } = await import("./lib/council-speech-period.mjs");
  const speechData = readJson("src/data/councilSpeechSummaries.json");
  const members2 = readJson("src/data/members.json");
  const formerMembers2 = readJson("src/data/formerMembers.json");
  // 現職（members.json）に一致しない場合は元議員（formerMembers.json）を確認する（src/lib/councilSpeeches.tsの
  // resolveMemberDisplayNameと同じ方針）。どちらにも一致しない場合のみidをそのまま使う。
  const memberName = (id) => members2.find((m) => m.id === id)?.name ?? formerMembers2.find((m) => m.id === id)?.name ?? id;

  for (const record of speechData.members ?? []) {
    for (const s of record.speeches ?? []) {
      // isFormerMember:true（旧任期のみ在職した元議員、TASK-005系）は現任期カットオフの対象外。
      if (!s.isPublished || !s.date) continue;
      if (!record.isFormerMember && s.term !== "previous" && s.date < councilSpeechPeriod.from) continue;
      entries.push({
        id: `speech-${s.id}`,
        type: "speech",
        title: `${memberName(s.memberId)}議員の${s.speechType}`,
        description: truncate(s.shortSummary ?? "", 80),
        url: `/members/${s.memberId}/questions/${s.id}`,
        keywords: [memberName(s.memberId), s.speechType, s.meetingType, ...(s.topics ?? [])].filter(Boolean),
        content: s.questionItems.flatMap((q) => [q.title, q.questionSummary, q.answerSummary]).filter(Boolean).join(" "),
        date: s.date,
        sourceId: s.id,
      });
    }
  }
} catch {
  // データがない場合はスキップ
}

// --- compensation ---
try {
  const compensation = readJson("src/data/compensationComparison.json");
  entries.push({
    id: "compensation-main",
    type: "compensation",
    title: "市長・市議会議員の報酬",
    description: "延岡市長・議長・副議長・議員の月額報酬、期末手当、年間見込額",
    url: "/compensation",
    keywords: ["市長", "議長", "副議長", "議員", "報酬", "給料", ...compensation.map((c) => c.municipality)].filter(
      Boolean,
    ),
  });
} catch {
  // データがない場合はスキップ
}

// --- finance ---
/** 財政ページに表示する年度の予算段階（補正の名称・議案番号）と事業（名称・担当課）。 */
function budgetRevisionKeywords(fiscalYear) {
  try {
    const revisions = readJson("src/data/budgetRevisions.json").filter((r) => String(r.fiscalYear) === String(fiscalYear));
    return revisions.flatMap((r) => [
      r.label,
      ...r.accounts.map((a) => a.billNumber),
      ...r.projects.flatMap((p) => [p.name, p.department]),
    ]);
  } catch {
    return [];
  }
}

try {
  const finance = readJson("src/data/financeDashboard.json");
  const fi = finance.financialIndicators;
  entries.push({
    id: "finance-main",
    type: "finance",
    title: "延岡市の財政",
    description: `${finance.fiscalYearLabel}の一般会計、歳入・歳出構成、基金残高、人口推移、財政指標`,
    url: "/finance",
    keywords: [
      "財政",
      "予算",
      "決算",
      "人口推移",
      "基金残高",
      "市債",
      "市民1人当たり",
      "財政力指数",
      "経常収支比率",
      "実質公債費比率",
      "将来負担比率",
      "実質収支",
      "健全化判断比率",
      ...(finance.revenue ?? []).map((r) => r.label),
      ...(finance.expenditureByPurpose ?? []).map((r) => r.label),
      ...(finance.expenditureByNature ?? []).map((r) => r.label),
      // Phase261：補正予算の事業は budgetRevisions.json（段階別・議案との関連付き）から取る。
      ...budgetRevisionKeywords(finance.fiscalYear),
      ...(fi ? [fi.fiscalYearLabel, ...(fi.notApplicableIndicators ?? [])] : []),
    ].filter(Boolean),
  });
} catch {
  // データがない場合はスキップ
}

// --- mayor entertainment expenses ---
try {
  const expenses = readJson("src/data/mayorEntertainmentExpenses.json");
  entries.push({
    id: "mayor-entertainment-expenses-main",
    type: "finance",
    title: "市長交際費",
    description: `${expenses.fiscalYearLabel}の市長交際費の支出明細、月別・区分別の合計`,
    url: "/mayor/entertainment-expenses",
    keywords: [
      "市長交際費",
      "交際費",
      expenses.fiscalYearLabel,
      ...Array.from(new Set((expenses.expenses ?? []).map((e) => e.category))),
    ].filter(Boolean),
    content: (expenses.expenses ?? []).map((e) => e.description).join(" "),
  });
} catch {
  // データがない場合はスキップ
}

// --- city guide (診断ページの質問・担当課データは src/data/cityGuideData.ts で管理しているため、ここでは固定の案内エントリのみ登録する) ---
entries.push({
  id: "guide-main",
  type: "guide",
  title: "延岡市役所 どこに行けばいい？診断",
  description: "質問に答えるだけで、住民票・税金・子育て・介護・ごみ・道路など、市役所のどの課に相談すればよいかが分かります。",
  url: "/city-guide",
  keywords: [
    "市役所案内",
    "どこに行けばいい",
    "窓口案内",
    "市民課",
    "税金",
    "子育て",
    "介護",
    "障がい",
    "ごみ",
    "環境",
    "住宅",
    "空き家",
    "道路",
    "水道",
    "下水道",
    "仕事",
    "農業",
    "防災",
    "災害",
    "総合案内",
  ],
});

// --- mayor press conferences (データは src/data/mayorPressConferences.ts で管理しているため、ここでは固定エントリを登録する) ---
entries.push({
  id: "press-conference-2026-07-16",
  type: "press-conference",
  title: "令和8年7月16日市長定例記者会見",
  description:
    "県内初のリーグH公式戦開催、愛宕山実証実験イベント募集、自衛隊統合防災演習、INSECTS特別展、市民スペース開放、学びの多様化学校の学校名提案について",
  url: "/mayor/press-conferences/2026-07-16",
  keywords: [
    "市長定例記者会見",
    "リーグH",
    "愛宕山",
    "自衛隊統合防災演習",
    "08JXR",
    "INSECTS",
    "内藤記念博物館",
    "市民スペース",
    "学びの多様化学校",
    "熊野江教室",
  ],
  date: "2026-07-16",
});

// --- political fund organizations（政治資金収支報告書。TASK-016Aから実データを順次登録） ---
const politicalFundOrganizations = readJson("src/data/politicalFundOrganizations.json");
const politicalFundReports = readJson("src/data/politicalFundReports.json");
// Phase309：関連する政治家は、ID（relatedMemberId と politicalFundSurveyStatus.json の organizationLinks）だけで引く。
// 氏名の文字列（relatedPersonName）では結び付けない。
const politicalFundSurvey = readJson("src/data/politicalFundSurveyStatus.json");
const politicianById = new Map();
for (const m of members) politicianById.set(m.id, { name: m.name, nameKana: m.nameKana, role: "現職市議" });
for (const fm of readJson("src/data/formerMembers.json")) politicianById.set(fm.id, { name: fm.name, nameKana: fm.nameKana, role: "元市議" });
for (const m of readJson("src/data/archiveMayors.json")) {
  politicianById.set(m.id, { name: m.name, nameKana: m.nameKana, role: m.isCurrentMayor ? "現職市長" : "元市長" });
}
// 「令和6年分」→2024
const westernYearOf = (label) => {
  const m = /^(令和|平成)(元|\d+)年/.exec(label ?? "");
  if (!m) return null;
  return (m[1] === "令和" ? 2018 : 1988) + (m[2] === "元" ? 1 : Number(m[2]));
};
for (const org of politicalFundOrganizations) {
  const reports = politicalFundReports.filter((r) => r.organizationId === org.id);
  const representativeLabel = org.representativeName ?? "確認中";
  const relatedPoliticianIds = [
    ...new Set([
      ...(org.relatedMemberId ? [org.relatedMemberId] : []),
      ...(politicalFundSurvey.organizationLinks ?? []).filter((l) => l.organizationId === org.id).map((l) => l.politicianId),
    ]),
  ];
  const relatedPoliticians = relatedPoliticianIds.map((id) => politicianById.get(id)).filter(Boolean);
  const reportYears = reports.map((r) => r.fiscalYear);
  const westernYears = reports.map((r) => westernYearOf(r.fiscalYear)).filter((y) => y !== null);
  entries.push({
    id: `political-fund-${org.id}`,
    type: "political-fund",
    title: `${org.name}（政治資金収支報告書）`,
    description: `${org.organizationType}「${org.name}」（代表者：${representativeLabel}）の政治資金収支報告書です。${
      relatedPoliticians.length > 0 ? `関連する政治家：${relatedPoliticians.map((p) => `${p.name}（${p.role}）`).join("、")}。` : ""
    }${reportYears.length > 0 ? `収録：${reportYears.join("・")}。` : ""}`,
    url: `/political-funds/${org.id}`,
    keywords: [
      org.name,
      org.organizationType,
      org.representativeName,
      "政治資金",
      "政治資金収支報告書",
      ...relatedPoliticians.flatMap((p) => [p.name, p.nameKana]),
      ...reportYears,
      ...westernYears.flatMap((y) => [`${y}年`, `${y}年分`]),
    ].filter(Boolean),
    sourceId: org.id,
  });
}

// --- companies（政治資金収支報告書の明細に記載された企業。TASK-265・266、2026-12-08） ---
// 企業マスターと明細から、企業名・法人番号・原本での表記・旧商号・取引のある政治団体で探せるようにする。
// 取引の記録は関係の良し悪しを示さない（ページ側で明記）。私人は企業マスターに含めない。
{
  const companies = readJson("src/data/companies.json").companies;
  const tx = readJson("src/data/politicalFundTransactions.json").transactions;
  const orgName = new Map(politicalFundOrganizations.map((o) => [o.id, o.name]));
  for (const c of companies) {
    const items = tx.filter((t) => t.counterpartyKind === "corporation" && c.counterpartyNames.includes(t.counterpartyNameNormalized));
    const orgs = [...new Set(items.map((t) => orgName.get(t.organizationId)).filter(Boolean))];
    const names = [...new Set(items.map((t) => t.counterpartyNameOriginal).filter(Boolean))];
    const years = [...new Set(items.map((t) => t.fiscalYear))].sort();
    entries.push({
      id: `company-${c.id}`,
      type: "political-fund",
      title: `${c.officialName}（政治資金収支報告書の取引先企業）`,
      description: `政治資金収支報告書の明細に記載された企業です（${c.corporateNumber ? `法人番号 ${c.corporateNumber}` : "法人番号は未確認"}）。取引のある政治団体：${orgs.join("、") || "なし"}。原本で照合した明細 ${items.length}件。`,
      url: `/companies/${c.id}`,
      keywords: [...new Set([c.officialName, ...c.counterpartyNames, ...names, ...c.formerNames, c.corporateNumber, ...orgs, "企業", "取引先", "政治資金", ...years.map((y) => `${y}年`)].filter(Boolean))],
      sourceId: c.id,
    });
  }
}

// --- council minutes ledger（会議録の収録台帳。TASK-258、2026-12-08） ---
// 会議録の本文は保存していないため、検索できるのは年・会期名・本会議日（書誌情報）だけ。
// 本文を検索できるかのように見せないよう、説明文に明記する。年ごとに1件。
{
  const ledger = readJson("src/data/minutesLedger.json");
  const byYear = new Map();
  for (const ls of ledger.sessions) byYear.set(ls.year, [...(byYear.get(ls.year) ?? []), ls]);
  for (const [year, list] of byYear) {
    const era = list[0].eraYear ?? "";
    entries.push({
      id: `minutes-ledger-${year}`,
      type: "page",
      title: `会議録の収録台帳：${year}年（${era}）の会期`,
      description: `${year}年（${era}）の本会議の会期 ${list.length}件・本会議日 ${list.reduce((a, x) => a + x.meetingDays.length, 0)}日と、公式会議録へのリンクです（書誌情報のみ。会議録の本文は当サイトでは検索できません）。`,
      url: `/council-minutes#year-${year}`,
      keywords: ["会議録", "本会議", "会期", "定例会", "臨時会", `${year}年`, era, ...list.map((x) => x.title)].filter(Boolean),
      content: list.map((x) => `${x.title} ${x.firstMeetingDate}〜${x.lastMeetingDate}`).join(" "),
      sourceId: `minutes-ledger-${year}`,
    });
  }
}

// --- bid results（入札結果。建設工事等、令和7・8年度。2026-12-10） ---
// 公式の入札結果表PDFに書かれた値だけ（src/data/bidResults.json）。落札金額は入札時の金額で、契約金額ではない。
{
  const bids = readJson("src/data/bidResults.json").records;
  const { eraYearFor } = await import("./lib/council-shared.mjs");
  const era = (fy) => `${eraYearFor(fy)}度`;
  const yen = (n) => (n === null ? "記載なし" : `${n.toLocaleString("ja-JP")}円`);
  for (const r of bids) {
    entries.push({
      id: r.id,
      type: "bid",
      title: r.title,
      description: [`${era(r.fiscalYear)}の入札結果`, `${r.method}・${r.result}`, r.winner ? `落札者 ${r.winner}` : null, r.result === "落札" ? `落札金額（税込）${yen(r.awardAmountInclTax)}` : null, `予定価格（税込）${yen(r.plannedPrice)}`, r.openDate ? `開札日 ${r.openDate}` : null].filter(Boolean).join("／"),
      url: `/bids?id=${r.id}`,
      keywords: [...new Set(["公共工事", r.procurementCategory, r.department, r.businessType, r.method, r.winner].filter(Boolean))],
      content: `${r.department ?? ""} ${r.businessType ?? ""} 入札者${r.bidderCount}者 入札金額（税抜）${yen(r.bidAmountExclTax)} 入札書比較価格（税抜）${yen(r.comparisonPrice)} 最低制限価格（税抜）${yen(r.minimumPrice)}`,
      date: r.openDate ?? undefined,
      fiscalYear: r.fiscalYear,
      sourceId: r.id,
      sourceRefs: [{ label: "延岡市 入札結果表（PDF）", url: r.source.pdfUrl }],
    });
  }
}

// --- audit reports（監査結果。延岡市監査委員、2026-12-10） ---
// 報告書ごとに1件。指摘の本文は含めない（見出し・対象課・件数だけ）。指摘は違法行為の認定ではない。
{
  const docs = readJson("src/data/auditReports.json").documents.filter((d) => d.structured && d.kind !== "措置状況");
  for (const d of docs) {
    const flagged = (d.targets ?? []).filter((t) => t.result === "指摘あり");
    entries.push({
      id: d.id,
      type: "audit",
      title: d.title,
      description: [d.kind, d.issuedDate ? `公表 ${d.issuedDate}` : null, `対象${(d.targets ?? []).length}件`, `指摘事項あり${flagged.length}件`, ...(d.ratios ?? []).map((r) => `${r.name} ${r.value}`)].filter(Boolean).join("／"),
      url: `/audits#${d.id}`,
      // 対象の部局・課はキーワード（完全一致の段階）に入れず本文に入れる（課名だけの検索で監査報告書が先頭に並ばないように）
      keywords: ["監査", "監査結果", d.kind],
      content: [`対象：${(d.targets ?? []).map((t) => `${t.department}${t.unit ? " " + t.unit : ""}`).join("、")}`, ...flagged.map((t) => `指摘 ${t.department}${t.unit ? " " + t.unit : ""}：${t.findings.map((f) => f.heading).filter(Boolean).join("、")}`)].join(" "),
      date: d.issuedDate ?? undefined,
      fiscalYear: d.fiscalYear ?? undefined,
      sourceId: d.id,
      sourceRefs: [{ label: "延岡市監査委員（公式PDF）", url: d.pdfUrl }],
    });
  }
}

// --- designated managers（指定管理者の指定。施設ごと、2026-12-10） ---
// 団体名は会議録の市長の提案理由説明で確認できたものだけ（src/data/designatedManagers.json）。
{
  const { facilities } = readJson("src/data/designatedManagers.json");
  for (const f of facilities) {
    const latest = f.designations[0];
    const names = [...new Set(f.designations.map((d) => d.designee).filter(Boolean))];
    entries.push({
      id: f.id,
      type: "designated",
      title: `${f.facility}の指定管理者`,
      description: [`指定管理者の指定の議案 ${f.designations.length}件`, `最新の議決 ${latest.votingDate}（${latest.session} ${latest.billNumber}・${latest.result}）`, latest.designee ? `指定管理者 ${latest.designee}（会議録で確認）` : "指定管理者の団体名は未確認"].join("／"),
      url: `/designated-managers#${f.id}`,
      keywords: [...new Set(["指定管理者", "指定管理", f.facility, ...names, ...f.auditMentions.map((a) => a.organization)])],
      content: f.designations.map((d) => `${d.votingDate} ${d.billNumber} ${d.designee ?? "団体名未確認"}`).join(" "),
      date: latest.votingDate,
      sourceId: f.id,
    });
  }
}

// --- subsidies（負担金・補助金・交付金。令和8年度当初予算の明細、2026-12-10） ---
{
  const sub = readJson("src/data/subsidies.json");
  for (const i of sub.items) {
    entries.push({
      id: i.id,
      type: "subsidy",
      title: i.name,
      description: `令和8年度当初予算／${i.account}・${i.kan ?? ""}${i.moku ? "・" + i.moku : ""}／${i.kind}／${i.amountThousandYen.toLocaleString("ja-JP")}千円（予算額）`,
      url: `/subsidies?q=${i.id}`,
      keywords: [i.kind, i.account, i.kan, i.moku, "予算"].filter(Boolean),
      fiscalYear: 2026,
      sourceId: i.id,
      sourceRefs: [{ label: "延岡市 令和8年度予算編成概要（PDF）", url: sub.source.pdfUrl }],
    });
  }
}

// --- administrative plans / evaluations（行政計画・行政評価。2026-12-10） ---
{
  const ap = readJson("src/data/administrativePlans.json");
  for (const p of ap.plans)
    entries.push({ id: p.id, type: "plan", title: p.name, description: `行政計画／${p.category}／計画期間 ${p.period ?? "ページに記載なし"}／担当 ${p.department ?? "ページに記載なし"}`, url: `/plans#${p.id}`, keywords: ["行政計画", "計画", p.category, p.department].filter(Boolean), date: p.pageUpdated, sourceId: p.id, sourceRefs: [{ label: "延岡市公式ホームページ", url: p.url }] });
  for (const e of ap.evaluations)
    entries.push({ id: e.id, type: "plan", title: e.name, description: `行政評価／${e.summary}`, url: `/plans#${e.id}`, keywords: ["行政評価", "評価", "KPI", "行財政改革"], date: e.pageUpdated, sourceId: e.id, sourceRefs: [{ label: "延岡市公式ホームページ", url: e.url }] });
}

// --- election results（選挙結果。Phase55で新規登録） ---
// dataCompleteness.candidateListConfirmed が false の選挙は、候補者一覧・得票数が
// 未確認（＝当選者のみ登録された状態）であり、candidates.length（通常1）を候補者数として
// 出すと「候補者1名（単独当選）」という誤った確定情報になる（Phase65で発見）。
// src/lib/elections.ts の electionCandidateListConfirmed() と同じ判定をここに複製する
// （このスクリプトはビルド時のプレーンJSでTypeScriptを直接importできないため）。
function electionCandidateListConfirmedForIndex(e) {
  return e.dataCompleteness == null || e.dataCompleteness.candidateListConfirmed !== false;
}
const electionResults = readJson("src/data/electionResults.json");
for (const e of electionResults) {
  const candidateListConfirmed = electionCandidateListConfirmedForIndex(e);
  const candidateCountLabel = candidateListConfirmed ? `候補者${e.candidateCount ?? e.candidates.length}名` : "候補者未確認";
  entries.push({
    id: `election-${e.id}`,
    type: "election",
    title: `${e.electionName}（${e.electionDate}）`,
    description: `${e.electionName}（${e.electionDate}投票、定数${e.seats ?? "確認中"}、${candidateCountLabel}）の結果です。`,
    url: `/elections/${e.id}`,
    keywords: [e.electionName, e.electionDate, ...e.candidates.map((c) => c.name)].filter(Boolean),
    sourceId: e.id,
  });
}

// --- committees（委員会。TASK-037で新規登録） ---
const committees = readJson("src/data/committees.json");
const committeeActivityReports = readJson("src/data/committeeActivityReports.json");
for (const c of committees) {
  const chair = c.members.find((m) => m.role === "委員長");
  const reports = committeeActivityReports.filter((r) => r.committeeId === c.id);
  entries.push({
    id: `committee-${c.id}`,
    type: "committee",
    title: `${c.name}（${c.type}）`,
    description: `${c.name}の委員名簿です。${chair ? `委員長：${chair.memberName}。` : ""}委員${c.memberCount}名。`,
    url: `/committees/${c.id}`,
    keywords: [c.name, c.type, ...c.members.map((m) => m.memberName), ...reports.map((r) => r.title)],
    sourceId: c.id,
  });
}

// --- themes（質問テーマ。ThemesPage.tsx／themes.jsonと同じデータ源。
// 「子育てについて誰が質問した？」等、テーマ名からの検索意図に対応するため索引化する） ---
try {
  const themes = readJson("src/data/themes.json");
  for (const t of themes) {
    entries.push({
      id: `theme-${t.id}`,
      type: "theme",
      title: t.name,
      description: t.description,
      url: `/themes/${t.slug}`,
      keywords: [t.name, ...(t.keywords ?? [])].filter(Boolean),
      sourceId: t.id,
    });
  }
} catch {
  // データがない場合はスキップ
}

// --- civic timeline events（市政年表） ---
const civicTimelineEvents = readJson("src/data/civicTimelineEvents.json");
for (const ev of civicTimelineEvents) {
  entries.push({
    id: `civic-timeline-${ev.id}`,
    type: "page",
    title: `${ev.title}（${ev.dateLabel}）`,
    description: truncate(ev.summary, 80),
    url: "/history",
    keywords: [ev.title, ev.category, String(ev.year)],
    sourceId: ev.id,
  });
}

// --- municipality comparison（自治体比較） ---
const municipalityComparisons = readJson("src/data/municipalityComparison.json");
for (const m of municipalityComparisons) {
  entries.push({
    id: `municipality-comparison-${m.id}`,
    type: "page",
    title: `${m.municipality}との比較データ`,
    description: `延岡市と${m.municipality}の人口・議員報酬・財政指標の比較データです。`,
    url: "/compare/municipalities",
    keywords: [m.municipality, "自治体比較", "財政指標", "議員報酬"],
    sourceId: m.id,
  });
}

// --- council sessions（会期ページ：議案一覧・会議録・会期日程） ---
const councilSessionsForIndex = readJson("src/data/councilSessions.json");
for (const cs of councilSessionsForIndex) {
  entries.push({
    id: `session-${cs.id}`,
    type: "session",
    title: cs.title,
    description: truncate(cs.shortSummary ?? cs.summary ?? cs.description ?? "", 80),
    url: `/council-documents/${cs.id}`,
    keywords: ["会期", "定例会", "臨時会", "会議録", cs.sessionType, cs.eraYear, String(cs.year)].filter(Boolean),
    content: cs.summary ?? "",
    date: cs.startDate ?? undefined,
    fiscalYear: typeof cs.fiscalYear === "number" ? cs.fiscalYear : undefined,
    sourceId: cs.id,
  });
}

// --- update history ---
const updateHistory = readJson("src/data/updateHistory.json");
const seenUpdateKeys = new Set();
for (const u of updateHistory) {
  // 同じ内容（タイトル・説明・日付が同一）の更新履歴が重複登録されている場合は1件だけ索引に入れる。
  const updateKey = [u.title, u.description, u.date].join("|");
  if (seenUpdateKeys.has(updateKey)) continue;
  seenUpdateKeys.add(updateKey);
  entries.push({
    id: `update-${u.id}`,
    type: "update",
    title: u.title,
    description: truncate(u.description, 80),
    url: "/updates",
    keywords: [u.category, ...(u.targetPages ?? [])],
    date: u.date,
    sourceId: u.id,
  });
}

// --- 固定ページ（このサイトについて／編集方針／利用規約／お問い合わせ／ダッシュボード） ---
const staticPages = [
  {
    id: "page-about",
    title: "このサイトについて",
    description: "延岡市政見える化ポータルの目的、運営方針、主な情報源について説明しています。",
    url: "/about",
    keywords: ["このサイトについて", "運営方針", "非公式"],
  },
  {
    id: "page-editorial-policy",
    title: "編集方針・情報源",
    description: "延岡市政見える化ポータルの編集方針、情報源、掲載しない情報の範囲について説明しています。",
    url: "/editorial-policy",
    keywords: ["編集方針", "情報源", "出典"],
  },
  {
    id: "page-terms",
    title: "利用規約・免責事項",
    description: "延岡市政見える化ポータルの利用規約、免責事項、プライバシーに関する案内を掲載しています。",
    url: "/terms",
    keywords: ["利用規約", "免責事項", "プライバシー"],
  },
  {
    id: "page-contact",
    title: "情報提供・訂正依頼",
    description: "掲載内容の誤りのご指摘や、新しい公開資料の情報提供を受け付ける窓口です。",
    url: "/contact",
    keywords: ["情報提供", "訂正依頼", "お問い合わせ", "連絡先"],
  },
  {
    id: "page-dashboard",
    title: "市政データダッシュボード",
    description: "延岡市議会議員、議案、市長公約などの登録件数や構成を、データから自動集計して確認できます。",
    url: "/dashboard",
    keywords: ["ダッシュボード", "統計", "集計", "会派別", "年齢構成"],
  },
  {
    id: "page-members-former",
    title: "元議員（延岡市政アーカイブ）",
    description: "現職ではない過去の延岡市議会議員について、公式資料で確認できた在職・活動の記録を整理しています。",
    url: "/members/former",
    keywords: ["元議員", "過去の議員", "延岡市政アーカイブ"],
  },
  {
    id: "page-members-history",
    title: "議員在籍履歴（延岡市政アーカイブ）",
    description: "会期ごとに、公式資料で在籍が確認できた元議員を整理しています。",
    url: "/members/history",
    keywords: ["議員在籍履歴", "在籍履歴", "延岡市政アーカイブ"],
  },
  {
    id: "page-mayor-press-conferences",
    title: "市長定例記者会見",
    description: "延岡市長の定例記者会見の発表事項を、延岡市公式ホームページに基づいて開催日順に整理しています。",
    url: "/mayor/press-conferences",
    keywords: ["市長定例記者会見", "記者会見", "発表事項"],
  },
  {
    id: "page-city-officials",
    title: "副市長・教育長・行政委員会委員",
    description:
      "延岡市の副市長・教育長・農業委員会委員など、市長以外の特別職・行政委員会委員のうち、市議会の同意を経て就任したことが公式資料で確認できる現職者を掲載しています。",
    url: "/city-officials",
    keywords: ["副市長", "教育長", "監査委員", "農業委員会", "行政委員会", "特別職"],
  },
  {
    id: "page-public-comments",
    title: "パブリックコメント（意見募集）",
    description:
      "延岡市が計画や条例の案について市民から意見を募集するパブリックコメントの一覧です。募集期間・所管課・対象資料・結果を、延岡市公式ホームページの運用状況一覧に基づいて整理しています。",
    url: "/public-comments",
    keywords: ["パブリックコメント", "意見募集", "意見公募", "市民等参加条例", "市民参加", "素案"],
  },
  {
    id: "page-political-funds",
    title: "政治資金収支報告書",
    description: "政治資金規正法に基づき政治団体が公表した収支報告書の内容を、総務省・宮崎県選挙管理委員会等の公式資料に基づいて整理しています。",
    url: "/political-funds",
    keywords: ["政治資金収支報告書", "政治団体", "収支報告書", "政治資金"],
  },
  {
    id: "page-elections",
    title: "選挙結果一覧",
    description: "延岡市長選挙・延岡市議会議員選挙の候補者名・党派・得票数・当落・投票率を、延岡市選挙管理委員会等の公表資料に基づいて整理しています。",
    url: "/elections",
    keywords: ["選挙", "選挙結果", "市長選挙", "市議会議員選挙", "得票数", "投票率"],
  },
  {
    id: "page-city-organization",
    title: "延岡市役所の組織一覧",
    description: "延岡市役所の部・課・室・センターの所管・電話番号・所在地を、延岡市公式ホームページ「組織でさがす」の公表内容に基づいて整理しています。",
    url: "/city-organization",
    keywords: ["組織", "組織図", "部課", "電話番号", "所在地", "行政組織"],
  },
  // --- 財政アーカイブの推移ページ（FinanceBudgetPage/FinanceDebtPage/FinanceFundsPage、
  // src/data/archiveFiscalYears.jsonの年度別データを使う）。個別年度エントリではなくページ単位で索引化する。 ---
  {
    id: "page-finance-budget",
    title: "予算・決算規模の推移",
    description: "延岡市の一般会計・特別会計・企業会計の当初予算・最終予算・決算額の推移を、年度ごとに一次資料で確認できた範囲で整理しています。",
    url: "/finance/budget",
    keywords: ["予算", "決算", "当初予算", "最終予算", "一般会計", "特別会計", "企業会計", "財政"],
  },
  {
    id: "page-finance-debt",
    title: "市債の推移",
    description: "延岡市の市債（借金）の発行額・年度末残高の推移を、年度ごとに一次資料で確認できた範囲で整理しています。",
    url: "/finance/debt",
    keywords: ["市債", "借金", "地方債", "残高", "財政"],
  },
  {
    id: "page-finance-funds",
    title: "基金残高の推移",
    description: "延岡市の基金（貯金）残高の推移を、財源調整用基金とその他特定目的基金に分けて、年度ごとに一次資料で確認できた範囲で整理しています。",
    url: "/finance/funds",
    keywords: ["基金", "財政調整基金", "貯金", "残高", "財政"],
  },
  {
    id: "page-finance-forest-environment-tax",
    title: "森林環境譲与税の使途",
    description: "延岡市が受け取った森林環境譲与税の年度別の譲与額と、令和7年度の使途（森林整備・人材育成・木材利用の事業別決算）を、市の公表資料の数値のまま整理しています。",
    url: "/finance/forest-environment-tax",
    keywords: ["森林環境譲与税", "森林環境税", "森林整備", "林業", "譲与税", "使途", "財政"],
  },
  // --- 比較機能（ComparePage.tsx以下。最大4件までの並べ比較。点数化・優劣判定は行わない） ---
  {
    id: "page-compare",
    title: "市政アーカイブの比較",
    description: "歴代市長・議員・年度別財政・人口などを、最大4件まで選んで比較できます。点数化や優劣・勝敗の判定は行いません。",
    url: "/compare",
    keywords: ["比較", "歴代市長の比較", "議員の比較", "財政の比較", "人口の比較"],
  },
  {
    id: "page-compare-similar-municipalities",
    title: "類似団体（Ⅲ－３）財政比較",
    description: "総務省の類似団体区分「Ⅲ－３」に属する全国の自治体と、財政力指数等を同一年度・同一定義で比較します。",
    url: "/compare/similar-municipalities",
    keywords: ["類似団体", "財政力指数", "財政比較", "総務省"],
  },
  {
    id: "page-compare-mayors",
    title: "歴代市長の比較",
    description: "延岡市歴代市長の任期・就任回数・出典を最大4名まで並べて比較します。",
    url: "/compare/mayors",
    keywords: ["市長", "歴代市長", "任期", "比較"],
  },
  {
    id: "page-compare-members",
    title: "議員の比較",
    description: "延岡市議会の現職議員・元議員を横断して最大4名まで並べて比較します。",
    url: "/compare/members",
    keywords: ["議員", "市議会議員", "市議", "現職議員", "元議員", "比較"],
  },
  {
    id: "page-compare-finance",
    title: "年度別財政の比較",
    description: "延岡市の人口・予算・市債・基金・財政健全化判断比率をまとめて年度間で比較します。",
    url: "/compare/finance",
    keywords: ["財政", "人口", "予算", "市債", "基金", "財政健全化判断比率", "比較"],
  },
  {
    id: "page-compare-population",
    title: "人口の比較",
    description: "延岡市の人口・世帯数を最大4年度まで並べて比較します。人口減少の推移を年度間で確認できます。",
    url: "/compare/population",
    keywords: ["人口", "人口減少", "世帯数", "比較"],
  },
  {
    id: "page-compare-budget",
    title: "予算・決算の比較",
    description: "延岡市の一般会計の当初予算・補正後予算・決算額を年度間で比較します。",
    url: "/compare/budget",
    keywords: ["予算", "決算", "一般会計", "比較"],
  },
  {
    id: "page-compare-debt",
    title: "市債の比較",
    description: "延岡市の市債発行額・年度末残高（区分別）を年度間で比較します。",
    url: "/compare/debt",
    keywords: ["市債", "残高", "比較"],
  },
  {
    id: "page-compare-funds",
    title: "基金の比較",
    description: "延岡市の財源調整用基金・その他特定目的基金の残高を年度間で比較します。",
    url: "/compare/funds",
    keywords: ["基金", "残高", "比較"],
  },
  {
    id: "page-compare-policies",
    title: "政策の比較",
    description: "延岡市長・議員・会派・市の政策を最大4件まで並べて比較します。",
    url: "/compare/policies",
    keywords: ["政策", "公約", "比較"],
  },
  {
    id: "page-bills-compare",
    title: "議案の比較",
    description: "延岡市議会の議案を最大4件まで選んで、提出者・採決結果・賛否等を並べて比較します。",
    url: "/bills/compare",
    keywords: ["議案", "採決", "賛否", "比較"],
  },
  // --- その他の検索・一覧ツール ---
  {
    id: "page-council-documents",
    title: "定例会・議会資料",
    description: "延岡市議会の定例会・臨時会ごとに、議案書・会議録等の議会資料を一覧で確認できます。",
    url: "/council-documents",
    keywords: ["定例会", "臨時会", "議会資料", "議案書", "会議録"],
  },
  {
    id: "page-themes",
    title: "テーマから見る延岡市政",
    description: "延岡市議会の一般質問・質疑を、公式会議録本文から確認できたテーマ（子育て・福祉・防災・人口減少など）別に整理しています。",
    url: "/themes",
    keywords: ["テーマ", "分野別", "子育て", "福祉", "防災", "人口減少"],
  },
  {
    id: "page-executive-answers",
    title: "市長・執行部答弁の検索",
    description: "延岡市議会の一般質問に対する市長・執行部の答弁を、公式会議録本文から検索できます。",
    url: "/executive-answers",
    keywords: ["市長答弁", "執行部答弁", "一般質問", "会議録"],
  },
  {
    id: "page-koho-search",
    title: "広報のべおか　文字起こし検索",
    description: "広報紙「広報のべおか」の紙面をテキスト化し、キーワードで検索できる試験公開中のツールです。",
    url: "/koho-search",
    keywords: ["広報のべおか", "広報紙", "文字起こし", "OCR"],
  },
  // 主要な一覧ページ（「一般質問」「議案」「公約」等でサイト内検索したときに、個別データだけでなく
  // その入口ページ自体も見つかるようにする）。タイトル・説明はsrc/lib/seo.tsの各ページのmetaと同じ文言を使う。
  {
    id: "page-questions",
    title: "一般質問データベース",
    description: "延岡市議会の一般質問を議員別、テーマ別、年度別に検索できます。質問項目・要約・出典を掲載しています。",
    url: "/questions",
    keywords: ["一般質問", "代表質問", "質問", "議員別", "テーマ別"],
  },
  {
    id: "page-bills-votes",
    title: "議案ごとの賛否",
    description: "延岡市議会に提出された議案の概要、採決結果、議員ごとの賛成・反対などを確認できます。",
    url: "/bills/votes",
    keywords: ["議案", "採決結果", "賛否", "賛成", "反対", "議決"],
  },
  {
    id: "page-mayor-policy-progress",
    title: "市長公約の進捗状況",
    description:
      "延岡市長の個別公約について、現在の状況、確認できた取組、根拠資料をキーワード・政策分野・進捗状況などで検索できます。",
    url: "/mayor/policy-progress",
    keywords: ["市長公約", "公約", "進捗状況", "マニフェスト"],
  },
  {
    id: "page-people",
    title: "人物から探す",
    description: "現職議員・元議員・市長を横断して、関連する政策・議案・条例・請願・陳情をまとめて確認できます。",
    url: "/people",
    // Phase199：「市議」「市議会議員」「現職議員」で検索したときにも、この入口ページが見つかるようにする
    // （タイトル「人物から探す」には役職名が含まれないため、見出し語として登録しておく必要がある）。
    keywords: ["人物", "議員一覧", "議員", "市議会議員", "市議", "現職議員", "元議員", "市長"],
  },
  {
    id: "page-history",
    title: "延岡市政90年の歴史年表（市制施行〜現在）",
    description:
      "1933年の市制施行から現在までの延岡市政の歩みを、市制施行、合併、市庁舎、災害、公共事業等の出来事と歴代市長、人口の推移とあわせて年代順に整理しています。",
    url: "/history",
    keywords: ["市政年表", "年表", "歴史", "市制施行", "合併"],
  },
  {
    id: "page-updates",
    title: "更新履歴",
    description: "延岡市政見える化ポータルの機能追加、データ更新、表示改善などの更新履歴を掲載しています。",
    url: "/updates",
    keywords: ["更新履歴", "更新情報", "お知らせ"],
  },
];
for (const p of staticPages) {
  entries.push({ ...p, type: "page" });
}

// --- 一次資料リンク（sourceRefs）の付与 ---
// 元データに記録された公式資料のURLだけを、各エントリに最大2件まで付ける。URLを作ることはしない。
{
  // 注意：以前は `/^https?:///` と書かれており、JavaScriptでは `/^https?:/` の後ろが行コメントになって
  // 常に真（正規表現オブジェクト）を返していた。http(s) のURLだけを通すよう正しく書き直す。
  const isHttp = (u) => typeof u === "string" && /^https?:\/\//.test(u);
  const pick = (list) => {
    const out = [];
    const seen = new Set();
    for (const item of list) {
      if (!item || !isHttp(item.url) || seen.has(item.url)) continue;
      seen.add(item.url);
      out.push({ label: truncate(item.label || "一次資料", 60), url: item.url });
      if (out.length >= 2) break;
    }
    return out;
  };
  const refsOf = (refs) => (refs ?? []).map((r) => ({ label: r.sourceTitle ?? r.label ?? r.title, url: r.sourceUrl ?? r.url }));
  const byId = (list) => new Map(list.map((x) => [x.id, x]));
  const sourceMap = new Map();
  const put = (id, list) => {
    const refs = pick(list);
    if (refs.length > 0) sourceMap.set(id, refs);
  };
  for (const q of readJson("src/data/generalQuestions.json")) {
    put(`question-${q.id}`, [
      { label: "会議録（該当箇所）", url: q.transcriptUrl },
      { label: q.sourceTitle, url: q.sourceUrl },
      { label: "一般質問通告書", url: q.noticeUrl },
    ]);
  }
  try {
    for (const record of readJson("src/data/councilSpeechSummaries.json").members ?? []) {
      for (const sp of record.speeches ?? []) {
        put(`speech-${sp.id}`, (sp.summarySources ?? []).map((x) => ({ label: x.title ?? "会議録", url: x.sourceUrl })));
      }
    }
  } catch {
    // データがない場合はスキップ
  }
  for (const b of readJson("src/data/billVotes.json")) {
    put(`bill-${b.id}`, [
      { label: "議案審議結果（延岡市議会）", url: b.resultDocumentUrl },
      { label: "会議録", url: b.transcriptUrl },
    ]);
  }
  for (const d of readJson("src/data/archiveCouncilDocuments.json")) put(`council-document-${d.id}`, refsOf(d.sourceRefs));
  for (const e of readJson("src/data/electionResults.json")) put(`election-${e.id}`, refsOf(e.sourceRefs));
  for (const c of readJson("src/data/committees.json")) put(`committee-${c.id}`, refsOf(c.sourceRefs));
  for (const p of readJson("src/data/archivePolicies.json")) put(`policy-${p.id}`, refsOf(p.sourceRefs));
  for (const p of readJson("src/data/archiveMemberProfiles.json")) put(`former-member-${p.id}`, refsOf(p.sourceRefs));
  for (const m of readJson("src/data/archiveMayors.json")) put(`mayor-${m.id}`, refsOf(m.sourceRefs));
  for (const m of readJson("src/data/members.json")) {
    put(`member-${m.id}`, [{ label: m.sourceTitle, url: m.sourceUrl }, ...(m.sources ?? [])]);
  }
  for (const org of readJson("src/data/politicalFundOrganizations.json")) {
    put(`political-fund-${org.id}`, [{ label: "政治資金収支報告書（公表ページ）", url: org.officialListUrl }]);
  }
  for (const ev of readJson("src/data/civicTimelineEvents.json")) put(`civic-timeline-${ev.id}`, refsOf(ev.sourceRefs));
  const sessionsById = byId(readJson("src/data/councilSessions.json"));
  for (const [id, cs] of sessionsById) {
    put(`session-${id}`, [
      cs.periodSourceRef ? { label: "会議録（会期の決定）", url: cs.periodSourceRef.url } : null,
      { label: "延岡市議会 会議録検索システム", url: cs.officialSessionUrl },
    ]);
  }
  {
    const promisesData = readJson("src/data/mayorPromises.json");
    const docByKey = new Map((promisesData.documents ?? []).map((d) => [d.key, d]));
    for (const p of promisesData.promises ?? []) {
      put(
        `promise-${p.id}`,
        (p.evidenceItems ?? []).map((ev) => {
          const d = docByKey.get(ev.documentKey);
          return d ? { label: d.officialUrlLabel ?? d.label, url: d.officialUrl } : null;
        }),
      );
    }
  }
  // 市長定例記者会見：データは src/data/mayorPressConferences.ts（TypeScript）にあるため、
  // 日付と sourceUrl の組をファイルから読み取る（URLを作ることはしない）。
  {
    const src = readFileSync(join(root, "src", "data", "mayorPressConferences.ts"), "utf8");
    for (const m of src.matchAll(/date:\s*"(\d{4}-\d{2}-\d{2})"[\s\S]*?sourceUrl:\s*"([^"]+)"/g)) {
      put(`press-conference-${m[1]}`, [{ label: "市長定例記者会見（延岡市）", url: m[2] }]);
    }
  }
  // 財政ダッシュボード：各数値の出典（financeDashboard.json の sources）
  {
    const fin = readJson("src/data/financeDashboard.json");
    put(
      "finance-main",
      (fin.sources ?? []).filter((s) => isHttp(s.url)).map((s) => ({ label: s.title, url: s.url })),
    );
  }
  for (const e of entries) {
    const refs = sourceMap.get(e.id);
    if (refs) e.sourceRefs = refs;
  }
}

writeFileSync(join(root, "src", "data", "searchIndex.json"), `${JSON.stringify(entries, null, 2)}\n`, "utf8");

// Phase193：検索インデックスの件数だけを使う画面（/data-status）が、約2.9MBの
// searchIndex.json全体を読み込まずに済むよう、件数だけの小さなファイルも書き出す。
// 値はsearchIndex.jsonと同時に生成するため、常に一致する。
writeFileSync(
  join(root, "src", "data", "searchIndexMeta.json"),
  `${JSON.stringify({ entryCount: entries.length }, null, 2)}\n`,
  "utf8",
);
console.log(`[generate-search-index] wrote ${entries.length} entries to src/data/searchIndex.json`);

// --- 公開用の分割索引（/search を開いたときだけ fetch で読み込む） ---
// JSのバンドルに索引を入れないよう、public/search-index/ へ種類ごとに分けて書き出す（整形なし）。
// manifest.json に各ファイル名・件数・内容ハッシュを持たせ、キャッシュ更新はハッシュ付きURLで行う。
{
  const { createHash } = await import("node:crypto");
  const outDir = join(root, "public", "search-index");
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  const byType = new Map();
  // 更新履歴（サイトの作業記録）は市政情報ではないため、公開用の検索索引には入れない
  // （更新履歴そのものは /updates ページとして索引に入っている）。
  for (const e of entries) {
    if (e.type === "update") continue;
    if (!byType.has(e.type)) byType.set(e.type, []);
    byType.get(e.type).push(e);
  }
  const files = [];
  const hashOf = (text) => createHash("sha256").update(text).digest("hex").slice(0, 12);
  for (const [type, list] of [...byType.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    // 本文（content）は別ファイルに分ける。まず本文なしの軽いファイルで検索結果を出し、
    // 本文ファイルは後から読み込んで「本文に一致」の結果を追加する。
    const light = list.map(({ content: _content, ...rest }) => rest);
    const bodies = Object.fromEntries(list.filter((e) => e.content).map((e) => [e.id, e.content]));
    const lightText = JSON.stringify(light);
    const file = `${type}.json`;
    writeFileSync(join(outDir, file), lightText, "utf8");
    const entry = { type, file, count: list.length, bytes: Buffer.byteLength(lightText), hash: hashOf(lightText) };
    if (Object.keys(bodies).length > 0) {
      const bodyText = JSON.stringify(bodies);
      entry.bodyFile = `${type}.body.json`;
      entry.bodyBytes = Buffer.byteLength(bodyText);
      entry.bodyHash = hashOf(bodyText);
      writeFileSync(join(outDir, entry.bodyFile), bodyText, "utf8");
    }
    files.push(entry);
  }
  writeFileSync(
    join(outDir, "manifest.json"),
    JSON.stringify({ entryCount: files.reduce((n, x) => n + x.count, 0), files }),
    "utf8",
  );
  console.log(`[generate-search-index] wrote ${files.length} split files to public/search-index/`);
}
