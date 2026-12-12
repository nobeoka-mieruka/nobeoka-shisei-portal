/**
 * 監査結果（/audits）のデータ。src/data/auditReports.json（scripts/build-audit-reports.mjs で生成）を
 * ビルド時に集計し、仮想モジュール virtual:audit-reports に埋め込む（vite.config.ts の auditReportsPlugin）。
 * 指摘事項は監査委員が事務処理の改善を求めたもので、違法行為や不正の認定ではない。
 */
import auditFile from "../data/auditReports.json" with { type: "json" };

export interface AuditFinding {
  heading: string | null;
  count: number | null;
  measureDate: string | null;
}
export interface AuditTarget {
  department: string;
  unit: string | null;
  category?: string;
  supervisingDivision?: string;
  result: "適正" | "概ね適正" | "指摘あり" | null;
  findings: AuditFinding[];
}
export interface AuditDocument {
  id: string;
  kind: string;
  title: string;
  fiscalYear: number | null;
  pdfUrl: string;
  listPageUrl: string;
  structured: boolean;
  note?: string;
  documentNumber?: string | null;
  issuedDate?: string | null;
  auditPeriod?: { from: string; to: string } | null;
  auditors?: string[];
  ratios?: { name: string; value: string; standard: string | null }[];
  targets?: AuditTarget[];
  measuresDocumentId?: string;
  reportDocumentId?: string;
}

const file = auditFile as unknown as { description: string; sourceIndexUrl: string; checkedAt: string; documents: AuditDocument[] };

export function buildAuditReports() {
  const docs = file.documents;
  const reports = docs.filter((d) => d.structured && d.kind !== "措置状況");
  const measures = new Map(docs.filter((d) => d.kind === "措置状況").map((d) => [d.id, d]));
  // 報告書ごとに、指摘に対応する措置日を措置状況から引く（見出しが同じものだけ）
  const norm = (s: string | null) => (s ?? "").normalize("NFKC").replace(/\s+/g, "");
  const withMeasures = reports.map((d) => {
    const mz = d.measuresDocumentId ? measures.get(d.measuresDocumentId) : undefined;
    const targets = (d.targets ?? []).map((t) => ({
      ...t,
      findings: t.findings.map((f) => {
        const hit = mz?.targets?.flatMap((mt) => mt.findings).find((mf) => norm(mf.heading) === norm(f.heading));
        return { ...f, measureDate: f.measureDate ?? hit?.measureDate ?? null, measuresPublished: Boolean(hit) };
      }),
    }));
    return { ...d, targets, measures: mz ? { id: mz.id, pdfUrl: mz.pdfUrl, title: mz.title, structured: mz.structured } : null };
  });
  const allTargets = withMeasures.flatMap((d) => d.targets);
  return {
    description: file.description,
    sourceIndexUrl: file.sourceIndexUrl,
    checkedAt: file.checkedAt,
    totals: {
      documents: docs.length,
      reports: reports.length,
      targets: allTargets.length,
      withFindings: allTargets.filter((t) => t.result === "指摘あり").length,
      findings: allTargets.reduce((s, t) => s + t.findings.length, 0),
    },
    reports: withMeasures,
    unstructured: docs.filter((d) => !d.structured).map((d) => ({ id: d.id, kind: d.kind, title: d.title, pdfUrl: d.pdfUrl, note: d.note ?? null, fiscalYear: d.fiscalYear })),
  };
}
