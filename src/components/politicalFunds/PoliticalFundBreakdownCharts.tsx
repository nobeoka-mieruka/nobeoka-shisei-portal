/**
 * 2026-12-07（政治資金UI拡張 F）：収支報告書1件分の収入・支出の内訳グラフ。
 * ・incomeBreakdown／expenditureBreakdown がデータにある場合だけ表示する。
 * ・null（未記載・確認中）の項目は描かない（0として扱わない）。0円の項目も棒にはしない。
 * ・1団体・1年分だけを描き、複数団体の金額は合算しない。
 * ・既存の FinanceBarChart（値の数値テキストを読み上げ可能な横棒グラフ）を再利用する。
 */
import { FinanceBarChart } from "../finance/FinanceBarChart";
import { POLITICAL_FUND_EXPENDITURE_LABELS, POLITICAL_FUND_INCOME_LABELS } from "../../lib/politicalFundLabels";
import { breakdownItems, formatYen } from "../../lib/politicalFundProfileCore";
import type { PoliticalFundReport } from "../../types";

function BreakdownChart({
  title,
  breakdown,
  labels,
  ariaLabel,
}: {
  title: string;
  breakdown: Record<string, number | null> | null;
  labels: Record<string, string>;
  ariaLabel: string;
}) {
  if (!breakdown) return null;
  const plotted = breakdownItems(breakdown, labels);
  const recorded = breakdownItems(breakdown, labels, true);
  const zeroCount = recorded.length - plotted.length;
  const missingCount = Object.keys(labels).length - recorded.length;
  return (
    <div className="mt-3">
      <p className="text-sm font-semibold text-on-surface">{title}</p>
      {plotted.length === 0 ? (
        <p className="mt-1 text-xs text-on-surface-variant">金額の記載がある項目はありません。</p>
      ) : (
        <div className="mt-2">
          <FinanceBarChart
            points={plotted.map((i) => ({ label: i.label, value: i.value }))}
            formatValue={(v) => formatYen(v)}
            ariaLabel={ariaLabel}
          />
        </div>
      )}
      {(zeroCount > 0 || missingCount > 0) && (
        <p className="mt-1 text-xs text-on-surface-variant">
          {zeroCount > 0 && `0円と記載された${zeroCount}項目`}
          {zeroCount > 0 && missingCount > 0 && "と、"}
          {missingCount > 0 && `当サイトで未登録（確認中）の${missingCount}項目`}
          はグラフに含めていません（未登録の項目を0円とはしていません）。
        </p>
      )}
    </div>
  );
}

export function PoliticalFundBreakdownCharts({ report, organizationName }: { report: PoliticalFundReport; organizationName: string }) {
  if (!report.incomeBreakdown && !report.expenditureBreakdown) return null;
  return (
    <div className="mt-3 rounded-lg border border-outline-variant p-3">
      <p className="text-xs leading-relaxed text-on-surface-variant">
        {organizationName}（政治団体）の{report.fiscalYear}の内訳です。政治家本人の個人的な収入・支出ではありません。他の団体の金額とは合算していません。
      </p>
      <BreakdownChart
        title="収入の内訳"
        breakdown={report.incomeBreakdown as Record<string, number | null> | null}
        labels={POLITICAL_FUND_INCOME_LABELS}
        ariaLabel={`${organizationName}の${report.fiscalYear}の収入の内訳（円）`}
      />
      <BreakdownChart
        title="支出の内訳"
        breakdown={report.expenditureBreakdown as Record<string, number | null> | null}
        labels={POLITICAL_FUND_EXPENDITURE_LABELS}
        ariaLabel={`${organizationName}の${report.fiscalYear}の支出の内訳（円）`}
      />
    </div>
  );
}
