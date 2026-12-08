/**
 * 企業を中心とする資金関係図（TASK-266、Phase94）。
 * 企業プロフィールのデータ（ビルド時に企業ごとに作った仮想モジュール）から、既存の FundFlowGraph が描ける
 * FundGraph を組み立てる。データを読み込まない軽いモジュール（画面から直接使う）。
 *
 * - 政治団体→企業の「支払」と、企業→政治団体の「寄附」は別の線にする（向きで区別）。
 * - 人物—政治団体の線は「公式資料で関係を確認できた政治家」で、資金の流れではない（破線）。
 * - 同じ明細を二重に数えない（明細IDごとに1回だけ加算する）。
 */
import type { CompanyProfileData, CompanyTransactionRow } from "./companyProfileData";
import type { AffiliationEdge, FlowEdge, FundGraph, GraphNode } from "./politicalFundUnifiedSearch";

export interface CompanyGraphFilters {
  fiscalYear?: number;
  category?: string;
}

export function filterCompanyItems(items: CompanyTransactionRow[], f: CompanyGraphFilters): CompanyTransactionRow[] {
  return items.filter((t) => (f.fiscalYear === undefined || t.fiscalYear === f.fiscalYear) && (f.category === undefined || t.category === f.category));
}

export function companyFundGraph(data: CompanyProfileData, f: CompanyGraphFilters = {}): FundGraph {
  const items = filterCompanyItems(data.items, f);
  const nodes = new Map<string, GraphNode>();
  const edges = new Map<string, AffiliationEdge | FlowEdge>();
  const cpNode = `cp:${data.company.id}`;
  const seen = new Set<string>();
  for (const t of items) {
    if (seen.has(t.id)) continue;
    seen.add(t.id);
    const orgNode = `org:${t.organizationId}`;
    nodes.set(orgNode, { id: orgNode, type: "organization", label: t.organizationName });
    nodes.set(cpNode, { id: cpNode, type: "counterparty", label: data.company.officialName });
    const org = data.byOrganization.find((o) => o.organizationId === t.organizationId);
    for (const p of org?.politicians ?? []) {
      const personNode = `person:${p.id}`;
      nodes.set(personNode, { id: personNode, type: "person", label: p.name });
      const affId = `aff:${p.id}:${t.organizationId}`;
      const aff = (edges.get(affId) as AffiliationEdge | undefined) ?? { kind: "affiliation", id: affId, personId: p.id, organizationId: t.organizationId, transactionIds: [] };
      aff.transactionIds.push(t.id);
      edges.set(affId, aff);
    }
    const donation = t.flow === "donation";
    const income = t.flow !== "paid"; // 寄附・寄附以外の収入は、企業→政治団体
    const from = income ? cpNode : orgNode;
    const to = income ? orgNode : cpNode;
    const flowId = `flow:${from}>${to}:${donation ? "d" : "o"}`;
    const e =
      (edges.get(flowId) as FlowEdge | undefined) ??
      ({ kind: "flow", id: flowId, from, to, direction: income ? "income" : "expenditure", donation, amount: 0, years: [], count: 0, transactionIds: [] } as FlowEdge);
    e.amount += t.amount;
    e.count += 1;
    if (!e.years.includes(t.fiscalYear)) e.years.push(t.fiscalYear);
    e.transactionIds.push(t.id);
    edges.set(flowId, e);
  }
  for (const e of edges.values()) if (e.kind === "flow") e.years.sort((a, b) => a - b);
  // FundFlowGraph は meta を使わない。型を満たすための最小限の値。
  return {
    nodes: [...nodes.values()],
    edges: [...edges.values()],
    meta: {
      sources: [],
      yearsCovered: [...new Set(items.map((t) => t.fiscalYear))].sort((a, b) => a - b),
      coverage: {
        targetYears: data.targetFiscalYears,
        yearsCovered: [],
        processedReportCount: 0,
        noActivityReportCount: 0,
        notProcessedReportCount: 0,
        summaryIncomeOnlyReportCount: 0,
        organizationCount: 0,
        description: data.coverageDescription,
      },
      verification: { confirmedCount: items.length, unverifiedCount: 0, unverifiedAmount: 0, supersededCount: 0, supersededAmount: 0 },
      emptyMessage: items.length === 0 ? "収録資料内に該当明細なし" : null,
    },
  };
}
