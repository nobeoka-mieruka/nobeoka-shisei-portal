/**
 * ページのURL（pathname）から、title・description・canonical・robots・OGP・構造化データを
 * 一意に導出する共通モジュール（静的ページ部分）。
 *
 * - クライアント側（usePageTitle）と、ビルド時のプリレンダリングスクリプトの両方が、
 *   この getSeoForPath（動的セグメントを含むURLは src/lib/seoDetail.ts の getSeoForPath）だけを
 *   情報源として使う。値の二重管理を避けるための唯一の窓口。
 * - 各詳細ページの「該当データが見つからない場合はnoindex」という既存ルールは
 *   src/lib/seoDetail.ts に集約する。
 * - lastmod（dateModified）は呼び出し側（scripts/prerender.mjs）が
 *   scripts/lib/public-routes.mjs で解決した値を渡す。ここでは日付を独自に計算しない
 *   （サイトマップのlastmodと矛盾しないようにするため）。
 *
 * Phase294（TASK-216）：このモジュールは全ページ（トップページを含む）が静的importするため、
 * 共有チャンクとして初期ロードに必ず含まれる。以前は詳細ページ（/members/:id・/questions/:id・
 * /bills/votes/:id など）のSEO導出に使う議案・発言・会議・選挙・人物アーカイブ等のデータ
 * （約1.2MB）もここで読み込んでいたため、一覧・静的ページを開いただけでそれらを取得していた。
 * 詳細ページ用の導出は src/lib/seoDetail.ts へ分離し、動的セグメントを持つルートのページだけが
 * seoDetail を読み込む（対応表の検証：scripts/test-seo-module-split.mjs）。導出ロジックと
 * 出力値は分離前と同一（静的ページは同じ staticPageSeo を両方の getSeoForPath が使う）。
 */
import mayorData from "../data/mayor.json";
import financeDashboardData from "../data/financeDashboard.json";
import mayorEntertainmentExpensesData from "../data/mayorEntertainmentExpenses.json";
import compensationComparisonData from "../data/compensationComparison.json";
import archiveCouncilLeadershipData from "../data/archiveCouncilLeadership.json";
import type {
  CompensationComparisonEntry,
  FinanceDashboardData,
  Mayor,
  MayorEntertainmentExpensesData,
} from "../types";
import type { ArchiveCouncilLeadershipTerm } from "../types/historicalArchive";
import { DEFAULT_DESCRIPTION, DEFAULT_OG_IMAGE, SITE_NAME, SITE_URL } from "../config/site";
import { MAYOR_PROMISE_LEVELS, MAYOR_PROMISE_SCALE_SUMMARY, mayorPromiseCounts } from "./mayorPromiseTerms";
import { getOperatorField, isOperatorConfigured } from "../config/operator";
import { normalizePathname } from "./normalizePathname";
import photoDimensionsData from "../data/photoDimensions.json";

const photoDimensions = photoDimensionsData as Record<string, { width: number; height: number }>;

/** photoUrl（例: "/photos/xxx.webp"）から、実画像の寸法を引く。見つからない場合はundefined。 */
function photoDimensionsFor(photoUrl?: string): { width: number; height: number } | undefined {
  if (!photoUrl) return undefined;
  const filename = photoUrl.split("/").pop();
  return filename ? photoDimensions[filename] : undefined;
}

/** WebSiteとOrganizationを相互参照させるための@id。 */
export const websiteId = `${SITE_URL}/#website`;
export const organizationId = `${SITE_URL}/#organization`;

/** サイト自体のロゴ（実寸法: 1536×1024, public/images/nobeoka-shisei-logo.webp）。 */
const SITE_LOGO = {
  url: `${SITE_URL}/images/nobeoka-shisei-logo.webp`,
  width: 1536,
  height: 1024,
};

/**
 * このサイトが延岡市・延岡市議会が運営する公式サイトではないことを明示する説明文。
 * /about, /editorial-policy に掲載されている文言と一致させている。
 */
const SITE_IDENTITY_DESCRIPTION =
  "延岡市の市長、市議会議員、会派、議会活動、市政に関する情報を市民に分かりやすく伝えることを目的とした情報サイトです。延岡市や延岡市議会が運営する公式サイトではありません。";

const mayor = mayorData as Mayor;
// Phase202：市長公約の3階層（政策分野・個別公約・個別施策）の呼称・件数は
// src/lib/mayorPromiseTerms.ts の単一情報源を使う（meta descriptionへ件数を直書きしない）。
const financeDashboard = financeDashboardData as FinanceDashboardData;
const entertainmentExpenses = mayorEntertainmentExpensesData as MayorEntertainmentExpensesData;
const compensationComparison = compensationComparisonData as CompensationComparisonEntry[];
const archiveCouncilLeadership = archiveCouncilLeadershipData as ArchiveCouncilLeadershipTerm[];

export type Robots = "index, follow" | "noindex, follow" | "noindex, nofollow";

export interface BreadcrumbEntry {
  label: string;
  to?: string;
}

export interface JsonLdEntry {
  id: string;
  data: Record<string, unknown>;
}

export interface SeoResult {
  /** サイト名を付ける前のページ固有タイトル。トップページはundefined。 */
  pageTitle?: string;
  /** サイト名まで含めた完全なタイトル（<title>にそのまま使う）。 */
  fullTitle: string;
  description: string;
  /** 現在のURLパス（クエリ・ハッシュを含まない）。 */
  path: string;
  canonical: string;
  robots: Robots;
  image: string;
  ogType: "website" | "article";
  breadcrumbs: BreadcrumbEntry[];
  jsonLd: JsonLdEntry[];
}

export interface SeoOptions {
  /** サイトマップと同じ情報源（public-routes.mjs）から渡される、このページの最終更新日（YYYY-MM-DD）。 */
  lastmod?: string;
}

function buildFullTitle(pageTitle?: string): string {
  return pageTitle ? `${pageTitle}｜${SITE_NAME}` : SITE_NAME;
}

/** organization名。運営者情報が未設定の場合はサイト名で代用する。 */
export function organizationName(): string {
  return getOperatorField("operatorName") ?? SITE_NAME;
}

function breadcrumbListData(items: BreadcrumbEntry[]): Record<string, unknown> {
  return {
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: item.label,
      ...(item.to ? { item: `${SITE_URL}${item.to}` } : {}),
    })),
  };
}

function breadcrumbJsonLd(items: BreadcrumbEntry[]): JsonLdEntry {
  return {
    id: "breadcrumb-jsonld",
    data: { "@context": "https://schema.org", ...breadcrumbListData(items) },
  };
}

export function personJsonLd(
  id: string,
  name: string,
  url: string,
  sameAs: string[],
  memberOfName?: string,
  photoUrl?: string,
): JsonLdEntry {
  const dims = photoDimensionsFor(photoUrl);
  return {
    id,
    data: {
      "@context": "https://schema.org",
      "@type": "Person",
      name,
      url,
      ...(sameAs.length > 0 ? { sameAs } : {}),
      ...(memberOfName ? { memberOf: { "@type": "Organization", name: memberOfName } } : {}),
      ...(photoUrl && dims
        ? {
            image: {
              "@type": "ImageObject",
              url: `${SITE_URL}${photoUrl}`,
              width: dims.width,
              height: dims.height,
            },
          }
        : {}),
    },
  };
}

/**
 * サイト自体を表すOrganization（運営者個人の氏名などは含めない）。
 * 運営者情報（src/config/operator.ts）が設定されている場合のみ、確認済みの追加項目
 * （連絡先メール・所在地域・開設日・運営目的）を上乗せする。未確認情報は絶対に含めない。
 */
function organizationJsonLd(): JsonLdEntry {
  const data: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": organizationId,
    name: organizationName(),
    url: SITE_URL,
    logo: { "@type": "ImageObject", ...SITE_LOGO },
    description: SITE_IDENTITY_DESCRIPTION,
  };
  if (isOperatorConfigured()) {
    const email = getOperatorField("contactEmail");
    if (email) data.email = email;
    const region = getOperatorField("region");
    if (region) data.areaServed = region;
    const founded = getOperatorField("foundedDate");
    if (founded) data.foundingDate = founded;
    const purpose = getOperatorField("purpose");
    if (purpose) data.description = purpose;
  }
  return { id: "organization-jsonld", data };
}

/** WebSite構造化データ（トップページのみ）。サイト内検索が実在するためSearchActionを付与する。 */
function websiteJsonLd(): JsonLdEntry {
  return {
    id: "website-jsonld",
    data: {
      "@context": "https://schema.org",
      "@type": "WebSite",
      "@id": websiteId,
      name: SITE_NAME,
      url: SITE_URL,
      publisher: { "@id": organizationId },
      potentialAction: {
        "@type": "SearchAction",
        target: {
          "@type": "EntryPoint",
          urlTemplate: `${SITE_URL}/search?q={search_term_string}`,
        },
        "query-input": "required name=search_term_string",
      },
    },
  };
}

interface WebPageInput {
  title: string;
  description: string;
  url: string;
  image: string;
  breadcrumbs: BreadcrumbEntry[];
  datePublished?: string;
  dateModified?: string;
  mainEntity?: Record<string, unknown>;
}

function webPageJsonLd(input: WebPageInput): JsonLdEntry {
  return {
    id: "webpage-jsonld",
    data: {
      "@context": "https://schema.org",
      "@type": "WebPage",
      name: input.title,
      description: input.description,
      url: input.url,
      inLanguage: "ja",
      isPartOf: { "@id": websiteId },
      ...(input.breadcrumbs.length > 0 ? { breadcrumb: breadcrumbListData(input.breadcrumbs) } : {}),
      primaryImageOfPage: { "@type": "ImageObject", url: input.image },
      ...(input.datePublished ? { datePublished: input.datePublished } : {}),
      ...(input.dateModified ? { dateModified: input.dateModified } : {}),
      ...(input.mainEntity ? { mainEntity: input.mainEntity } : {}),
    },
  };
}

interface DatasetInput {
  id: string;
  name: string;
  description: string;
  url: string;
  dateModified?: string;
  temporalCoverage?: string;
}

/**
 * 公開データを一覧・検索できるページ用のDataset構造化データ。
 * 実在しないCSV/JSON/API/ライセンスURLは作らないため、distribution・licenseは設定しない。
 */
export function datasetJsonLd(input: DatasetInput): JsonLdEntry {
  return {
    id: input.id,
    data: {
      "@context": "https://schema.org",
      "@type": "Dataset",
      name: input.name,
      description: input.description,
      url: input.url,
      creator: { "@type": "Organization", "@id": organizationId, name: organizationName() },
      publisher: { "@type": "Organization", "@id": organizationId, name: organizationName() },
      inLanguage: "ja",
      spatialCoverage: "宮崎県延岡市",
      ...(input.temporalCoverage ? { temporalCoverage: input.temporalCoverage } : {}),
      ...(input.dateModified ? { dateModified: input.dateModified } : {}),
    },
  };
}

interface SeoInput {
  path: string;
  /** canonical・og:urlに使うパス。省略時はpathと同じ（/bills→/bills/votesのような、実体の異なるリダイレクト専用ページ用）。 */
  canonicalPath?: string;
  pageTitle?: string;
  description?: string;
  robots?: Robots;
  image?: string;
  ogType?: "website" | "article";
  breadcrumbs?: BreadcrumbEntry[];
  extraJsonLd?: (JsonLdEntry | undefined)[];
  /** WebPage構造化データのdatePublished（確実な根拠がある場合のみ設定）。 */
  datePublished?: string;
  /** WebPageのmainEntity（例：議員詳細ページのPerson）。 */
  mainEntity?: Record<string, unknown>;
  /** WebPage構造化データを出力しない（404ページ・/bills・/search等、索引対象外のページ用）。 */
  skipWebPage?: boolean;
}

export function makeResult(input: SeoInput, options?: SeoOptions): SeoResult {
  const breadcrumbs = input.breadcrumbs ?? [];
  const fullTitle = buildFullTitle(input.pageTitle);
  const description = input.description ?? DEFAULT_DESCRIPTION;
  const canonical = `${SITE_URL}${input.canonicalPath ?? input.path}`;
  const robots = input.robots ?? "index, follow";
  const image = input.image ?? DEFAULT_OG_IMAGE;

  const jsonLd: JsonLdEntry[] = [];
  if (breadcrumbs.length > 0) jsonLd.push(breadcrumbJsonLd(breadcrumbs));
  const skipWebPage = input.skipWebPage ?? robots !== "index, follow";
  if (!skipWebPage) {
    jsonLd.push(
      webPageJsonLd({
        title: fullTitle,
        description,
        url: canonical,
        image,
        breadcrumbs,
        datePublished: input.datePublished,
        dateModified: options?.lastmod,
        mainEntity: input.mainEntity,
      }),
    );
  }
  for (const entry of input.extraJsonLd ?? []) {
    if (entry) jsonLd.push(entry);
  }

  return {
    pageTitle: input.pageTitle,
    fullTitle,
    description,
    path: input.path,
    canonical,
    robots,
    image,
    ogType: input.ogType ?? "website",
    breadcrumbs,
    jsonLd,
  };
}

export function notFound(path: string, pageTitle: string): SeoResult {
  return makeResult({ path, pageTitle, robots: "noindex, nofollow", skipWebPage: true });
}

/** 静的ページ（動的セグメントを含まないページ）のSEO情報。 */
export function staticPageSeo(pathname: string, options?: SeoOptions): SeoResult | undefined {
  const lastmod = options?.lastmod;

  switch (pathname) {
    case "/": {
      const description = DEFAULT_DESCRIPTION;
      return makeResult(
        {
          path: "/",
          pageTitle: "市長・市議会・議案を分かりやすく",
          description,
          breadcrumbs: [],
          extraJsonLd: [
            websiteJsonLd(),
            organizationJsonLd(),
            datasetJsonLd({
              id: "dataset-members-jsonld",
              name: "延岡市議会議員一覧データ",
              description: "延岡市議会の現職議員について、プロフィール、所属会派、所属委員会などを、延岡市議会の公開資料、選挙公報、議員本人が公開するホームページ・SNSなどに基づいて整理した一覧データです。特定の議員や会派に対する評価や採点は含みません。",
              url: `${SITE_URL}/`,
              dateModified: lastmod,
            }),
          ],
        },
        options,
      );
    }

    case "/members/former":
      return makeResult(
        {
          path: "/members/former",
          pageTitle: "元議員（延岡市政アーカイブ）",
          description: "現職ではない過去の延岡市議会議員について、公式資料で確認できた在職・活動の記録を整理しています。",
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "元議員" }],
          extraJsonLd: [
            datasetJsonLd({
              id: "dataset-archive-former-members-jsonld",
              name: "延岡市 元議員データ",
              description: "現職ではない過去の延岡市議会議員について、在職と議会での活動の記録を、公式資料で確認できた範囲で整理したデータです。資料で確認できない項目は推測で補わず、確認中として区別しています。元議員個人に対する評価や採点は含みません。",
              url: `${SITE_URL}/members/former`,
              dateModified: lastmod,
            }),
          ],
        },
        options,
      );

    case "/members/history":
      return makeResult(
        {
          path: "/members/history",
          pageTitle: "議員在籍履歴（延岡市政アーカイブ）",
          description: "会期ごとに、公式資料で在籍が確認できた元議員を整理しています。現在の所属を過去の会期へ遡って適用していません。",
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "議員在籍履歴" }],
        },
        options,
      );

    case "/mayor": {
      const verifiedSns = mayor.sns.filter((s) => s.verificationStatus === "verified").map((s) => s.url);
      const sameAs = [...(mayor.officialUrl ? [mayor.officialUrl] : []), ...verifiedSns];
      const url = `${SITE_URL}/mayor`;
      return makeResult(
        {
          path: "/mayor",
          pageTitle: `延岡市長 ${mayor.name}`,
          description: `延岡市長${mayor.name}氏のプロフィール、経歴、公約（${MAYOR_PROMISE_SCALE_SUMMARY}）、市政方針、資産などの公開を公開資料に基づいて掲載しています。`,
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "市長情報" }],
          extraJsonLd: [personJsonLd("person-jsonld", mayor.name, url, sameAs, undefined, mayor.photoUrl)],
          mainEntity: { "@type": "Person", name: mayor.name, url },
        },
        options,
      );
    }

    case "/mayors":
      return makeResult(
        {
          path: "/mayors",
          pageTitle: "歴代市長（延岡市政アーカイブ）",
          description: "延岡市長の任期・経歴を公式資料で確認できた範囲で整理しています。市長個人への評価・採点は行っていません。",
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "歴代市長" }],
          extraJsonLd: [
            datasetJsonLd({
              id: "dataset-archive-mayors-jsonld",
              name: "延岡市 歴代市長データ",
              description: "延岡市の歴代市長について、任期と経歴を、公式資料で確認できた範囲で整理したデータです。任期の開始・終了などが資料で確認できない場合は推測で補わずに区別しています。市長個人やその市政に対する評価・採点は行っていません。",
              url: `${SITE_URL}/mayors`,
              dateModified: lastmod,
            }),
          ],
        },
        options,
      );

    case "/city-officials":
      return makeResult(
        {
          path: "/city-officials",
          pageTitle: "副市長・教育長・行政委員会委員",
          description:
            "延岡市の副市長・教育長・農業委員会委員など、市長以外の特別職・行政委員会委員のうち、市議会の同意を経て就任したことが公式資料で確認できる現職者を掲載しています。",
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "副市長・教育長・行政委員会委員" }],
          extraJsonLd: [
            datasetJsonLd({
              id: "dataset-city-special-posts-jsonld",
              name: "延岡市 副市長・教育長・行政委員会委員データ",
              description: "延岡市の副市長・教育長・農業委員会委員など、市長以外の特別職と行政委員会委員のうち、市議会の同意を経て就任したことが公式資料で確認できる現職者を整理したデータです。同意を確認できない人物は掲載していません。",
              url: `${SITE_URL}/city-officials`,
              dateModified: lastmod,
            }),
          ],
        },
        options,
      );

    case "/public-comments":
      return makeResult(
        {
          path: "/public-comments",
          pageTitle: "パブリックコメント（意見募集）",
          description:
            "延岡市が計画や条例の案について市民から意見を募集するパブリックコメントの一覧です。募集期間・所管課・対象資料・結果を、延岡市公式ホームページの運用状況一覧に基づいて整理しています。",
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "パブリックコメント（意見募集）" }],
          extraJsonLd: [
            datasetJsonLd({
              id: "dataset-public-comments-jsonld",
              name: "延岡市 パブリックコメント（意見募集）データ",
              description:
                "延岡市が実施したパブリックコメント（意見募集）の募集期間・所管課・対象資料・結果を、延岡市公式ホームページに基づいて整理したデータです。",
              url: `${SITE_URL}/public-comments`,
              dateModified: lastmod,
            }),
          ],
        },
        options,
      );

    case "/people":
      return makeResult(
        {
          path: "/people",
          pageTitle: "人物から探す",
          description: "現職議員・元議員・市長を横断して、関連する政策・議案・条例・請願・陳情をまとめて確認できます。",
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "人物から探す" }],
        },
        options,
      );

    case "/policies":
      return makeResult(
        {
          path: "/policies",
          pageTitle: "政策（延岡市政アーカイブ）",
          description: "市長・議員・会派・市の政策を、公式資料の原文と出典に基づいて整理しています。達成・未達成の独自判定や優劣評価は行っていません。",
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "政策" }],
          extraJsonLd: [
            datasetJsonLd({
              id: "dataset-archive-policies-jsonld",
              name: "延岡市政 政策データ",
              description: "延岡市長、市議会議員、会派、延岡市が示した政策を、公式資料の原文と出典に基づいて発信者ごとに整理したデータです。政策の達成・未達成についての独自の判定や、政策どうしの優劣の評価は行っていません。",
              url: `${SITE_URL}/policies`,
              dateModified: lastmod,
            }),
          ],
        },
        options,
      );

    case "/mayor/policy-progress":
      return makeResult(
        {
          path: "/mayor/policy-progress",
          pageTitle: "市長公約の進捗状況",
          description: `延岡市長の公約（${MAYOR_PROMISE_SCALE_SUMMARY}）について、現在の状況、確認できた取組、根拠資料をキーワード・政策分野・進捗状況などで検索できます。`,
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "市長公約の進捗状況" }],
          extraJsonLd: [
            datasetJsonLd({
              id: "dataset-policy-progress-jsonld",
              name: "市長公約の進捗状況データ",
              description: `市長の${MAYOR_PROMISE_LEVELS.promise.label}${mayorPromiseCounts.promise}件ごとの進捗状況・根拠資料と、その内訳である${MAYOR_PROMISE_LEVELS.measure.label}${mayorPromiseCounts.measure}件を、${MAYOR_PROMISE_LEVELS.policyArea.label}${mayorPromiseCounts.policyArea}件に分けて整理したデータです。`,
              url: `${SITE_URL}/mayor/policy-progress`,
              dateModified: lastmod,
            }),
          ],
        },
        options,
      );

    case "/mayor/entertainment-expenses":
      return makeResult(
        {
          path: "/mayor/entertainment-expenses",
          pageTitle: "市長交際費",
          description: `${entertainmentExpenses.fiscalYearLabel}の市長交際費について、公式資料に基づく支出明細と月別・区分別の合計を掲載しています。`,
          breadcrumbs: [
            { label: "ホーム", to: "/" },
            { label: "市長情報", to: "/mayor" },
            { label: "市長交際費" },
          ],
          extraJsonLd: [
            datasetJsonLd({
              id: "dataset-entertainment-expenses-jsonld",
              name: "市長交際費データ",
              description: `${entertainmentExpenses.fiscalYearLabel}の延岡市長の交際費について、延岡市が公表した支出明細と、月別・区分別の合計額を整理したデータです。金額は公表資料の数値をそのまま掲載し、公表されていない支出や内訳を推測で補っていません。`,
              url: `${SITE_URL}/mayor/entertainment-expenses`,
              dateModified: lastmod,
              temporalCoverage: entertainmentExpenses.fiscalYear,
            }),
          ],
        },
        options,
      );

    case "/mayor/press-conferences":
      return makeResult(
        {
          path: "/mayor/press-conferences",
          pageTitle: "市長定例記者会見",
          description: "延岡市長の定例記者会見の発表事項を、延岡市公式ホームページに基づいて開催日順に整理しています。",
          breadcrumbs: [
            { label: "ホーム", to: "/" },
            { label: "市長情報", to: "/mayor" },
            { label: "市長定例記者会見" },
          ],
        },
        options,
      );

    case "/political-funds":
      return makeResult(
        {
          path: "/political-funds",
          pageTitle: "政治資金収支報告書",
          description:
            "政治資金規正法に基づき政治団体が公表した収支報告書の内容を、総務省・宮崎県選挙管理委員会等の公式資料に基づいて整理しています。",
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "政治資金収支報告書" }],
        },
        options,
      );

    case "/political-funds/search":
      return makeResult(
        {
          path: "/political-funds/search",
          pageTitle: "政治資金の明細検索",
          description:
            "宮崎県選挙管理委員会が公表した政治資金収支報告書の明細（寄附・支出の相手先、金額、日付、目的）を、人物名・企業名・政治団体名・費目・年・金額で検索できます。",
          breadcrumbs: [
            { label: "ホーム", to: "/" },
            { label: "政治資金収支報告書", to: "/political-funds" },
            { label: "明細検索" },
          ],
        },
        options,
      );

    case "/council-minutes":
      return makeResult(
        {
          path: "/council-minutes",
          pageTitle: "会議録の収録台帳",
          description:
            "延岡市議会の本会議の会議録が、公式の会議録検索システムでどの会期・どの日の分まで公開されているかを年ごとに一覧にし、各日の公式会議録へリンクしています。会議録の本文は当サイトでは公開していません。",
          breadcrumbs: [
            { label: "ホーム", to: "/" },
            { label: "定例会・議会資料", to: "/council-documents" },
            { label: "会議録の収録台帳" },
          ],
          extraJsonLd: [
            datasetJsonLd({
              id: "dataset-council-minutes-ledger-jsonld",
              name: "延岡市議会 会議録の収録台帳データ",
              description:
                "延岡市議会 会議録検索システムの一覧から、平成12年以降の本会議の会期名・定例会／臨時会の区分・本会議日と公式会議録へのリンクを整理した台帳データです。会議録の本文は含まず、当サイトの会期ページとの対応は本会議日が一致するものだけを記録しています。",
              url: `${SITE_URL}/council-minutes`,
              dateModified: lastmod,
            }),
          ],
        },
        options,
      );

    case "/council-minutes/search":
      return makeResult(
        {
          path: "/council-minutes/search",
          pageTitle: "会議録検索（発言者・会議日・会期）",
          description:
            "延岡市議会の本会議の会議録（平成12年以降）から、会議日・会期・発言者・発言当時の役職・議案番号で発言を探し、公式の会議録検索システムの該当箇所へ移動できます。発言の本文は表示していません。",
          breadcrumbs: [
            { label: "ホーム", to: "/" },
            { label: "定例会・議会資料", to: "/council-documents" },
            { label: "会議録の収録台帳", to: "/council-minutes" },
            { label: "会議録検索" },
          ],
        },
        options,
      );

    case "/companies":
      return makeResult(
        {
          path: "/companies",
          pageTitle: "政治資金の取引先（企業）",
          description:
            "政治資金収支報告書の明細に記載された企業を、原本で照合した範囲で一覧にしています。法人番号は国税庁の法人番号公表サイトで名称と所在地が一致した場合だけ確認済みとしています。",
          breadcrumbs: [
            { label: "ホーム", to: "/" },
            { label: "政治資金収支報告書", to: "/political-funds" },
            { label: "取引先（企業）" },
          ],
          extraJsonLd: [
            datasetJsonLd({
              id: "dataset-companies-jsonld",
              name: "政治資金収支報告書に記載された企業の一覧データ",
              description:
                "宮崎県選挙管理委員会が公表した政治資金収支報告書の明細から、取引先の企業を原本で照合して整理した一覧データです。法人番号・本店所在地（市区町村まで）は国税庁の法人番号公表サイトで確認できた企業だけに記載し、確認できない企業は未確認としています。",
              url: `${SITE_URL}/companies`,
              dateModified: lastmod,
            }),
          ],
        },
        options,
      );

    case "/designated-managers":
      return makeResult(
        {
          path: "/designated-managers",
          pageTitle: "指定管理者の指定（施設ごと）",
          description:
            "延岡市議会で議決された指定管理者の指定の議案を施設ごとに整理しています。団体名は会議録の市長の提案理由説明で確認できたものだけを掲載し、監査報告書での記載も併記しています。",
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "指定管理者の指定" }],
        },
        options,
      );

    case "/subsidies":
      return makeResult(
        {
          path: "/subsidies",
          pageTitle: "負担金・補助金・交付金（令和8年度当初予算）",
          description:
            "延岡市の令和8年度予算編成概要に掲載された負担金・補助金・交付金の明細（事項名と当初予算額）を、会計ごとの合計と照合して整理しています。交付の実績ではなく予算額です。",
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "負担金・補助金・交付金" }],
        },
        options,
      );

    case "/plans":
      return makeResult(
        {
          path: "/plans",
          pageTitle: "行政計画と行政評価",
          description:
            "延岡市の公式ホームページに掲載された主な行政計画（計画名・計画期間・担当課）と、公表されている行政評価（行財政改革の進捗評価・総合戦略KPIの効果検証）の結果を整理しています。",
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "行政計画と行政評価" }],
        },
        options,
      );

    case "/audits":
      return makeResult(
        {
          path: "/audits",
          pageTitle: "監査結果（延岡市監査委員）",
          description:
            "延岡市監査委員が公表した定期監査報告書・財政援助団体等監査報告書・健全化判断比率等審査意見書について、部局・課ごとの監査結果と指摘事項の見出し・件数・措置日を公式PDFの記載どおりに整理しています。",
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "監査結果" }],
          extraJsonLd: [
            datasetJsonLd({
              id: "dataset-audits-jsonld",
              name: "延岡市の監査結果の一覧データ",
              description:
                "延岡市監査委員が公表した監査報告書から、監査の対象（部局・課・団体）ごとの結果、指摘事項の見出し・件数、措置日を構造化したデータです。指摘事項は事務処理の改善を求めたもので、違法行為の認定ではありません。",
              url: `${SITE_URL}/audits`,
              dateModified: lastmod,
            }),
          ],
        },
        options,
      );

    case "/bids":
      return makeResult(
        {
          path: "/bids",
          pageTitle: "入札結果（建設工事・測量・建設コンサルタント等）",
          description:
            "延岡市が公表した入札結果表（令和7年度・令和8年度、建設工事・測量・建設コンサルタント等）から、案件名・入札方法・落札者・入札金額・予定価格などを公式PDFの記載どおりに整理しています。",
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "入札結果" }],
          extraJsonLd: [
            datasetJsonLd({
              id: "dataset-bids-jsonld",
              name: "延岡市の入札結果（建設工事等）の一覧データ",
              description:
                "延岡市（契約管理課）が公表した入札結果表のPDFから、案件名・担当課・入札方法・結果・落札者・入札金額・落札金額・入札書比較価格・最低制限価格・予定価格・入札者の一覧を、PDFの記載どおりに構造化したデータです。落札率は当サイトで計算しています。",
              url: `${SITE_URL}/bids`,
              dateModified: lastmod,
            }),
          ],
        },
        options,
      );

    case "/committees":
      return makeResult(
        {
          path: "/committees",
          pageTitle: "委員会一覧",
          description:
            "延岡市議会の常任委員会・議会運営委員会・特別委員会の委員名簿を、延岡市議会公式ホームページの公表資料に基づいて整理しています。",
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "委員会一覧" }],
        },
        options,
      );

    case "/committees/leadership-history":
      return makeResult(
        {
          path: "/committees/leadership-history",
          pageTitle: "歴代議長・副議長（2001〜2012年分）",
          description: `延岡市議会の歴代議長・副議長を、延岡市公式ホームページが公開する延岡市史（市制80周年記念10年史）に基づいて整理しています。現時点では2001〜2012年分（議長${archiveCouncilLeadership.filter((t) => t.role === "議長").length}件・副議長${archiveCouncilLeadership.filter((t) => t.role === "副議長").length}件）のみの収録で、それ以前・それ以降は調査中です。`,
          breadcrumbs: [
            { label: "ホーム", to: "/" },
            { label: "委員会一覧", to: "/committees" },
            { label: "歴代議長・副議長" },
          ],
        },
        options,
      );

    case "/elections":
      return makeResult(
        {
          path: "/elections",
          pageTitle: "選挙結果一覧",
          description:
            "延岡市長選挙・延岡市議会議員選挙の候補者名・党派・得票数・当落・投票率を、延岡市選挙管理委員会等の公表資料に基づいて整理しています。",
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "選挙結果一覧" }],
        },
        options,
      );

    case "/city-organization":
      return makeResult(
        {
          path: "/city-organization",
          pageTitle: "延岡市役所の組織一覧",
          description:
            "延岡市役所の部・課・室・センターの所管・電話番号・所在地を、延岡市公式ホームページ「組織でさがす」の公表内容に基づいて整理しています。",
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "延岡市役所の組織一覧" }],
        },
        options,
      );

    case "/finance":
      return makeResult(
        {
          path: "/finance",
          pageTitle: "延岡市の財政",
          description: `${financeDashboard.fiscalYearLabel}の一般会計の歳入・歳出構成、基金残高、人口推移、財政指標を公開資料に基づいて整理しています。`,
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "延岡市の財政" }],
          extraJsonLd: [
            datasetJsonLd({
              id: "dataset-finance-jsonld",
              name: "延岡市の財政データ",
              description: `延岡市の財政の概要として、${financeDashboard.fiscalYearLabel}の一般会計の歳入・歳出の構成、基金残高、人口の推移、財政指標を、公開資料に基づいて整理したデータです。予算と決算、年度と基準日を区別し、確認できない数値は推測で補っていません。`,
              url: `${SITE_URL}/finance`,
              dateModified: lastmod,
              temporalCoverage: financeDashboard.fiscalYear,
            }),
          ],
        },
        options,
      );

    case "/finance/budget":
      return makeResult(
        {
          path: "/finance/budget",
          pageTitle: "予算・決算規模の推移（延岡市政アーカイブ）",
          description: "延岡市の一般会計当初予算・補正後予算・決算額を、年度ごとに区別して整理しています。予算と決算は別の数値として扱っています。",
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "延岡市の財政", to: "/finance" }, { label: "予算・決算規模の推移" }],
          extraJsonLd: [
            datasetJsonLd({
              id: "dataset-finance-budget-jsonld",
              name: "延岡市 予算・決算規模の年度別データ",
              description: "延岡市の一般会計について、当初予算額、補正後予算額、決算額を年度ごとに区別して整理した時系列データです。予算と決算は別の数値として扱い、延岡市の公表資料に基づいて掲載しています。資料で確認できない年度の数値は推測で補っていません。",
              url: `${SITE_URL}/finance/budget`,
              dateModified: lastmod,
            }),
          ],
        },
        options,
      );

    case "/finance/debt":
      return makeResult(
        {
          path: "/finance/debt",
          pageTitle: "市債の推移（延岡市政アーカイブ）",
          description: "延岡市の市債発行額・年度末残高を、区分（一般会計・普通会計・特別会計・企業会計・一人当たり）ごとに整理しています。",
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "延岡市の財政", to: "/finance" }, { label: "市債の推移" }],
          extraJsonLd: [
            datasetJsonLd({
              id: "dataset-finance-debt-jsonld",
              name: "延岡市 市債の年度別データ",
              description: "延岡市の市債について、年度ごとの発行額と年度末残高を、一般会計・普通会計・特別会計・企業会計の区分別と、市民一人当たりの額に分けて整理した時系列データです。延岡市の公表資料に基づき、区分の異なる数値を混同しないようにしています。",
              url: `${SITE_URL}/finance/debt`,
              dateModified: lastmod,
            }),
          ],
        },
        options,
      );

    case "/finance/funds":
      return makeResult(
        {
          path: "/finance/funds",
          pageTitle: "基金残高の推移（延岡市政アーカイブ）",
          description: "延岡市の年度末基金残高（財源調整用基金・その他特定目的基金等）を、年度ごとに整理しています。",
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "延岡市の財政", to: "/finance" }, { label: "基金残高の推移" }],
          extraJsonLd: [
            datasetJsonLd({
              id: "dataset-finance-funds-jsonld",
              name: "延岡市 基金残高の年度別データ",
              description: "延岡市の年度末時点の基金残高を、財源調整用基金、その他の特定目的基金などの区分ごとに、年度別に整理した時系列データです。延岡市の公表資料に基づく数値を掲載し、資料で確認できない年度や区分の残高は推測で補っていません。",
              url: `${SITE_URL}/finance/funds`,
              dateModified: lastmod,
            }),
          ],
        },
        options,
      );

    case "/finance/forest-environment-tax":
      return makeResult(
        {
          path: "/finance/forest-environment-tax",
          pageTitle: "森林環境譲与税の使途",
          description:
            "延岡市が国から受け取った森林環境譲与税の年度別の譲与額と、令和7年度の使途（森林整備・人材育成・木材利用の事業別決算）を、市の公表資料の数値のまま整理しています。",
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "延岡市の財政", to: "/finance" }, { label: "森林環境譲与税の使途" }],
          extraJsonLd: [
            datasetJsonLd({
              id: "dataset-finance-forest-environment-tax-jsonld",
              name: "延岡市 森林環境譲与税の譲与額と使途",
              description: "延岡市が国から受け取った森林環境譲与税について、年度別の譲与額と、令和7年度の使途（森林整備・人材育成・木材利用の事業別決算）を、市の公表資料の数値のまま整理したデータです。使途の内訳は、公表資料で確認できた年度の分だけを掲載しています。",
              url: `${SITE_URL}/finance/forest-environment-tax`,
              dateModified: lastmod,
            }),
          ],
        },
        options,
      );

    case "/compare":
      return makeResult(
        {
          path: "/compare",
          pageTitle: "市政アーカイブの比較",
          description: "歴代市長・年度別財政（人口・予算・市債・基金）を、最大4件まで選んで比較できます。点数化や優劣判定は行いません。",
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "市政アーカイブの比較" }],
        },
        options,
      );

    case "/compare/mayors":
      // 選択した市長によって内容が変わり続けるページのため、常にnoindexにする。
      return makeResult(
        {
          path: "/compare/mayors",
          pageTitle: "歴代市長の比較",
          description: "歴代市長を最大4名まで選んで、任期・就任回数・出典を比較できます。",
          robots: "noindex, follow",
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "市政アーカイブの比較", to: "/compare" }, { label: "歴代市長の比較" }],
          skipWebPage: true,
        },
        options,
      );

    case "/compare/members":
      // 選択した議員によって内容が変わり続けるページのため、常にnoindexにする。
      return makeResult(
        {
          path: "/compare/members",
          pageTitle: "議員の比較",
          description: "現職議員・元議員を横断して最大4名まで選び、会派・在籍状況・関連する政策や議案の件数を比較できます。",
          robots: "noindex, follow",
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "市政アーカイブの比較", to: "/compare" }, { label: "議員の比較" }],
          skipWebPage: true,
        },
        options,
      );

    case "/compare/policies":
      // 選択した政策によって内容が変わり続けるページのため、常にnoindexにする。
      return makeResult(
        {
          path: "/compare/policies",
          pageTitle: "政策の比較",
          description: "市長・議員・会派・市の政策を最大4件まで選んで、所有者・テーマ・状況を比較できます。",
          robots: "noindex, follow",
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "市政アーカイブの比較", to: "/compare" }, { label: "政策の比較" }],
          skipWebPage: true,
        },
        options,
      );

    case "/compare/finance":
      // 選択した年度によって内容が変わり続けるページのため、常にnoindexにする。
      return makeResult(
        {
          path: "/compare/finance",
          pageTitle: "年度別財政の比較",
          description: "人口・予算・市債・基金・財政健全化判断比率を、最大4年度まで選んで比較できます。",
          robots: "noindex, follow",
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "市政アーカイブの比較", to: "/compare" }, { label: "年度別財政の比較" }],
          skipWebPage: true,
        },
        options,
      );

    case "/compare/population":
      // 選択した年度によって内容が変わり続けるページのため、常にnoindexにする。
      return makeResult(
        {
          path: "/compare/population",
          pageTitle: "人口の比較",
          description: "延岡市の人口・世帯数を、最大4年度まで選んで比較できます。",
          robots: "noindex, follow",
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "市政アーカイブの比較", to: "/compare" }, { label: "人口の比較" }],
          skipWebPage: true,
        },
        options,
      );

    case "/compare/budget":
      // 選択した年度によって内容が変わり続けるページのため、常にnoindexにする。
      return makeResult(
        {
          path: "/compare/budget",
          pageTitle: "予算・決算の比較",
          description: "一般会計の当初予算・補正後予算・決算額を、最大4年度まで選んで比較できます。",
          robots: "noindex, follow",
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "市政アーカイブの比較", to: "/compare" }, { label: "予算・決算の比較" }],
          skipWebPage: true,
        },
        options,
      );

    case "/compare/debt":
      // 選択した年度によって内容が変わり続けるページのため、常にnoindexにする。
      return makeResult(
        {
          path: "/compare/debt",
          pageTitle: "市債の比較",
          description: "市債発行額・年度末残高（区分別）を、最大4年度まで選んで比較できます。",
          robots: "noindex, follow",
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "市政アーカイブの比較", to: "/compare" }, { label: "市債の比較" }],
          skipWebPage: true,
        },
        options,
      );

    case "/compare/funds":
      // 選択した年度によって内容が変わり続けるページのため、常にnoindexにする。
      return makeResult(
        {
          path: "/compare/funds",
          pageTitle: "基金の比較",
          description: "年度末の基金残高（財源調整用基金・その他特定目的基金）を、最大4年度まで選んで比較できます。",
          robots: "noindex, follow",
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "市政アーカイブの比較", to: "/compare" }, { label: "基金の比較" }],
          skipWebPage: true,
        },
        options,
      );

    case "/compare/municipalities":
      return makeResult(
        {
          path: "/compare/municipalities",
          pageTitle: "延岡市と宮崎県内5市の比較",
          description: "延岡市と宮崎市・都城市・日向市・日南市・小林市・西都市の人口、議員報酬、財政指標等を、公式資料で確認できた範囲で比較します。",
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "市政アーカイブの比較", to: "/compare" }, { label: "延岡市と宮崎県内5市の比較" }],
        },
        options,
      );

    case "/compare/similar-municipalities":
      return makeResult(
        {
          path: "/compare/similar-municipalities",
          pageTitle: "類似団体（Ⅲ－３）財政比較",
          description: "延岡市が属する総務省の類似団体区分「Ⅲ－３」（人口・産業構造が近い全国59自治体）と、財政力指数・経常収支比率・実質公債費比率・将来負担比率等を同一年度・同一定義で比較します。",
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "市政アーカイブの比較", to: "/compare" }, { label: "類似団体（Ⅲ－３）財政比較" }],
        },
        options,
      );

    case "/timeline":
      return makeResult(
        {
          path: "/timeline",
          pageTitle: "市政の流れ・年表",
          description: "延岡市の選挙、市長就任、議会の開会、一般質問、議案の提出と議決、予算、決算、委員会、行政資料の公開を、公式資料で確認できた範囲で月ごとに時間順で確認できます。",
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "市政の流れ・年表" }],
        },
        options,
      );

    case "/history":
      return makeResult(
        {
          path: "/history",
          pageTitle: "延岡市政90年の歴史年表（市制施行〜現在）",
          description:
            "1933年の市制施行から現在までの延岡市政の歩みを、市制施行、合併、市庁舎、災害、公共事業等の出来事と歴代市長、人口の推移とあわせて年代順に整理しています。延岡市公式資料で確認できる範囲のみ掲載。",
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "市政年表" }],
          extraJsonLd: [
            datasetJsonLd({
              id: "dataset-civic-timeline-jsonld",
              name: "延岡市政90年 市政年表データ",
              description: "延岡市公式資料で確認できる、市制施行・合併・市庁舎・行政組織・災害・公共事業等の主な出来事と、歴代市長・人口推移のデータです。",
              url: `${SITE_URL}/history`,
              dateModified: options?.lastmod,
            }),
          ],
        },
        options,
      );

    case "/dashboard":
      return makeResult(
        {
          path: "/dashboard",
          pageTitle: "市政データダッシュボード",
          description: `延岡市議会議員、議案、市長公約（${MAYOR_PROMISE_SCALE_SUMMARY}）などの登録件数や構成を、データから自動集計して確認できます。`,
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "ダッシュボード" }],
          extraJsonLd: [
            datasetJsonLd({
              id: "dataset-dashboard-jsonld",
              name: "延岡市政データダッシュボード集計データ",
              description: `延岡市議会議員、議案、市長公約（${MAYOR_PROMISE_SCALE_SUMMARY}）などの登録件数・構成を自動集計したデータです。`,
              url: `${SITE_URL}/dashboard`,
              dateModified: lastmod,
            }),
          ],
        },
        options,
      );

    case "/compensation": {
      const referenceDate = compensationComparison.find((c) => c.municipality === "延岡市")?.referenceDate;
      return makeResult(
        {
          path: "/compensation",
          pageTitle: "市長・市議会議員の報酬",
          description: "延岡市長、議長、副議長、市議会議員の月額報酬、期末手当、年間見込額、算出根拠を掲載しています。",
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "報酬" }],
          extraJsonLd: [
            datasetJsonLd({
              id: "dataset-compensation-jsonld",
              name: "市長・市議会議員の報酬比較データ",
              description: "延岡市長・議長・副議長・市議会議員の給料・報酬の月額、期末手当、年間支給見込額とその算出根拠を、宮崎県内・近隣自治体と比較できるように整理したデータです。月額と年額を区別し、基準日を明記しています。退職手当・旅費などは含みません。",
              url: `${SITE_URL}/compensation`,
              dateModified: lastmod,
              temporalCoverage: referenceDate,
            }),
          ],
        },
        options,
      );
    }

    case "/city-guide":
      return makeResult(
        {
          path: "/city-guide",
          pageTitle: "延岡市役所 どこに行けばいい？診断｜相談先の課を簡単検索",
          description:
            "延岡市で困った時、どこの課に相談すればよいか質問に答えるだけで確認できます。福祉、子育て、高齢者、防災、生活相談など、市役所の相談窓口を分かりやすく案内します。",
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "市役所案内" }],
        },
        options,
      );

    case "/bills":
      // フェーズ7：議案アーカイブ（一覧）。議員別賛否そのものは既存/bills/votesが専用ルートとして扱う。
      return makeResult(
        {
          path: "/bills",
          pageTitle: "議案アーカイブ",
          description: "延岡市議会に提出された議案を、公式資料の原文と出典に基づいて整理しています。議員別の賛否は議案ごとの賛否ページでご確認いただけます。",
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "議案アーカイブ" }],
          extraJsonLd: [
            datasetJsonLd({
              id: "dataset-archive-bills-jsonld",
              name: "延岡市議会 議案アーカイブデータ",
              description: "延岡市議会に提出された議案について、件名や審議の結果などを、公式資料の原文と出典に基づいて整理したアーカイブデータです。議員ごとの賛成・反対は、議案ごとの賛否のデータで別に整理しています。議案の内容に対する独自の評価は含みません。",
              url: `${SITE_URL}/bills`,
              dateModified: lastmod,
            }),
          ],
        },
        options,
      );

    case "/ordinances":
      return makeResult(
        {
          path: "/ordinances",
          pageTitle: "条例アーカイブ",
          description: "延岡市の条例の制定・改正・廃止を、公式資料の原文と出典に基づいて整理しています。",
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "条例アーカイブ" }],
          extraJsonLd: [
            datasetJsonLd({
              id: "dataset-archive-ordinances-jsonld",
              name: "延岡市 条例アーカイブデータ",
              description: "延岡市の条例について、制定・改正・廃止の経過を、公式資料の原文と出典に基づいて整理したアーカイブデータです。資料で確認できない経過は推測で補わずに区別しています。条例の内容に対する独自の評価や採点は含みません。",
              url: `${SITE_URL}/ordinances`,
              dateModified: lastmod,
            }),
          ],
        },
        options,
      );

    case "/petitions":
      return makeResult(
        {
          path: "/petitions",
          pageTitle: "請願アーカイブ",
          description: "延岡市議会へ提出された請願の審査状況を、公式資料の原文と出典に基づいて整理しています。",
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "請願アーカイブ" }],
          extraJsonLd: [
            datasetJsonLd({
              id: "dataset-archive-petitions-jsonld",
              name: "延岡市議会 請願アーカイブデータ",
              description: "延岡市議会へ提出された請願について、件名と審査の状況・結果を、延岡市議会の公式資料の原文と出典に基づいて整理したアーカイブデータです。請願の内容への賛否や評価は加えず、資料で確認できない審査状況は推測で補っていません。",
              url: `${SITE_URL}/petitions`,
              dateModified: lastmod,
            }),
          ],
        },
        options,
      );

    case "/requests":
      return makeResult(
        {
          path: "/requests",
          pageTitle: "陳情アーカイブ",
          description: "延岡市議会へ提出された陳情の審査状況を、公式資料の原文と出典に基づいて整理しています。",
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "陳情アーカイブ" }],
          extraJsonLd: [
            datasetJsonLd({
              id: "dataset-archive-requests-jsonld",
              name: "延岡市議会 陳情アーカイブデータ",
              description: "延岡市議会へ提出された陳情について、件名と審査の状況・結果を、延岡市議会の公式資料の原文と出典に基づいて整理したアーカイブデータです。陳情の内容への賛否や評価は加えず、資料で確認できない審査状況は推測で補っていません。",
              url: `${SITE_URL}/requests`,
              dateModified: lastmod,
            }),
          ],
        },
        options,
      );

    case "/bills/votes":
      return makeResult(
        {
          path: "/bills/votes",
          pageTitle: "議案ごとの賛否",
          description: "延岡市議会に提出された議案の概要、採決結果、議員ごとの賛成・反対などを確認できます。",
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "議案ごとの賛否" }],
          extraJsonLd: [
            datasetJsonLd({
              id: "dataset-bills-jsonld",
              name: "延岡市議会 議案ごとの賛否データ",
              description: "延岡市議会に提出された議案ごとに、議案の概要、採決結果、議員ごとの賛成・反対を、延岡市議会の公式資料に基づいて整理したデータです。議員個人の賛否が資料で確認できない議案は、推測で補わずに未確認として区別しています。",
              url: `${SITE_URL}/bills/votes`,
              dateModified: lastmod,
            }),
          ],
        },
        options,
      );

    case "/council-documents":
      return makeResult(
        {
          path: "/council-documents",
          pageTitle: "延岡市議会の定例会・議会資料",
          description:
            "延岡市議会の定例会・臨時会ごとに、議案、審議結果、請願・陳情、会議録、市議会だよりなどの公式PDF資料を整理して掲載しています。",
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "定例会・議会資料" }],
          extraJsonLd: [
            datasetJsonLd({
              id: "dataset-council-documents-jsonld",
              name: "延岡市議会 定例会・議会資料データ",
              description: "延岡市議会の定例会・臨時会ごとに、議案、審議結果、請願・陳情、会議録、市議会だよりなどの公式PDF資料を整理した一覧データです。資料の原本は再配布せず、延岡市・延岡市議会の公式ホームページへのリンクで案内しています。",
              url: `${SITE_URL}/council-documents`,
              dateModified: lastmod,
            }),
          ],
        },
        options,
      );

    case "/questions":
      return makeResult(
        {
          path: "/questions",
          pageTitle: "一般質問データベース",
          description: "延岡市議会の一般質問を議員別、テーマ別、年度別に検索できます。質問項目・要約・出典を掲載しています。",
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "一般質問データベース" }],
          extraJsonLd: [
            datasetJsonLd({
              id: "dataset-questions-jsonld",
              name: "延岡市議会 一般質問データベース",
              description: "延岡市議会の一般質問について、質問した議員、テーマ、年度ごとに、質問項目・要約・出典を整理したデータベースです。議員別・テーマ別・年度別に検索でき、公式会議録などで確認できない内容は推測で補っていません。",
              url: `${SITE_URL}/questions`,
              dateModified: lastmod,
            }),
          ],
        },
        options,
      );

    case "/themes":
      return makeResult(
        {
          path: "/themes",
          pageTitle: "テーマから見る延岡市政",
          description: "子育て・福祉・防災・財政などのテーマごとに、延岡市議会の一般質問・議案・議決結果・市長公約・予算の事業・委員会の資料をまとめて確認できます。",
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "テーマから見る延岡市政" }],
          extraJsonLd: [
            datasetJsonLd({
              id: "dataset-themes-jsonld",
              name: "延岡市議会 一般質問テーマ別データ",
              description: "延岡市議会の一般質問・質疑を、子育て・福祉・防災・財政などのテーマごとに、公式会議録本文から確認できた範囲で分類したデータです。テーマごとに、関連する議案・議決結果・市長公約・予算の事業・委員会の資料もあわせて確認できます。",
              url: `${SITE_URL}/themes`,
              dateModified: lastmod,
            }),
          ],
        },
        options,
      );

    case "/executive-answers":
      return makeResult(
        {
          path: "/executive-answers",
          pageTitle: "市長・執行部答弁の検索",
          description: "延岡市長、副市長、教育長、部長などの答弁を、公式会議録本文から確認できた範囲で横断検索できます。",
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "市長・執行部答弁の検索" }],
          extraJsonLd: [
            datasetJsonLd({
              id: "dataset-executive-answers-jsonld",
              name: "延岡市長・執行部答弁データ",
              description: "延岡市議会での延岡市長、副市長、教育長、部長などの答弁を、公式会議録本文から確認できた範囲で整理し、横断検索できるようにしたデータです。会議録で確認できない内容は含めず、答弁への評価や採点も行っていません。",
              url: `${SITE_URL}/executive-answers`,
              dateModified: lastmod,
            }),
          ],
        },
        options,
      );

    case "/about":
      return makeResult(
        {
          path: "/about",
          pageTitle: "このサイトについて",
          description:
            "延岡市政見える化ポータルを運営する「のべおか市政データラボ」の運営目的、情報源、政治的中立性、訂正方針、個人情報の取り扱いについて説明します。",
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "このサイトについて" }],
          extraJsonLd: [organizationJsonLd()],
        },
        options,
      );

    case "/editorial-policy":
      return makeResult(
        {
          path: "/editorial-policy",
          pageTitle: "編集方針・情報源",
          description: "延岡市政見える化ポータルの編集方針、情報源、政治的中立性、訂正・更新方針について説明しています。",
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "編集方針・情報源" }],
        },
        options,
      );

    case "/contact":
      return makeResult(
        {
          path: "/contact",
          pageTitle: "情報提供・訂正依頼",
          description: "掲載内容の誤りのご指摘や、新しい公開資料の情報提供を受け付ける窓口です。",
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "情報提供・訂正依頼" }],
        },
        options,
      );

    case "/data-status":
      return makeResult(
        {
          path: "/data-status",
          pageTitle: "データ収録状況",
          description:
            "延岡市政見える化ポータルが登録している議員・元議員・歴代市長・議案・条例・請願・陳情・政策・財政・一般質問等の収録件数と確認状況を、既存データから自動集計して表示します。",
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "データ収録状況" }],
        },
        options,
      );

    case "/methodology/council-activity":
      return makeResult(
        {
          path: "/methodology/council-activity",
          pageTitle: "議会活動の記録の算定方法",
          description:
            "議員詳細ページに表示している議会活動の記録について、対象資料・対象期間・一般質問実施率と再質問確認率の算定方法・欠損データの扱い・議長在任期間の扱いを説明します。総合点や順位付けは行っていません。",
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "議会活動の記録の算定方法" }],
        },
        options,
      );

    case "/council-activity":
      return makeResult(
        {
          path: "/council-activity",
          pageTitle: "延岡市議会 議員活動バロメーター",
          description:
            "延岡市議会議員の一般質問、議会内発言、請願・提案等、情報発信、出席状況を公開資料から可視化しています。議員の能力や政策の質を評価するものではありません。",
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "議員活動バロメーター" }],
        },
        options,
      );

    case "/council-activity/history":
      return makeResult(
        {
          path: "/council-activity/history",
          pageTitle: "元議員の活動履歴（参考情報）",
          description:
            "現職ではない元延岡市議会議員について、在職期間内に確認できた一般質問・議会内発言・議案等の意思表示を公開資料から整理しています。現職議員との比較・総合順位付けは行っていません。",
          breadcrumbs: [
            { label: "ホーム", to: "/" },
            { label: "議員活動バロメーター", to: "/council-activity" },
            { label: "元議員の活動履歴" },
          ],
        },
        options,
      );

    case "/terms":
      return makeResult(
        {
          path: "/terms",
          pageTitle: "利用規約・免責事項",
          description: "延岡市政見える化ポータルの利用規約、免責事項、プライバシーに関する案内を掲載しています。",
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "利用規約・免責事項" }],
        },
        options,
      );

    case "/updates":
      return makeResult(
        {
          path: "/updates",
          pageTitle: "更新履歴",
          description: "延岡市政見える化ポータルの機能追加、データ更新、表示改善などの更新履歴を掲載しています。",
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "更新履歴" }],
        },
        options,
      );

    case "/search":
      // 検索結果はURLごとに内容が変わり続けるため、クエリの有無にかかわらず常にnoindexにする。
      return makeResult(
        {
          path: "/search",
          pageTitle: "サイト内検索",
          description: "議員、一般質問、議案、市長公約、財政、報酬、市役所案内などをまとめて検索できます。",
          robots: "noindex, follow",
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "サイト内検索" }],
          skipWebPage: true,
        },
        options,
      );

    case "/koho-search":
      // 検索結果はクエリごとに内容が変わり続けるため、常にnoindexにする。OCR結果を含む試験版。
      return makeResult(
        {
          path: "/koho-search",
          pageTitle: "広報のべおか文字起こし検索（試験版）",
          description: "広報のべおかバックナンバーをOCR（文字認識）した結果をキーワード検索できます。OCR結果は未確認の場合があります。",
          robots: "noindex, follow",
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "広報のべおか文字起こし検索" }],
          skipWebPage: true,
        },
        options,
      );

    case "/documents/search":
      // 検索条件ごとに内容が変わり続けるため、常にnoindexにする。OCR結果を含む試験版。
      return makeResult(
        {
          path: "/documents/search",
          pageTitle: "公開資料検索（試験版）",
          description: "延岡市・延岡市議会等の公開資料（PDF）を検索し、原資料の該当ページを開けます。OCR（文字認識）の結果は誤認識を含む場合があります。",
          robots: "noindex, follow",
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "公開資料検索" }],
          skipWebPage: true,
        },
        options,
      );

    case "/bills/compare":
      // 選択した2議案によって内容が変わり続けるページのため、常にnoindexにする。
      return makeResult(
        {
          path: "/bills/compare",
          pageTitle: "議案の比較",
          description: "2つの議案を選んで、定例会・提出日・議決日・議決結果を比較できます。",
          robots: "noindex, follow",
          breadcrumbs: [{ label: "ホーム", to: "/" }, { label: "議案ごとの賛否", to: "/bills/votes" }, { label: "議案の比較" }],
          skipWebPage: true,
        },
        options,
      );

    default:
      return undefined;
  }
}

/**
 * 現在のURLパス（クエリ・ハッシュを除く）から、静的ページ（動的セグメントを含まないURL）のSEO情報を返す。
 * 静的ページ以外は404ページ用のSeoResult（noindex, nofollow）を返す（nullは返さない）。
 *
 * 動的セグメントを含むURL（/members/:id など）を描画するページは、詳細ページ用の導出を含む
 * src/lib/seoDetail.ts の getSeoForPath を使うこと（プリレンダリングも同関数を使う）。
 * 静的ページに対する結果は両者で完全に同一（同じ staticPageSeo を通る）。
 *
 * pathnameは、ルート判定の前に必ずnormalizePathnameへ通す（末尾スラッシュ付きの
 * location.pathnameを「未登録のURL」と誤判定しないため）。
 */
export function getSeoForPath(pathname: string, options?: SeoOptions): SeoResult {
  const path = normalizePathname(pathname);
  return staticPageSeo(path, options) ?? notFound(path, "ページが見つかりません");
}
