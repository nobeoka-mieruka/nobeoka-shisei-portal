/**
 * 政治資金の明細データ（politicalFundTransactions.json）を画面から使うための読み込み口。
 * 明細JSONは動的importで読み込み、初期バンドルにも政治資金一覧ページのチャンクにも含めない。
 */
import type { PoliticalFundTransactionsFile } from "../types/politicalFundTransactions";
import { politicalFundDataset } from "./politicalFundProfile";
import { politicalFundPoliticians } from "./politicalFundPoliticians";
import type { PersonEntry, UnifiedDataset } from "./politicalFundUnifiedSearch";

let cache: Promise<UnifiedDataset> | null = null;

export function loadPoliticalFundUnifiedDataset(): Promise<UnifiedDataset> {
  cache ??= import("../data/politicalFundTransactions.json").then((m) => {
    const people: PersonEntry[] = politicalFundPoliticians.map((p) => ({
      id: p.id,
      name: p.name,
      nameKana: p.nameKana,
      role: p.role,
      profileHref: p.profileHref,
    }));
    return {
      file: (m.default ?? m) as unknown as PoliticalFundTransactionsFile,
      reports: politicalFundDataset.reports,
      organizations: politicalFundDataset.organizations,
      survey: politicalFundDataset.survey,
      people,
    };
  });
  return cache;
}

/** 出典リンクの表示名（県の公式PDFか、インターネットアーカイブの保存版か）。 */
export function sourceLinkLabel(url: string): string {
  return /web\.archive\.org/.test(url) ? "インターネットアーカイブ保存版（県の公表は終了）" : "公式PDF（宮崎県ホームページ）";
}
