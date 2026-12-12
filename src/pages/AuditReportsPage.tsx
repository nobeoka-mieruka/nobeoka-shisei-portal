/**
 * /audits 監査結果（延岡市監査委員の公表資料）。
 * 部局・課ごとの監査結果と、指摘事項の見出し・件数・措置日。指摘の本文は公式PDFで確認する。
 * データはビルド時に整理した仮想モジュール（virtual:audit-reports）。
 */
import { useLocation } from "react-router-dom";
import audits from "virtual:audit-reports";
import { Breadcrumbs } from "../components/Breadcrumbs";
import { JsonLd } from "../components/JsonLd";
import { SectionCard } from "../components/SectionCard";
import { formatJapaneseDate, toEraFiscalYearLabel } from "../config/site";
import { usePageTitle } from "../hooks/usePageTitle";
import { getSeoForPath } from "../lib/seo";

const linkClass =
  "underline decoration-1 underline-offset-2 text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

const RESULT_LABEL: Record<string, string> = { 適正: "適正", 概ね適正: "概ね適正", 指摘あり: "指摘事項あり" };

export function AuditReportsPage() {
  const location = useLocation();
  const seo = getSeoForPath(location.pathname);
  usePageTitle(seo);
  const { reports, unstructured, totals } = audits;
  const years = [...new Set(reports.map((r) => r.fiscalYear).filter((y): y is number => y !== null))].sort((a, b) => b - a);

  return (
    <div className="mx-auto max-w-3xl space-y-4 px-4 py-4 sm:px-6">
      {seo.jsonLd.map((entry) => (
        <JsonLd key={entry.id} id={entry.id} data={entry.data} />
      ))}
      <Breadcrumbs items={seo.breadcrumbs} />
      <h1 className="text-xl font-semibold text-on-surface sm:text-2xl">監査結果（延岡市監査委員）</h1>
      <p className="text-sm leading-relaxed text-on-surface-variant">
        延岡市監査委員が公表している
        <a href={audits.sourceIndexUrl} target="_blank" rel="noopener noreferrer" className={linkClass}>
          監査結果
        </a>
        のうち、定期監査報告書・財政援助団体等監査報告書・健全化判断比率等審査意見書について、部局・課ごとの監査結果と、指摘事項の見出し・件数・措置日を整理しています。指摘の内容は、各報告書の公式PDFでご確認ください。
      </p>
      <div className="rounded-xl bg-surface-container-low p-3 text-xs leading-relaxed text-on-surface-variant">
        <p>
          報告書 {totals.reports}件・監査の対象 {totals.targets}件（うち指摘事項あり {totals.withFindings}件、指摘 {totals.findings}件）。
          「指摘事項」は、監査委員が事務処理の改善を求めたものです。違法行為や不正があったと認定したものではありません。口頭で指導した軽易なものは報告書に記載がなく、ここにも含まれません。
        </p>
        <p className="mt-1">
          公式PDFの文字を2つのAIが互いの結果を見ずに読み取り、機械的に照合して一致したものだけを収録しています（人による確認ではありません）。件数は読み取りが一致しなかったものを「記載なし」としています。最終確認日：
          {formatJapaneseDate(audits.checkedAt)}
        </p>
      </div>

      {years.map((fy) => (
        <SectionCard key={fy} title={`${toEraFiscalYearLabel(fy)}の報告書`}>
          <ul className="space-y-3">
            {reports
              .filter((r) => r.fiscalYear === fy)
              .map((r) => (
                <li key={r.id} id={r.id} className="scroll-mt-20 rounded-lg border border-outline-variant p-3">
                  <h3 className="break-words text-sm font-semibold text-on-surface">{r.title}</h3>
                  <p className="mt-0.5 text-xs text-on-surface-variant">
                    {r.kind}
                    {r.issuedDate ? `・${formatJapaneseDate(r.issuedDate)}` : ""}
                    {r.auditPeriod ? `・監査の期間 ${formatJapaneseDate(r.auditPeriod.from)}〜${formatJapaneseDate(r.auditPeriod.to)}` : ""}
                  </p>
                  {r.ratios && r.ratios.length > 0 && (
                    <ul className="mt-1 text-sm">
                      {r.ratios.map((x) => (
                        <li key={x.name}>
                          {x.name}：{x.value}
                          {x.standard ? `（早期健全化基準 ${x.standard}）` : ""}
                        </li>
                      ))}
                    </ul>
                  )}
                  {r.targets.length > 0 && (
                    <details className="mt-1 text-sm">
                      <summary className={`cursor-pointer py-1 ${linkClass}`}>
                        対象 {r.targets.length}件（指摘事項あり {r.targets.filter((t) => t.result === "指摘あり").length}件）
                      </summary>
                      <ul className="mt-1 space-y-1">
                        {r.targets.map((t, i) => (
                          <li key={i} className="break-words">
                            <span className="text-on-surface">
                              {t.department}
                              {t.unit && t.unit !== t.department ? `・${t.unit}` : ""}
                            </span>
                            ：{t.result ? RESULT_LABEL[t.result] : "結果の記載なし"}
                            {t.findings.length > 0 && (
                              <ul className="ml-4 list-disc text-xs text-on-surface-variant">
                                {t.findings.map((f, j) => (
                                  <li key={j}>
                                    {f.heading ?? "見出しなし"}
                                    {f.count !== null ? `（${f.count}件）` : ""}
                                    {f.measureDate ? `／措置日 ${formatJapaneseDate(f.measureDate)}` : f.measuresPublished ? "／措置状況を公表" : ""}
                                  </li>
                                ))}
                              </ul>
                            )}
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                  <p className="mt-1 text-xs">
                    <a href={r.pdfUrl} target="_blank" rel="noopener noreferrer" className={linkClass}>
                      報告書（公式PDF）
                    </a>
                    {r.measures && (
                      <>
                        {"　"}
                        <a href={r.measures.pdfUrl} target="_blank" rel="noopener noreferrer" className={linkClass}>
                          措置状況（公式PDF）
                        </a>
                      </>
                    )}
                  </p>
                </li>
              ))}
          </ul>
        </SectionCard>
      ))}

      {unstructured.length > 0 && (
        <SectionCard title="内容を収録していない資料">
          <ul className="space-y-1 text-sm">
            {unstructured.map((d) => (
              <li key={d.id} className="break-words">
                <a href={d.pdfUrl} target="_blank" rel="noopener noreferrer" className={linkClass}>
                  {d.title}
                </a>
                {d.note ? `（${d.note}）` : ""}
              </li>
            ))}
          </ul>
        </SectionCard>
      )}
    </div>
  );
}
