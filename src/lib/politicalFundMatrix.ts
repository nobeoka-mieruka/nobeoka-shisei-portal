/**
 * TASK-263：政治資金の「人物×政治団体×年分」の収録マトリクス（ロードマップの12区分）。
 *
 * 対象の人物は現職・元職の市議会議員と、現職・歴代の市長（politicalFundPoliticians）。人物と団体の関係は、
 * 団体の relatedMemberId と調査記録の organizationLinks（一次資料で確認したもの）だけを使う（同姓同名・名称の類似では結び付けない）。
 * 区分は排他的ではない（例：「登録済み」かつ「要旨のみ」）。件数は実データから数える。
 *
 *  1 登録済み       … 報告書を登録している
 *  2 原本閲覧可     … 報告書本体（要旨ではない）の公式PDFを閲覧できる（リンク切れ・公開終了を除く）
 *  3 原本照合済み   … 報告書本体を原本で確認済み（明細照合済み・明細記載なし・収支0円のいずれか）
 *  4 明細抽出済み   … 原本で照合した明細が1件以上ある
 *  5 要旨のみ       … 県公表の要旨から総額（または寄附）だけを収録
 *  6 明細記載なし   … 原本に個別明細の記載がない
 *  7 収支0円        … 収入・支出ともに0円
 *  8 取得不能       … 公式資料を取得できない
 *  9 公開終了       … 県の公開が終了し、保存版（インターネットアーカイブ）またはリンク切れ
 * 10 所在未確認     … 団体の登録済みの年分の間で、報告書を登録していない年分（未登録であり0円ではない）
 * 11 関連未確認     … 一次資料で関係を確認できた政治団体がない人物（関係がないという意味ではない）
 * 12 訂正確認中     … 前後の年分の繰越額が資料間で一致しない（両方の記載値を保持）
 */
import type { PoliticalFundOrganization, PoliticalFundReport } from "../types";
import type { PoliticalFundTransactionsFile } from "../types/politicalFundTransactions";
import { reportCoverageState } from "./politicalFundCoverage.ts";
import { linkedOrganizationsFor, type PoliticalFundDataset } from "./politicalFundProfileCore.ts";
import { reportYear } from "./politicalFundTransactions.ts";

export const MATRIX_STATES = [
  "登録済み",
  "原本閲覧可",
  "原本照合済み",
  "明細抽出済み",
  "要旨のみ",
  "明細記載なし",
  "収支0円",
  "取得不能",
  "公開終了",
  "所在未確認",
  "関連未確認",
  "訂正確認中",
] as const;
export type MatrixState = (typeof MATRIX_STATES)[number];

export interface MatrixPerson {
  id: string;
  name: string;
  role: string;
  profileHref: string;
}
export interface MatrixCell {
  year: number;
  reportId: string | null;
  states: MatrixState[];
}
export interface MatrixOrganization {
  organizationId: string;
  organizationName: string;
  cells: MatrixCell[];
}
export interface MatrixRow {
  person: MatrixPerson;
  states: MatrixState[];
  organizations: MatrixOrganization[];
}

export interface MatrixInput {
  persons: MatrixPerson[];
  ds: Pick<PoliticalFundDataset, "organizations" | "reports" | "survey">;
  file: Pick<PoliticalFundTransactionsFile, "coverage" | "transactions">;
  isBrokenUrl?: (url: string) => boolean;
}

function reportStatesFor(input: MatrixInput, r: PoliticalFundReport): MatrixState[] {
  const s: MatrixState[] = ["登録済み"];
  const ext = r as PoliticalFundReport & { sourceDocumentKind?: string; interYearDiscrepancy?: unknown };
  const status = input.file.coverage.find((c) => c.reportId === r.id)?.status as string | undefined;
  const items = input.file.transactions.filter((t) => t.reportId === r.id);
  const url = r.sourceUrl ?? "";
  const ended = /web\.archive\.org/.test(url) || (url ? (input.isBrokenUrl?.(url) ?? false) : false);
  if (ext.sourceDocumentKind === "要旨" || status === "summary-income-only") s.push("要旨のみ");
  else if (/^https:\/\//.test(url) && !ended) s.push("原本閲覧可");
  if (ended) s.push("公開終了");
  if (ext.sourceDocumentKind !== "要旨") {
    const state = reportCoverageState(status, items);
    if (state === "verified-items") s.push("原本照合済み", "明細抽出済み");
    else if (state === "no-itemized-entries") s.push("原本照合済み", "明細記載なし");
    else if (state === "no-activity") s.push("原本照合済み", "収支0円");
    else if (state === "unavailable") s.push("取得不能");
  }
  if (ext.interYearDiscrepancy) s.push("訂正確認中");
  return s;
}

export function buildPoliticalFundMatrix(input: MatrixInput) {
  const orgById = new Map<string, PoliticalFundOrganization>(input.ds.organizations.map((o) => [o.id, o]));
  const rows: MatrixRow[] = input.persons.map((person) => {
    const linked = linkedOrganizationsFor(input.ds as PoliticalFundDataset, person.id);
    if (linked.length === 0) return { person, states: ["関連未確認"], organizations: [] };
    const organizations = linked.map(({ organization }) => {
      const reports = input.ds.reports.filter((r) => r.organizationId === organization.id);
      const byYear = new Map<number, PoliticalFundReport>();
      for (const r of reports) {
        const y = reportYear(r);
        if (y !== null) byYear.set(y, r);
      }
      const years = [...byYear.keys()].sort((a, b) => a - b);
      const cells: MatrixCell[] = [];
      if (years.length > 0)
        for (let y = years[0]; y <= years[years.length - 1]; y++) {
          const r = byYear.get(y);
          cells.push(r ? { year: y, reportId: r.id, states: reportStatesFor(input, r) } : { year: y, reportId: null, states: ["所在未確認"] });
        }
      return { organizationId: organization.id, organizationName: orgById.get(organization.id)?.name ?? organization.id, cells };
    });
    const states = [...new Set(organizations.flatMap((o) => o.cells.flatMap((c) => c.states)))] as MatrixState[];
    return { person, states, organizations };
  });
  const cells = rows.flatMap((r) => r.organizations.flatMap((o) => o.cells));
  const counts = Object.fromEntries(
    MATRIX_STATES.map((s) => [s, s === "関連未確認" ? rows.filter((r) => r.states.includes(s)).length : cells.filter((c) => c.states.includes(s)).length]),
  ) as Record<MatrixState, number>;
  return {
    persons: rows.length,
    personsWithOrganizations: rows.filter((r) => r.organizations.length > 0).length,
    personOrganizationPairs: rows.reduce((s, r) => s + r.organizations.length, 0),
    cells: cells.length,
    counts,
    rows,
  };
}
