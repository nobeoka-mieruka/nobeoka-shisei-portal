/**
 * TASK-272：財政ページ（/finance）用に、年度データ（archiveFiscalYears.json 約656KB）から
 * 健全化判断比率の表示に使う項目（年度・finance）だけをビルド時に取り出す（vite.config.ts の financePagePlugin）。
 * 表示の判定（latestSoundnessYear 等）は従来と同じ共通関数を使うため、表示内容は変わらない。
 */
import archiveFiscalYearsData from "../data/archiveFiscalYears.json" with { type: "json" };
import type { ArchiveFiscalYear } from "../types/historicalArchive";
import { sortedFiscalYears } from "./archiveFinance.ts";

export function buildFinancePageYears() {
  const years = sortedFiscalYears(archiveFiscalYearsData as unknown as ArchiveFiscalYear[]);
  return {
    latestFiscalYear: years.at(-1)?.fiscalYear ?? null,
    // SoundnessRatiosSection が使う項目だけ
    soundnessYears: years.map((y) => ({ fiscalYear: y.fiscalYear, finance: y.finance })),
  };
}
