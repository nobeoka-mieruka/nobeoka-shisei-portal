/**
 * 2026-12-07（政治資金UI拡張 C・E）：収支報告書1件分の「公式PDF」「全文検索」「公表区分・訂正」「出典・確認日」。
 *
 * 【PDFの扱い】
 * ・県のPDFは複製・再配布しない（寄附者の氏名・住所を含む。宮崎県ホームページの利用規約では、
 *   リンクは自由だが、リンク先をフレーム内に表示することは認められておらず、複製も私的使用・引用の範囲に限られる）。
 * ・そのため、サイト内のプレビュー（iframe・object・embed）は置かず、新しいタブで開く通常のリンクだけにする
 *   （保存版も同じ）。ページ番号が分かる場合だけ #page=N を付ける。
 * ・インターネットアーカイブの保存版は「県の公表は終了」と明示し、現在公表中の資料として扱わない。
 */
import { Link } from "react-router-dom";
import { formatJapaneseDate } from "../../config/site";
import { BROKEN_SOURCE_LINK_LABEL, isKnownBrokenSourceLink } from "../../lib/brokenSourceLinks";
import {
  POLITICAL_FUND_DOCUMENT_SEARCH_ENABLED,
  politicalFundDocumentSearchHref,
} from "../../lib/politicalFundProfileLight";
import {
  POLITICAL_FUND_ARCHIVE_LABEL,
  isArchivedSourceUrl,
  pdfHrefWithPage,
  reportBreakdownSourcePages,
  reportCorrectionInfo,
  reportCorrectionLabel,
  reportPdfHref,
  reportPdfPage,
  reportPublicationType,
} from "../../lib/politicalFundProfileCore";
import type { PoliticalFundReport } from "../../types";

const focusRing =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const formatDate = (d: string | null | undefined) => (d ? (ISO_DATE.test(d) ? formatJapaneseDate(d) : d) : "確認中");

/** 公式PDFの表示名（ボタンの文言）。 */
export const POLITICAL_FUND_OFFICIAL_PDF_LABEL = "公式PDF（宮崎県ホームページ）";

/** サイト内にPDFのプレビューを置かない理由（利用者向けの説明）。 */
export const POLITICAL_FUND_NO_PREVIEW_NOTE =
  "宮崎県ホームページの利用規約により、県のページをこのサイトの中に埋め込んで表示することはできないため、収支報告書のPDFは新しいタブで開きます。拡大・ページ移動・全画面表示は、お使いのブラウザのPDF表示機能をご利用ください。";

export interface PoliticalFundReportSourceProps {
  report: PoliticalFundReport;
  organizationId: string;
  organizationName: string;
  /** 出典の公表元（例：宮崎県選挙管理委員会）。 */
  disclosureAuthority: string;
}

function ExternalPdfLink({ href, label, ariaLabel, primary }: { href: string; label: string; ariaLabel: string; primary?: boolean }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={ariaLabel}
      className={`inline-flex min-h-11 items-center rounded-full px-4 py-2 text-sm font-medium transition ${focusRing} ${
        primary
          ? "bg-primary text-on-primary hover:opacity-90"
          : "border border-outline-variant bg-surface-container-high text-on-surface hover:bg-surface-container-highest"
      }`}
    >
      {label}
      <span aria-hidden className="ml-1 text-xs">
        （新しいタブ）
      </span>
    </a>
  );
}

/** 公表区分・訂正報告書の表示（データが無い場合は「確認中」）。dl の中に置く。 */
export function PoliticalFundPublicationFacts({ report, rowClassName }: { report: PoliticalFundReport; rowClassName: string }) {
  const publicationType = reportPublicationType(report);
  const correction = reportCorrectionInfo(report);
  return (
    <>
      <div className={rowClassName}>
        <dt className="text-on-surface-variant">公表日</dt>
        <dd className="font-medium text-on-surface">{formatDate(report.publishedDate)}</dd>
      </div>
      <div className={rowClassName}>
        <dt className="text-on-surface-variant">公表区分</dt>
        <dd className="font-medium text-on-surface">{publicationType ?? "確認中"}</dd>
      </div>
      <div className={rowClassName}>
        <dt className="text-on-surface-variant">訂正報告書</dt>
        <dd className="font-medium text-on-surface">
          {reportCorrectionLabel(report)}
          {correction?.correctedOn && `（${formatDate(correction.correctedOn)}訂正）`}
          {correction?.note && <span className="mt-0.5 block text-xs font-normal text-on-surface-variant">{correction.note}</span>}
        </dd>
      </div>
    </>
  );
}

export function PoliticalFundReportSource({ report, organizationId, organizationName, disclosureAuthority }: PoliticalFundReportSourceProps) {
  const href = reportPdfHref(report);
  const page = reportPdfPage(report);
  const archived = isArchivedSourceUrl(report.sourceUrl);
  const broken = isKnownBrokenSourceLink(report.sourceUrl);
  const title = report.sourceTitle ?? `${organizationName} 政治資金収支報告書（${report.fiscalYear}）`;
  const openLabel = archived ? POLITICAL_FUND_ARCHIVE_LABEL : POLITICAL_FUND_OFFICIAL_PDF_LABEL;
  const incomePage = reportBreakdownSourcePages(report, "income")[0] ?? null;
  const expenditurePage = reportBreakdownSourcePages(report, "expenditure")[0] ?? null;
  const correction = reportCorrectionInfo(report);

  return (
    <div className="mt-3 space-y-2">
      {report.interYearDiscrepancy && (
        <p className="rounded-lg border border-outline-variant bg-error-container/40 px-3 py-2 text-xs leading-relaxed text-on-surface">
          <span className="font-semibold">前後の年分の資料で繰越額の記載が一致しません（差額 {report.interYearDiscrepancy.difference.toLocaleString()}円）</span>
          <span className="mt-0.5 block text-on-surface-variant">{report.interYearDiscrepancy.note}</span>
        </p>
      )}
      {report.sourceDocumentKind === "要旨" && (
        <p className="rounded-lg border border-outline-variant px-3 py-2 text-xs leading-relaxed text-on-surface">
          <span className="font-semibold">県の「収支報告書の要旨」による収録（報告書本体は未取得）</span>
          <span className="mt-0.5 block text-on-surface-variant">
            この年分は、報告書本体の公表期間が終わっているため、宮崎県選挙管理委員会が公表した「収支報告書の要旨」（全団体の総括表）から、収入・支出・繰越の総額と収入の内訳だけを収録しています。支出の内訳と明細は収録していません（0円という意味ではありません）。
          </span>
        </p>
      )}
      {archived && (
        <p className="rounded-lg border border-outline-variant px-3 py-2 text-xs leading-relaxed text-on-surface">
          <span className="font-semibold">{POLITICAL_FUND_ARCHIVE_LABEL}</span>
          <span className="mt-0.5 block text-on-surface-variant">
            宮崎県選挙管理委員会のサイトでの公表期間が終わったため、インターネットアーカイブ（web.archive.org）に保存された同じPDFを出典にしています。現在も県が公表している資料ではありません。
          </span>
        </p>
      )}

      {!href || !report.sourceUrl ? (
        <p className="text-xs text-on-surface-variant">公式PDFのURL：確認中</p>
      ) : broken ? (
        <p className="flex flex-wrap items-center gap-2 text-xs text-on-surface-variant">
          <span>{title}</span>
          <span className="rounded-full bg-surface-container-high px-2 py-0.5">{BROKEN_SOURCE_LINK_LABEL}</span>
        </p>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            <ExternalPdfLink
              href={href}
              label={openLabel}
              primary
              ariaLabel={`${title}を開く（${openLabel}、PDF、外部サイトが新しいタブで開きます）`}
            />
            {incomePage !== null && (
              <ExternalPdfLink
                href={pdfHrefWithPage(report.sourceUrl, incomePage)}
                label={`収入の内訳（PDF ${incomePage}ページ）`}
                ariaLabel={`${title}の収入の内訳（PDFの${incomePage}ページ）を開く（外部サイトが新しいタブで開きます）`}
              />
            )}
            {expenditurePage !== null && (
              <ExternalPdfLink
                href={pdfHrefWithPage(report.sourceUrl, expenditurePage)}
                label={`支出の内訳（PDF ${expenditurePage}ページ）`}
                ariaLabel={`${title}の支出の内訳（PDFの${expenditurePage}ページ）を開く（外部サイトが新しいタブで開きます）`}
              />
            )}
            {POLITICAL_FUND_DOCUMENT_SEARCH_ENABLED && (
              <Link
                to={politicalFundDocumentSearchHref(organizationId)}
                className={`inline-flex min-h-11 items-center rounded-full border border-outline-variant bg-surface-container-high px-4 py-2 text-sm font-medium text-on-surface transition hover:bg-surface-container-highest ${focusRing}`}
              >
                報告書の項目を検索（費目・金額）
              </Link>
            )}
          </div>
          {POLITICAL_FUND_DOCUMENT_SEARCH_ENABLED && (
            <p className="text-xs text-on-surface-variant">
              項目の検索は、原本と照合した団体名・対象年・総額・費目と金額が対象です。報告書のPDF本文は、寄附者の氏名・住所などを含むため検索の対象にしていません。
            </p>
          )}
          {page !== null && <p className="text-xs text-on-surface-variant">PDFの{page}ページ目を開きます。</p>}
          <p className="text-xs leading-relaxed text-on-surface-variant">{POLITICAL_FUND_NO_PREVIEW_NOTE}</p>
        </>
      )}

      {correction?.listingUrl && !isKnownBrokenSourceLink(correction.listingUrl) && (
        <ExternalPdfLink
          href={correction.listingUrl}
          label="訂正の公表ページ（宮崎県ホームページ）"
          ariaLabel="訂正報告書の公表ページを開く（外部サイトが新しいタブで開きます）"
        />
      )}

      {!POLITICAL_FUND_DOCUMENT_SEARCH_ENABLED && (
        <p className="text-xs text-on-surface-variant">報告書の全文検索：準備中（公開後にこの欄から検索できるようにします）</p>
      )}
      <p className="text-xs leading-relaxed text-on-surface-variant">
        出典：{disclosureAuthority}の公表資料（{title}）
        {archived && "・インターネットアーカイブ保存版"}／公表日：{formatDate(report.publishedDate)}／最終確認日：{formatDate(report.verifiedAt)}
      </p>
    </div>
  );
}
