/**
 * TASK-227：年度の予算ページ（例：令和8年度予算 soshiki/18/48542.html）と企業会計の予算ページ
 * （soshiki/55/48610.html）の段階検知を、update-finance.mjs から切り出したもの（テストのため）。
 *
 * 【守ること】
 * - このモジュールは本番データ（src/data/budgetRevisions.json 等）を書き換えない。読み込みは
 *   呼び出し側が渡す revisions（配列）だけで、ファイルへの書き込み処理を持たない。
 * - 予算ページが404等で取得できなくても、登録済みの予算データ（URL・数値）を削除・空にしない。
 *   取得失敗はRED（人の確認待ち）として報告するだけにする。公式ページの404だけを理由に、
 *   既存の正当な予算データを削除しない。
 * - 財政課トップで「令和N年度予算」のリンクが0件のとき（2026-12-03 のPR #2で発生）も、
 *   登録済みの予算ページ（listingPageUrl）と企業会計の予算ページを直接確認し、404なら理由を明記する。
 *   推測の新URLは作らない（登録済みのURLだけを確認する）。
 */
import { classifyItem } from "../core/classify.mjs";
import { validateEntry } from "../core/validate.mjs";
import { classifyBudgetListing } from "../../lib/budget-listing.mjs";
import { sha256OfBufferForDiff } from "../../lib/city-site-fetch.mjs";

/** 令和8年度の企業会計（水道・下水道）の予算ページ。年度の予算ページの「掲載はこちら」のリンク先（Phase265）。 */
export const KNOWN_ENTERPRISE_LISTING_URL = "https://www.city.nobeoka.miyazaki.jp/soshiki/55/48610.html";

export const DEFAULT_LISTING_SOURCE_TYPE =
  "年度の予算ページ（延岡市公式、当初予算・補正予算の資料一覧。段階ごとの登録漏れ検知）";
export const SUB_LISTING_SOURCE_TYPE =
  "年度の予算ページからリンクされた資料一覧（延岡市公式、企業会計等の予算書。段階ごとの登録漏れ検知）";
export const FALLBACK_LISTING_SOURCE_TYPE =
  "登録済みの予算ページ（延岡市公式。財政課トップで年度リンクを検出できなかったため、budgetRevisions.json の登録済みURLを直接確認）";

/** データを保持したことを示す、報告用の定型文。 */
export const DATA_PRESERVED_NOTE = "登録済みの予算データ（budgetRevisions.json）は削除・変更していません（人が公式サイトを確認するまで保持）。";

export function extractLinks(html) {
  const matches = [...html.matchAll(/<a[^>]+href="([^"]+)"[^>]*>([^<]*)<\/a>/g)];
  return matches.map((m) => ({ href: m[1], text: m[2].replace(/\s+/g, " ").trim() })).filter((l) => l.text);
}

export function resolveUrl(href, base) {
  return new URL(href, base).toString();
}

/**
 * 年度の予算ページから、企業会計等の別ページ（リンク文言「掲載はこちら」、同一ホストのHTML）を探す。
 * 令和8年度は「企業会計 掲載はこちら」→ soshiki/55/48610.html（水道・下水道の予算書）。
 */
export function findSubListingUrls(html, baseUrl) {
  return extractLinks(html)
    .filter((l) => l.text.includes("掲載はこちら") && /\.html$/.test(l.href))
    .map((l) => resolveUrl(l.href, baseUrl))
    .filter((u, i, arr) => arr.indexOf(u) === i && new URL(u).host === new URL(baseUrl).host);
}

/** city-site-fetch.mjs は !ok を「HTTP 404 Not Found」等の例外にするため、メッセージからステータスを取り出す。 */
export function httpStatusFromFetchError(message) {
  const m = /HTTP (\d{3})/.exec(String(message ?? ""));
  return m ? Number(m[1]) : null;
}

/** 登録済みの予算ページ（最新年度の listingPageUrl）と企業会計の予算ページ。推測のURLは含めない。 */
export function knownBudgetListingUrls(revisions) {
  if (!Array.isArray(revisions) || revisions.length === 0) return [KNOWN_ENTERPRISE_LISTING_URL];
  const latestYear = Math.max(...revisions.map((r) => r.fiscalYear));
  const urls = revisions.filter((r) => r.fiscalYear === latestYear && r.listingPageUrl).map((r) => r.listingPageUrl);
  return [...new Set([...urls, KNOWN_ENTERPRISE_LISTING_URL])];
}

/**
 * 財政課トップの判定結果から、確認する予算ページの一覧を決める。
 * - 年度リンクを検出できた：そのページ（「掲載はこちら」の別ページもたどる）。
 * - 取得失敗・年度リンク0件：登録済みの予算ページと企業会計ページを直接確認する（評価を省略しない）。
 */
export function planBudgetListingChecks(budgetResult, revisions) {
  if (budgetResult && !budgetResult.fetchError && budgetResult.latestUrl) {
    return [
      {
        url: budgetResult.latestUrl,
        fiscalYear: budgetResult.detectedLatestYear ?? null,
        sourceType: DEFAULT_LISTING_SOURCE_TYPE,
        collectSubListings: true,
        fallback: false,
      },
    ];
  }
  const latestYear = Array.isArray(revisions) && revisions.length > 0 ? Math.max(...revisions.map((r) => r.fiscalYear)) : null;
  return knownBudgetListingUrls(revisions).map((url) => ({
    url,
    fiscalYear: latestYear,
    sourceType: FALLBACK_LISTING_SOURCE_TYPE,
    collectSubListings: false,
    fallback: true,
  }));
}

/**
 * 予算ページ1件を取得し、資料リンクを段階ごとにまとめて未登録の段階を検出する。
 * @param {string} url
 * @param {number|null} fiscalYear
 * @param {string} startedAt
 * @param {{ fetchBuffer: (url: string) => Promise<Buffer>, revisions: any[], allowedHosts: Set<string>, parserVersion: string, sourceType?: string, collectSubListings?: boolean }} options
 */
export async function evaluateBudgetListingPage(url, fiscalYear, startedAt, options) {
  const { fetchBuffer, revisions, allowedHosts, parserVersion, collectSubListings = false } = options;
  const sourceType = options.sourceType ?? DEFAULT_LISTING_SOURCE_TYPE;
  let html;
  const status = 200;
  try {
    const buffer = await fetchBuffer(url);
    html = buffer.toString("utf8");
  } catch (e) {
    const httpStatus = httpStatusFromFetchError(e.message);
    const notFound = httpStatus === 404 || httpStatus === 410;
    const detail = notFound
      ? `既知の予算ページが公式サイト上で閲覧できません（HTTP ${httpStatus}）。新しいURLは推測で登録しないこと。`
      : `予算ページの取得に失敗しました（${e.message}）。`;
    const result = classifyItem({
      schemaValid: true,
      schemaErrors: [],
      outcome: "error",
      isOfficialPrimarySource: true,
      reachable: false,
      httpStatus,
      requiresHumanReview: true,
      humanReviewReason: `${detail}${DATA_PRESERVED_NOTE}`,
      anomalyDetected: false,
    });
    return {
      subListingUrls: [],
      sourceUrl: url,
      sourceType,
      sessionId: null,
      outcome: "error",
      lastCheckedAt: startedAt,
      httpStatus,
      contentHash: null,
      parserVersion,
      extractionStatus: notFound ? `not_found: HTTP ${httpStatus}` : `fetch_failed: ${e.message}`,
      validationStatus: "schema_invalid",
      validationErrors: [e.message],
      // 取得できない＝人の確認待ち。判定を緩めない（RED）。
      level: result.level,
      reason: `${result.reason}。${detail}${DATA_PRESERVED_NOTE}`,
      dataPreserved: true,
    };
  }
  const links = extractLinks(html).map((l) => ({ text: l.text, url: resolveUrl(l.href, url) }));
  const registeredUrls = new Set(revisions.flatMap((r) => r.sources.map((s) => s.url)));
  const { stages, unregistered, duplicates } = classifyBudgetListing(links, registeredUrls);
  const structureBroken = stages.length === 0;
  const outcome = structureBroken ? "error" : unregistered.length > 0 ? "new" : "unchanged";
  const validation = validateEntry({ sourceUrl: url, outcome }, { allowedHosts, requireSessionId: false, requiredFields: ["outcome"] });
  const result = classifyItem({
    schemaValid: validation.valid && !structureBroken,
    schemaErrors: structureBroken
      ? ["資料リンク（「○○（概要書）」「○○（予算書）」）が1件も見つかりませんでした（ページ構造変化の可能性）"]
      : validation.errors,
    outcome,
    isOfficialPrimarySource: true,
    reachable: true,
    httpStatus: status,
    requiresHumanReview: outcome === "new",
    humanReviewReason:
      outcome === "new"
        ? `budgetRevisions.json に未登録の段階を検出：${unregistered.map((s) => `${s.stageLabel}（${s.kind}${s.round > 1 ? `・${s.round}次分` : ""}・${s.accountScope}）`).join("、")}。概要書・予算書を開いて補正前・補正額・補正後・議案番号を確認してから登録すること。`
        : undefined,
    // 同じ段階・同じ資料種別に別のPDFが複数ある場合は差し替え・重複掲載の疑い（誤った資料を登録しないためRED）。
    anomalyDetected: duplicates.length > 0,
    anomalyReason:
      duplicates.length > 0
        ? `同じ段階に同じ種類の資料が複数掲載されています（重複・差し替えの疑い）：${duplicates.map((s) => s.stageLabel).join("、")}`
        : undefined,
  });
  const subListingUrls = collectSubListings ? findSubListingUrls(html, url) : [];
  return {
    subListingUrls,
    sourceUrl: url,
    sourceType,
    sessionId: null,
    outcome,
    lastCheckedAt: startedAt,
    httpStatus: status,
    contentHash: sha256OfBufferForDiff(Buffer.from(stages.map((s) => `${s.stageLabel}:${s.documents.map((d) => d.url).join(",")}`).join("|"), "utf8")),
    parserVersion,
    extractionStatus: `年度=${fiscalYear ?? "不明"} 段階=${stages.length}件（未登録${unregistered.length}件）`,
    validationStatus: validation.valid && !structureBroken ? "schema_valid" : "schema_invalid",
    validationErrors: validation.errors,
    level: result.level,
    reason: result.reason,
    // 人間確認用の候補。数値は資料を開いて確認するまで入れない（null）。
    ...(unregistered.length > 0
      ? {
          updateCandidates: unregistered.map((s) => ({
            fiscalYear,
            label: s.stageLabel,
            documents: s.documents,
            beforeThousandYen: null,
            supplementaryThousandYen: null,
            afterThousandYen: null,
            billNumber: null,
          })),
        }
      : {}),
  };
}
