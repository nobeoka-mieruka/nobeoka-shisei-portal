/**
 * Phase294（TASK-216）：動的セグメントを含むURL（/members/:id・/questions/:id・/bills/votes/:id・
 * /council-documents/:sessionId など）のSEO情報を導出するモジュール。
 *
 * もとは src/lib/seo.ts に含まれていたが、全ページが読み込む共有チャンクへ詳細ページ用の
 * データ（約1.2MB）が入り、トップページ・一覧ページの初期ロードを押し上げていたため分離した。
 * 導出ロジック・出力値は分離前と同一。静的ページは src/lib/seo.ts の staticPageSeo へ委ねる。
 *
 * 使う側：
 * - ビルド時のプリレンダリング（src/entry-server.tsx 経由）… 全URLをこの getSeoForPath で導出する
 * - 動的セグメントを持つルートのページ（App.tsx の path に ":" を含むルート）
 *   （検証：scripts/test-seo-module-split.mjs）
 */
import membersData from "../data/members.json";
import formerMembersData from "../data/formerMembers.json";
import generalQuestionsData from "../data/generalQuestions.json";
// Phase193：SEOのtitle・descriptionと「この議員の賛否が確認できるか」の判定に必要な項目だけを
// 抜き出した軽量インデックスを使う（billVotes.json本体〔約2.6MB〕は、要約文・根拠資料を
// 表示する画面側でimportする）。値はbillVotes.jsonからの純粋な抜き出しで内容は同一。
import billVotesIndexData from "../data/billVotesIndex.json";
import councilSessionsData from "../data/councilSessions.json";
import minutesSessionDecisionsData from "../data/minutesSessionDecisions.json";
// Phase273：本文・状況・分野名だけの軽量インデックスを使う
// （件数・本文は mayorPromises.json と完全に一致する。検証：scripts/test-data-index-consistency.mjs）。
import mayorPromisesIndex from "../data/mayorPromisesIndex.json";
// Phase193：同上。本文（質問項目・出典一覧）を含まない軽量インデックスを使う。
import councilSpeechIndexData from "../data/councilSpeechIndex.json";
import themesData from "../data/themes.json";
import { mayorPressConferences } from "../data/mayorPressConferences";
import politicalFundOrganizationsData from "../data/politicalFundOrganizations.json";
import politicalFundReportsData from "../data/politicalFundReports.json";
import { COMPANY_DETAIL_RE, companyDetailSeo } from "./seoCompany";
import committeesData from "../data/committees.json";
import archiveMayorsData from "../data/archiveMayors.json";
import archiveMemberProfilesData from "../data/archiveMemberProfiles.json";
import archivePoliciesData from "../data/archivePolicies.json";
import archiveCouncilDocumentsData from "../data/archiveCouncilDocuments.json";
import electionResultsData from "../data/electionResults.json";
// Phase193：people.tsはbillVotes.json・councilSpeechSummaries.jsonを読み込むため、
// スラッグ解釈と表示ラベルだけを持つ軽量モジュールからimportする。
import { parsePersonSlug, personTypeLabel, type PersonType } from "./personSlug";
import type {
  BillVoteIndexItem,
  Committee,
  CouncilMember,
  CouncilSession,
  CouncilSpeechSummaryData,
  FormerMember,
  GeneralQuestionItem,
  PoliticalFundOrganization,
  PoliticalFundReport,
  Theme,
} from "../types";
import type {
  ArchiveCouncilDocument,
  ArchiveCouncilDocumentType,
  ArchiveMayor,
  ArchiveMemberProfile,
  ArchivePolicy,
} from "../types/historicalArchive";
import type { ElectionResult } from "../types/election";
import { aggregateSpeechesByTheme, findPublishedSpeech } from "./councilSpeeches";
import { SITE_URL, toEraYearLabel } from "../config/site";
import { billOgImage, memberOgImage } from "./ogImage";
import { normalizePathname, safeDecodeURIComponent } from "./normalizePathname";
import { publicDocuments } from "./councilDocuments";
import { publicBills } from "./billVotes";
import { questionTranscriptConfirmedForSessionName } from "./generalQuestionStats";
import {
  datasetJsonLd,
  makeResult,
  notFound,
  organizationId,
  organizationName,
  personJsonLd,
  staticPageSeo,
  type SeoOptions,
  type SeoResult,
} from "./seo";

export type { SeoOptions, SeoResult } from "./seo";

const members = membersData as CouncilMember[];
const formerMembers = formerMembersData as FormerMember[];
const generalQuestions = generalQuestionsData as GeneralQuestionItem[];
const billVotes = publicBills(billVotesIndexData as BillVoteIndexItem[]);
const councilSessions = councilSessionsData as CouncilSession[];
const mayorPromises = mayorPromisesIndex.promises;
const speechSummaryData = councilSpeechIndexData as unknown as CouncilSpeechSummaryData;
const themes = themesData as Theme[];
const archiveMayors = archiveMayorsData as ArchiveMayor[];
const archiveMemberProfiles = archiveMemberProfilesData as ArchiveMemberProfile[];
const archivePolicies = archivePoliciesData as ArchivePolicy[];
const archiveCouncilDocuments = archiveCouncilDocumentsData as ArchiveCouncilDocument[];
const politicalFundOrganizations = politicalFundOrganizationsData as PoliticalFundOrganization[];
const politicalFundReports = politicalFundReportsData as PoliticalFundReport[];
const committees = committeesData as Committee[];
const electionResults = electionResultsData as ElectionResult[];

/** /members/:id */
/** /council-activity/:memberId */
function councilActivityMemberSeo(id: string, options?: SeoOptions): SeoResult {
  const member = members.find((m) => m.id === id);
  if (!member) return notFound(`/council-activity/${id}`, "議員活動バロメーター");

  const verifiedSns = member.sns.filter((s) => s.verificationStatus === "verified").map((s) => s.url);
  const sameAs = [...(member.profileUrl ? [member.profileUrl] : []), ...verifiedSns];
  const url = `${SITE_URL}/council-activity/${id}`;

  return makeResult(
    {
      path: `/council-activity/${id}`,
      pageTitle: `${member.name}議員｜議員活動バロメーター`,
      description: `延岡市議会議員${member.name}氏の一般質問、議会内発言、議案等の意思表示、情報発信を公開資料から可視化しています。議員の能力や政策の質を評価するものではありません。`,
      image: memberOgImage(member.id),
      breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "議員活動バロメーター", to: "/council-activity" }, { label: member.name }],
      extraJsonLd: [personJsonLd("person-jsonld", member.name, url, sameAs, "延岡市議会", member.photoUrl)],
      mainEntity: { "@type": "Person", name: member.name, url },
    },
    options,
  );
}

function memberSeo(id: string, options?: SeoOptions): SeoResult {
  const member = members.find((m) => m.id === id);
  if (!member) {
    // MemberDetailPage.tsx（本文側）は id が現職議員に見つからない場合、formerMembers.json へ
    // フォールバックして本文を表示する（/members/former/:slug と同じ内容を /members/:id でも
    // 閲覧できる設計）。以前はこの分岐がSEOメタデータ側に無く、本文は正しく表示されるのに
    // title/descriptionが汎用文言・robotsがnoindexのままになっていた（Phase78 UI監査で発見）。
    // canonicalは重複コンテンツを避けるため /members/former/:slug 側に寄せる。
    const formerMember = formerMembers.find((m) => m.id === id);
    if (formerMember) {
      const profile = archiveMemberProfiles.find((p) => p.legacyFormerMemberId === id);
      const url = `${SITE_URL}/members/${id}`;
      const sameAs = profile?.sourceRefs.map((r) => r.sourceUrl).filter((u): u is string => Boolean(u)) ?? [];
      return makeResult(
        {
          path: `/members/${id}`,
          canonicalPath: profile ? `/members/former/${profile.slug}` : undefined,
          pageTitle: `${formerMember.name}｜元議員`,
          description: `延岡市議会の元議員${formerMember.name}氏について、公式資料で確認できた在職・活動の記録を掲載しています。`,
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "元議員", to: "/members/former" }, { label: formerMember.name }],
          extraJsonLd: [personJsonLd("person-jsonld", formerMember.name, url, sameAs)],
          mainEntity: { "@type": "Person", name: formerMember.name, url },
        },
        options,
      );
    }
    return notFound(`/members/${id}`, "議員情報");
  }

  const memberQuestions = generalQuestions.filter((q) => q.memberId === member.id);
  const memberHasBillVotes = billVotes.some((b) => (b.memberIdsWithVote ?? []).includes(member.id));

  const titleParts = ["プロフィール"];
  if (memberQuestions.length > 0) titleParts.push("一般質問");
  if (memberHasBillVotes) titleParts.push("議案賛否");

  const descriptionParts = ["プロフィール", "所属会派", "所属委員会"];
  if (memberQuestions.length > 0) descriptionParts.push("一般質問");
  if (memberHasBillVotes) descriptionParts.push("議案別の賛否");

  const verifiedSns = member.sns.filter((s) => s.verificationStatus === "verified").map((s) => s.url);
  const sameAs = [...(member.profileUrl ? [member.profileUrl] : []), ...verifiedSns];
  const url = `${SITE_URL}/members/${id}`;

  return makeResult(
    {
      path: `/members/${id}`,
      pageTitle: `${member.name}議員｜${titleParts.join("・")}`,
      description: `延岡市議会議員${member.name}氏の${descriptionParts.join("、")}などを掲載しています。`,
      image: memberOgImage(member.id),
      breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "議員一覧", to: "/" }, { label: member.name }],
      extraJsonLd: [personJsonLd("person-jsonld", member.name, url, sameAs, "延岡市議会", member.photoUrl)],
      mainEntity: { "@type": "Person", name: member.name, url },
    },
    options,
  );
}

/**
 * /members/:memberId/questions/:speechId
 * isPublished:trueの発言データが存在する場合のみ実ページとして扱う。現時点では
 * councilSpeechSummaries.jsonにisPublished:trueのレコードが1件も無いため、常にnotFoundとなる
 * （サイトマップ・プリレンダリング対象にも含まれない。scripts/lib/public-routes.mjs参照）。
 */
function speechDetailSeo(memberId: string, speechId: string, options?: SeoOptions): SeoResult {
  const activeMember = members.find((m) => m.id === memberId);
  const formerMember = !activeMember ? formerMembers.find((m) => m.id === memberId) : undefined;
  const member = activeMember ?? formerMember;
  const speech = member && findPublishedSpeech(speechSummaryData, memberId, speechId);
  if (!member || !speech) return notFound(`/members/${memberId}/questions/${speechId}`, "一般質問・質疑の要約");

  const session = councilSessions.find((s) => s.id === speech.sessionId);
  const isVerified = speech.summaryStatus === "verified";
  const description = isVerified
    ? `${session?.title ?? speech.sessionId}で${member.name}議員が行った${speech.speechType}と、市の答弁を公式会議録に基づいて要約しています。`
    : `${session?.title ?? speech.sessionId}で${member.name}議員が行った${speech.speechType}について、公式会議録を基に確認できた内容を掲載しています。要約の一部は現在確認中です。`;
  const memberHref = activeMember
    ? `/members/${memberId}`
    : (() => {
        const profile = archiveMemberProfiles.find((p) => p.legacyFormerMemberId === memberId || p.legacyMemberId === memberId);
        return profile ? `/members/former/${profile.slug}` : "/members/former";
      })();

  return makeResult(
    {
      path: `/members/${memberId}/questions/${speechId}`,
      pageTitle: `${member.name}議員の${speech.speechType}｜${session?.title ?? speech.sessionId}`,
      description,
      ogType: "article",
      breadcrumbs: [
        { label: "ホーム", to: "/" },
        { label: "議員一覧", to: "/" },
        { label: member.name, to: memberHref },
        { label: speech.speechType },
      ],
      datePublished: speech.date ?? undefined,
    },
    options,
  );
}

/** /questions/:id */
function questionSeo(id: string, options?: SeoOptions): SeoResult {
  const item = generalQuestions.find((q) => q.id === id);
  if (!item) return notFound(`/questions/${id}`, "一般質問情報");

  return makeResult(
    {
      path: `/questions/${id}`,
      pageTitle: `${item.title}｜${item.memberName}議員の一般質問`,
      // 会議録で実施を確認できていない質問について「行った」と書かない。
      // 質問通告書だけが根拠の段階では、通告の内容であることが分かる書き方にする。
      description: questionTranscriptConfirmedForSessionName(item.sessionName)
        ? `${item.memberName}議員が${item.questionDate}の${item.sessionName}で行った質問「${item.title}」の内容・答弁・出典を掲載しています。`
        : `${item.memberName}議員が${item.sessionName}へ通告した質問「${item.title}」の項目と出典を掲載しています。質問の内容と答弁は、会議録の公開後に確認します。`,
      ogType: "article",
      breadcrumbs: [
        { label: "ホーム", to: "/" },
        { label: "一般質問データベース", to: "/questions" },
        { label: item.memberName },
      ],
      // questionDateは開催（予定）日であり、質問通告書ベースで会議録未公開の会期では
      // 未来日になりうる（datePublishedに未来日は不適切）。referenceDateは通告書自体の
      // 公表日で、常に過去日であるためこちらを使う。
      datePublished: item.referenceDate,
    },
    options,
  );
}

/** /themes/:themeSlug */
function themeDetailSeo(slug: string, options?: SeoOptions): SeoResult {
  const theme = themes.find((t) => t.slug === slug);
  if (!theme) return notFound(`/themes/${slug}`, "テーマ情報");

  const aggregate = aggregateSpeechesByTheme(speechSummaryData.members).find((a) => a.slug === slug);
  const questionCount = aggregate?.speechIds.length ?? 0;
  const description =
    questionCount > 0
      ? `${theme.description}公式会議録本文から確認できた質問件数：${questionCount}件。`
      : `${theme.description}現在、このテーマに関する質問は確認できていません。`;

  return makeResult(
    {
      path: `/themes/${slug}`,
      pageTitle: `${theme.name}（テーマから見る延岡市政）`,
      description,
      breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "テーマから見る延岡市政", to: "/themes" }, { label: theme.name }],
      extraJsonLd: [
        datasetJsonLd({
          id: "dataset-theme-detail-jsonld",
          name: `延岡市議会 ${theme.name}に関する一般質問データ`,
          description: `延岡市議会の一般質問のうち、「${theme.name}」のテーマに分類された質問と答弁を、公式会議録本文から確認できた範囲で整理したデータです。${description}`,
          url: `${SITE_URL}/themes/${slug}`,
          dateModified: options?.lastmod,
        }),
      ],
    },
    options,
  );
}

/** /mayors/:slug */
function mayorDetailSeo(slug: string, options?: SeoOptions): SeoResult {
  const archiveMayor = archiveMayors.find((m) => m.slug === slug);
  if (!archiveMayor) return notFound(`/mayors/${slug}`, "市長情報");

  const url = `${SITE_URL}/mayors/${slug}`;
  const sameAs = archiveMayor.sourceRefs.map((r) => r.sourceUrl).filter((u): u is string => Boolean(u));

  return makeResult(
    {
      path: `/mayors/${slug}`,
      pageTitle: `${archiveMayor.name}｜歴代市長`,
      description: `延岡市長${archiveMayor.name}氏の任期・経歴を公式資料で確認できた範囲で掲載しています。`,
      breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "歴代市長", to: "/mayors" }, { label: archiveMayor.name }],
      extraJsonLd: [personJsonLd("person-jsonld", archiveMayor.name, url, sameAs)],
      mainEntity: { "@type": "Person", name: archiveMayor.name, url },
    },
    options,
  );
}

/**
 * /timeline/:year。年度に該当データが無くても「該当データなし」を安全に表示するページのため、
 * archiveFiscalYearsに無い年度でもnotFoundにはしない（年の形式が不正な場合のみ通常のnotFoundに
 * フォールバックする。フォールバックはgetSeoForPath側のTIMELINE_YEAR_RE不一致で処理する）。
 */
function timelineYearSeo(yearText: string, options?: SeoOptions): SeoResult {
  const year = Number(yearText);
  return makeResult(
    {
      path: `/timeline/${year}`,
      pageTitle: `${year}年度の年表`,
      description: `${year}年度の市長任期・財政・一般質問・議案等を、公式資料で確認できた範囲で一覧表示します。`,
      breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "延岡市政の年表", to: "/timeline" }, { label: `${year}年度` }],
    },
    options,
  );
}

/** /policies/:slug */
function policyDetailSeo(slug: string, options?: SeoOptions): SeoResult {
  const policy = archivePolicies.find((p) => p.slug === slug);
  if (!policy) return notFound(`/policies/${slug}`, "政策情報");

  return makeResult(
    {
      path: `/policies/${slug}`,
      pageTitle: `${policy.title}｜政策`,
      description: policy.summary,
      breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "政策", to: "/policies" }, { label: policy.title }],
    },
    options,
  );
}

const COUNCIL_DOCUMENT_TYPE_LABELS: Record<ArchiveCouncilDocumentType, string> = {
  bill: "議案",
  ordinance: "条例",
  petition: "請願",
  request: "陳情",
};

const COUNCIL_DOCUMENT_BASE_PATHS: Record<ArchiveCouncilDocumentType, string> = {
  bill: "/bills",
  ordinance: "/ordinances",
  petition: "/petitions",
  request: "/requests",
};

/** /bills/:slug・/ordinances/:slug・/petitions/:slug・/requests/:slug 共通。 */
function councilDocumentDetailSeo(
  documentType: ArchiveCouncilDocumentType,
  slug: string,
  options?: SeoOptions,
): SeoResult {
  const basePath = COUNCIL_DOCUMENT_BASE_PATHS[documentType];
  const typeLabel = COUNCIL_DOCUMENT_TYPE_LABELS[documentType];
  const doc = archiveCouncilDocuments.find((d) => d.documentType === documentType && d.slug === slug);
  if (!doc) return notFound(`${basePath}/${slug}`, `${typeLabel}情報`);

  return makeResult(
    {
      path: `${basePath}/${slug}`,
      pageTitle: `${doc.title}｜${typeLabel}`,
      description: doc.summary,
      breadcrumbs: [
        { label: "ホーム", to: "/" },
        { label: `${typeLabel}アーカイブ`, to: basePath },
        { label: doc.title },
      ],
    },
    options,
  );
}

/**
 * /people/:slug のSEOで必要なのは人物名だけのため、buildPersonIndex()（活動件数の集計や
 * 統合タイムラインまで組み立てる重い処理）は呼ばず、人物一覧と同じ3つの情報源
 * （members.json／formerMembers.json／archiveMayors.json）から氏名だけを引く。
 * 対象人物の集合・氏名はbuildPersonIndex()と同一。
 */
function personDisplayName(personType: PersonType, id: string): string | undefined {
  if (personType === "member") return members.find((m) => m.id === id)?.name;
  if (personType === "former-member") return formerMembers.find((m) => m.id === id)?.name;
  return archiveMayors.find((m) => m.id === id)?.name;
}

/** /people/:slug */
function personDetailSeo(slug: string, options?: SeoOptions): SeoResult {
  const parsed = parsePersonSlug(slug);
  const personName = parsed ? personDisplayName(parsed.personType, parsed.id) : undefined;
  if (!parsed || !personName) return notFound(`/people/${slug}`, "人物情報");
  const person = { name: personName };

  return makeResult(
    {
      path: `/people/${slug}`,
      pageTitle: `${person.name}｜${personTypeLabel(parsed.personType)}`,
      description: `${person.name}（${personTypeLabel(parsed.personType)}）に関連する政策・議案・条例・請願・陳情を横断して確認できます。`,
      breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "人物から探す", to: "/people" }, { label: person.name }],
    },
    options,
  );
}

/** /members/former/:slug */
function memberFormerDetailSeo(slug: string, options?: SeoOptions): SeoResult {
  // archiveMemberProfiles.jsonは現職・元議員の両方を収録する（Phase35で現職分を追加）。
  // legacyMemberId（現職）が設定されたプロフィールは、このページのSEOメタデータ生成対象外とする
  // （現職議員がGoogle検索結果等で「元議員」と表示されるのを防ぐ）。
  const profile = archiveMemberProfiles.find((p) => p.slug === slug && !p.legacyMemberId);
  if (!profile) return notFound(`/members/former/${slug}`, "元議員情報");

  const url = `${SITE_URL}/members/former/${slug}`;
  const sameAs = profile.sourceRefs.map((r) => r.sourceUrl).filter((u): u is string => Boolean(u));

  return makeResult(
    {
      path: `/members/former/${slug}`,
      pageTitle: `${profile.name}｜元議員`,
      description: `延岡市議会の元議員${profile.name}氏について、公式資料で確認できた在職・活動の記録を掲載しています。`,
      breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "元議員", to: "/members/former" }, { label: profile.name }],
      extraJsonLd: [personJsonLd("person-jsonld", profile.name, url, sameAs)],
      mainEntity: { "@type": "Person", name: profile.name, url },
    },
    options,
  );
}

/** /mayor/policy-progress/:id */
function promiseSeo(id: string, options?: SeoOptions): SeoResult {
  const promise = mayorPromises.find((p) => p.id === id);
  if (!promise) return notFound(`/mayor/policy-progress/${id}`, "公約情報");

  return makeResult(
    {
      path: `/mayor/policy-progress/${id}`,
      pageTitle: `${promise.promiseText}｜市長公約の進捗状況`,
      description: `市長公約「${promise.promiseText}」の進捗状況（${promise.statusLabel}）、根拠資料、最終確認日を掲載しています。`,
      ogType: "article",
      breadcrumbs: [
        { label: "ホーム", to: "/" },
        { label: "市長公約の進捗状況", to: "/mayor/policy-progress" },
        { label: promise.categoryTitle },
      ],
    },
    options,
  );
}

/** 議案IDの先頭（例：2024-12-gian-112、2025-05-extraordinary-gian-2）から会期の表記を作る（例：「令和6年12月定例会 」）。読めないIDは空。 */
function billSessionLabel(id: string): string {
  const m = id.match(/^(\d{4})-(\d{2})/);
  if (!m) return "";
  return `${toEraYearLabel(Number(m[1]))}${Number(m[2])}月${/extraordinary/.test(id) ? "臨時会" : "定例会"} `;
}

/** /bills/votes/:id */
function billVoteSeo(id: string, options?: SeoOptions): SeoResult {
  const bill = billVotes.find((b) => b.id === id);
  if (!bill) return notFound(`/bills/votes/${id}`, "議案情報");

  const isVerified = (bill.verificationStatus ?? "verified") === "verified";
  const description = isVerified
    ? `${bill.billNumber}「${bill.billTitle}」の概要、議決結果（${bill.result}）、議員別の賛否を掲載しています。`
    : `${bill.billNumber}「${bill.billTitle}」について、延岡市議会の公式資料を基に確認できた審議情報を掲載しています。一部の結果表記は現在確認中です。`;

  return makeResult(
    {
      path: `/bills/votes/${id}`,
      // 同じ議案番号・件名が別の会期にもあるため、会期を付けてページのタイトルを一意にする（重複タイトル95組の解消）
      pageTitle: `${billSessionLabel(bill.id)}${bill.billNumber}「${bill.billTitle}」｜採決結果・議員別賛否`,
      description,
      image: billOgImage(bill.id),
      ogType: "article",
      breadcrumbs: [
        { label: "ホーム", to: "/" },
        { label: "議案一覧", to: "/bills/votes" },
        { label: bill.billNumber },
      ],
    },
    options,
  );
}

/** /council-documents/:sessionId */
function councilSessionSeo(sessionId: string, options?: SeoOptions): SeoResult {
  const session = councilSessions.find((s) => s.id === sessionId);
  if (!session) return notFound(`/council-documents/${sessionId}`, "定例会情報");
  const visibleDocumentCount = publicDocuments(session.documents).length;
  // documentsが0件でも、資料自体が存在しないと確認できたわけではなく、単に本サイトが
  // まだPDF資料を収集・登録していないだけの会期（status:"要確認"の自動生成会期）がある。
  // 「（0件）を掲載しています」は「確認済みゼロ件」に読めてしまうため、未収集の場合は
  // 別の文言にする（CLAUDE.mdの「未確認データを0として扱わない」方針に沿う）。
  const documentsNotYetCollected = visibleDocumentCount === 0 && session.status === "要確認";

  const baseDescription = documentsNotYetCollected
    ? `${session.title}の会期情報です。議案、審議結果、請願・陳情、会議録、市議会だよりなどの公式PDF資料は、本サイトでは現在未収集です（資料が存在しないという意味ではありません）。`
    : `${session.title}の議案、審議結果、請願・陳情、会議録、市議会だよりなどの公式PDF資料（${visibleDocumentCount}件）を掲載しています。`;
  const description =
    session.summaryStatus === "verified"
      ? `${session.title}で審議された議案、審議結果および関連する公式資料を掲載しています。${baseDescription}`
      : session.summaryStatus && session.summaryStatus !== "unavailable"
        ? `${session.title}について、公式資料を基に確認できた議案、審議結果、資料等を掲載しています。会期概要の一部は現在確認中です。`
        : baseDescription;

  return makeResult(
    {
      path: `/council-documents/${sessionId}`,
      pageTitle: `${session.title}の議会資料`,
      description,
      breadcrumbs: [
        { label: "ホーム", to: "/" },
        { label: "定例会・議会資料", to: "/council-documents" },
        { label: session.title },
      ],
    },
    options,
  );
}

/** /council-minutes/sessions/:sessionId（会期ページのない臨時会。議決事項がある会期だけ） */
function minutesSessionSeo(sessionId: string, options?: SeoOptions): SeoResult {
  const sessions = (minutesSessionDecisionsData as { sessions: { id: string; title: string; decisions: unknown[] }[] }).sessions;
  const s = sessions.find((x) => x.id === sessionId);
  if (!s) return notFound(`/council-minutes/sessions/${sessionId}`, "会期情報");
  return makeResult(
    {
      path: `/council-minutes/sessions/${sessionId}`,
      pageTitle: `${s.title}（会議録で確認できる議決事項）`,
      description: `延岡市議会${s.title}で議決された議案等（${s.decisions.length}件）の番号・件名・採決方法・結果を、本会議の会議録から整理し、公式の会議録へのリンクとともに掲載しています。`,
      breadcrumbs: [
        { label: "ホーム", to: "/" },
        { label: "定例会・議会資料", to: "/council-documents" },
        { label: "会議録の収録台帳", to: "/council-minutes" },
        { label: s.title },
      ],
    },
    options,
  );
}

/** /mayor/press-conferences/:date */
function pressConferenceSeo(date: string, options?: SeoOptions): SeoResult {
  const conference = mayorPressConferences.find((c) => c.date === date);
  if (!conference) return notFound(`/mayor/press-conferences/${date}`, "記者会見が見つかりません");

  const description = `延岡市長定例記者会見（${conference.date}）で発表された内容を、延岡市公式ホームページに基づいて掲載しています。`;

  return makeResult(
    {
      path: `/mayor/press-conferences/${date}`,
      pageTitle: conference.title,
      description,
      ogType: "article",
      breadcrumbs: [
        { label: "ホーム", to: "/" },
        { label: "市長情報", to: "/mayor" },
        { label: conference.title },
      ],
      datePublished: conference.date,
      extraJsonLd: [
        {
          id: "article-jsonld",
          data: {
            "@context": "https://schema.org",
            "@type": "Article",
            headline: conference.title,
            datePublished: conference.date,
            dateModified: conference.verifiedAt,
            mainEntityOfPage: `${SITE_URL}/mayor/press-conferences/${conference.date}`,
            url: `${SITE_URL}/mayor/press-conferences/${conference.date}`,
            description,
            author: { "@type": "Organization", "@id": organizationId, name: organizationName() },
            publisher: { "@type": "Organization", "@id": organizationId, name: organizationName() },
            isBasedOn: conference.sourceUrl,
            citation: conference.sourceUrl,
          },
        },
      ],
    },
    options,
  );
}

/** /political-funds/:id */
function politicalFundOrganizationSeo(id: string, options?: SeoOptions): SeoResult {
  const organization = politicalFundOrganizations.find((o) => o.id === id);
  if (!organization) return notFound(`/political-funds/${id}`, "政治団体が見つかりません");

  const reportCount = politicalFundReports.filter((r) => r.organizationId === organization.id).length;
  const description = `${organization.name}（${organization.organizationType}）の政治資金収支報告書を、${organization.disclosureAuthority}の公表資料に基づいて整理しています。`;

  return makeResult(
    {
      path: `/political-funds/${id}`,
      pageTitle: `${organization.name}の政治資金収支報告書`,
      description,
      breadcrumbs: [
        { label: "ホーム", to: "/" },
        { label: "政治資金収支報告書", to: "/political-funds" },
        { label: organization.name },
      ],
      extraJsonLd:
        reportCount > 0
          ? [
              datasetJsonLd({
                id: "dataset-political-fund-jsonld",
                name: `${organization.name} 政治資金収支報告書データ`,
                description: `${organization.name}（${organization.organizationType}）の政治資金収支報告書について、${organization.disclosureAuthority}の公表資料に基づき、報告年ごとの内容と公表元へのリンクを整理したデータです。団体の収支は政治団体のものであり、関係する政治家個人の収入・資産ではありません。`,
                url: `${SITE_URL}/political-funds/${id}`,
                dateModified: options?.lastmod,
              }),
            ]
          : [],
    },
    options,
  );
}

/** /elections/:id */
function electionDetailSeo(id: string, options?: SeoOptions): SeoResult {
  const election = electionResults.find((e) => e.id === id);
  if (!election) return notFound(`/elections/${id}`, "選挙結果が見つかりません");

  const dateLabel =
    election.electionDatePrecision === "month"
      ? `${election.electionDate.split("-")[0]}年${Number(election.electionDate.split("-")[1])}月`
      : election.electionDate;
  const description = `${election.electionName}（${dateLabel}投票）の候補者名・党派・得票数・当落を、${election.sourceRefs[0]?.sourceOrganization ?? "公式資料"}の公表資料に基づいて整理しています。`;

  return makeResult(
    {
      path: `/elections/${id}`,
      pageTitle: `${election.electionName}（${dateLabel}）の結果`,
      description,
      breadcrumbs: [
        { label: "ホーム", to: "/" },
        { label: "選挙結果一覧", to: "/elections" },
        { label: `${election.electionName}（${dateLabel}）` },
      ],
    },
    options,
  );
}

/** /committees/:id */
function committeeDetailSeo(id: string, options?: SeoOptions): SeoResult {
  const committee = committees.find((c) => c.id === id);
  if (!committee) return notFound(`/committees/${id}`, "委員会が見つかりません");

  const description = `${committee.name}（${committee.type}）の委員名簿・委員長・副委員長・任期を、延岡市議会公式ホームページの公表資料に基づいて整理しています。`;

  return makeResult(
    {
      path: `/committees/${id}`,
      pageTitle: `${committee.name}の委員名簿`,
      description,
      breadcrumbs: [
        { label: "ホーム", to: "/" },
        { label: "委員会一覧", to: "/committees" },
        { label: committee.name },
      ],
    },
    options,
  );
}

const MEMBER_RE = /^\/members\/([^/]+)$/;
const COUNCIL_ACTIVITY_MEMBER_RE = /^\/council-activity\/([^/]+)$/;
const SPEECH_DETAIL_RE = /^\/members\/([^/]+)\/questions\/([^/]+)$/;
const QUESTION_RE = /^\/questions\/([^/]+)$/;
const THEME_DETAIL_RE = /^\/themes\/([^/]+)$/;
const PROMISE_RE = /^\/mayor\/policy-progress\/([^/]+)$/;
const BILL_VOTE_RE = /^\/bills\/votes\/([^/]+)$/;
const COUNCIL_SESSION_RE = /^\/council-documents\/([^/]+)$/;
const PRESS_CONFERENCE_RE = /^\/mayor\/press-conferences\/([^/]+)$/;
const MINUTES_SESSION_RE = /^\/council-minutes\/sessions\/([^/]+)$/;
const POLITICAL_FUND_ORGANIZATION_RE = /^\/political-funds\/([^/]+)$/;
const COMMITTEE_DETAIL_RE = /^\/committees\/([^/]+)$/;
const ELECTION_DETAIL_RE = /^\/elections\/([^/]+)$/;
const MAYOR_DETAIL_RE = /^\/mayors\/([^/]+)$/;
const TIMELINE_YEAR_RE = /^\/timeline\/(\d{4})$/;
const MEMBER_FORMER_DETAIL_RE = /^\/members\/former\/([^/]+)$/;
const POLICY_DETAIL_RE = /^\/policies\/([^/]+)$/;
const BILL_ARCHIVE_DETAIL_RE = /^\/bills\/([^/]+)$/;
const ORDINANCE_DETAIL_RE = /^\/ordinances\/([^/]+)$/;
const PETITION_DETAIL_RE = /^\/petitions\/([^/]+)$/;
const REQUEST_DETAIL_RE = /^\/requests\/([^/]+)$/;
const PERSON_DETAIL_RE = /^\/people\/([^/]+)$/;

/**
 * 現在のURLパス（クエリ・ハッシュを除く）から、そのページのSEO情報を返す。
 * 未知のパスの場合も、404ページ用のSeoResult（noindex, nofollow）を返す（nullは返さない）。
 * optionsのlastmodは、プリレンダリング時にサイトマップと同じ値（public-routes.mjs）を渡すことで、
 * WebPage/DatasetのdateModifiedとサイトマップのlastmodを一致させる。クライアント側の通常のページ
 * 遷移ではlastmodを渡さないため、dateModifiedは省略される（初期HTML側はプリレンダリングで確定済み）。
 *
 * pathnameは、ルート判定（switch文・正規表現の完全一致）の前に必ずnormalizePathnameへ通す。
 * Cloudflare Pagesが末尾スラッシュなしURLを末尾スラッシュ付きURLへリダイレクトするため、
 * クライアント側で実際に読まれるlocation.pathnameは末尾スラッシュを含み得る
 * （例: "/compensation/"）。正規化しないと「未登録のURL」と誤判定し、robotsが
 * noindex, nofollowへ書き換わってしまう。
 */
export function getSeoForPath(pathname: string, options?: SeoOptions): SeoResult {
  const path = normalizePathname(pathname);

  const staticResult = staticPageSeo(path, options);
  if (staticResult) return staticResult;

  const speechDetailMatch = path.match(SPEECH_DETAIL_RE);
  if (speechDetailMatch) {
    return speechDetailSeo(safeDecodeURIComponent(speechDetailMatch[1]), safeDecodeURIComponent(speechDetailMatch[2]), options);
  }

  const memberFormerDetailMatch = path.match(MEMBER_FORMER_DETAIL_RE);
  if (memberFormerDetailMatch) return memberFormerDetailSeo(safeDecodeURIComponent(memberFormerDetailMatch[1]), options);

  const memberMatch = path.match(MEMBER_RE);
  if (memberMatch) return memberSeo(safeDecodeURIComponent(memberMatch[1]), options);

  const councilActivityMemberMatch = path.match(COUNCIL_ACTIVITY_MEMBER_RE);
  if (councilActivityMemberMatch) return councilActivityMemberSeo(safeDecodeURIComponent(councilActivityMemberMatch[1]), options);

  const questionMatch = path.match(QUESTION_RE);
  if (questionMatch) return questionSeo(safeDecodeURIComponent(questionMatch[1]), options);

  const themeDetailMatch = path.match(THEME_DETAIL_RE);
  if (themeDetailMatch) return themeDetailSeo(safeDecodeURIComponent(themeDetailMatch[1]), options);

  const promiseMatch = path.match(PROMISE_RE);
  if (promiseMatch) return promiseSeo(safeDecodeURIComponent(promiseMatch[1]), options);

  const billVoteMatch = path.match(BILL_VOTE_RE);
  if (billVoteMatch) return billVoteSeo(safeDecodeURIComponent(billVoteMatch[1]), options);

  const councilSessionMatch = path.match(COUNCIL_SESSION_RE);
  if (councilSessionMatch) return councilSessionSeo(safeDecodeURIComponent(councilSessionMatch[1]), options);

  const minutesSessionMatch = path.match(MINUTES_SESSION_RE);
  if (minutesSessionMatch) return minutesSessionSeo(safeDecodeURIComponent(minutesSessionMatch[1]), options);

  const pressConferenceMatch = path.match(PRESS_CONFERENCE_RE);
  if (pressConferenceMatch) return pressConferenceSeo(safeDecodeURIComponent(pressConferenceMatch[1]), options);

  const politicalFundOrganizationMatch = path.match(POLITICAL_FUND_ORGANIZATION_RE);
  if (politicalFundOrganizationMatch) {
    return politicalFundOrganizationSeo(safeDecodeURIComponent(politicalFundOrganizationMatch[1]), options);
  }

  const companyDetailMatch = path.match(COMPANY_DETAIL_RE);
  if (companyDetailMatch) return companyDetailSeo(safeDecodeURIComponent(companyDetailMatch[1]), options);

  const committeeDetailMatch = path.match(COMMITTEE_DETAIL_RE);
  if (committeeDetailMatch) return committeeDetailSeo(safeDecodeURIComponent(committeeDetailMatch[1]), options);

  const electionDetailMatch = path.match(ELECTION_DETAIL_RE);
  if (electionDetailMatch) return electionDetailSeo(safeDecodeURIComponent(electionDetailMatch[1]), options);

  const mayorDetailMatch = path.match(MAYOR_DETAIL_RE);
  if (mayorDetailMatch) return mayorDetailSeo(safeDecodeURIComponent(mayorDetailMatch[1]), options);

  const timelineYearMatch = path.match(TIMELINE_YEAR_RE);
  if (timelineYearMatch) return timelineYearSeo(timelineYearMatch[1], options);

  const policyDetailMatch = path.match(POLICY_DETAIL_RE);
  if (policyDetailMatch) return policyDetailSeo(safeDecodeURIComponent(policyDetailMatch[1]), options);

  const billArchiveDetailMatch = path.match(BILL_ARCHIVE_DETAIL_RE);
  if (billArchiveDetailMatch) {
    return councilDocumentDetailSeo("bill", safeDecodeURIComponent(billArchiveDetailMatch[1]), options);
  }

  const ordinanceDetailMatch = path.match(ORDINANCE_DETAIL_RE);
  if (ordinanceDetailMatch) {
    return councilDocumentDetailSeo("ordinance", safeDecodeURIComponent(ordinanceDetailMatch[1]), options);
  }

  const petitionDetailMatch = path.match(PETITION_DETAIL_RE);
  if (petitionDetailMatch) {
    return councilDocumentDetailSeo("petition", safeDecodeURIComponent(petitionDetailMatch[1]), options);
  }

  const requestDetailMatch = path.match(REQUEST_DETAIL_RE);
  if (requestDetailMatch) {
    return councilDocumentDetailSeo("request", safeDecodeURIComponent(requestDetailMatch[1]), options);
  }

  const personDetailMatch = path.match(PERSON_DETAIL_RE);
  if (personDetailMatch) return personDetailSeo(safeDecodeURIComponent(personDetailMatch[1]), options);

  return notFound(path, "ページが見つかりません");
}
