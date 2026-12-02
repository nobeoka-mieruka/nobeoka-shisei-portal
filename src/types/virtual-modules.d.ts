/**
 * Phase294（TASK-216）：vite.config.ts の homeSummaryPlugin がビルド時に生成する仮想モジュール。
 * 中身は src/lib/homeSummary.ts の computeHomeSummary() の戻り値（JSON化したもの）。
 */
declare module "virtual:home-summary" {
  const summary: import("../lib/homeSummary").HomeSummary;
  export default summary;
}
