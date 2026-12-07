import { useMemo } from "react";
import type { AffiliationEdge, FlowEdge, FundGraph, GraphNode } from "../../lib/politicalFundUnifiedSearch";

/**
 * 資金の流れの簡易グラフ（外部ライブラリなしのSVG）。
 * ・人物—政治団体の「関連」は破線・矢印なし、資金の流れは実線・矢印つきで描き分け、色だけに頼らない。
 * ・辺には金額と年を表示し、辺（または下の一覧のボタン）を押すとその明細を表示する。
 */
const COL_X = { person: 60, organization: 260, counterparty: 470 } as const;
const ROW_H = 56;
const NODE_W = 150;
const NODE_H = 36;

function wrapLabel(label: string, max = 10): string {
  return label.length > max ? `${label.slice(0, max - 1)}…` : label;
}

export default function FundFlowGraph({
  graph,
  onSelectEdge,
  selectedEdgeId,
}: {
  graph: FundGraph;
  onSelectEdge: (edgeId: string) => void;
  selectedEdgeId: string | null;
}) {
  const layout = useMemo(() => {
    const pos = new Map<string, { x: number; y: number; node: GraphNode }>();
    const counters = { person: 0, organization: 0, counterparty: 0 };
    for (const n of graph.nodes) {
      const i = counters[n.type]++;
      pos.set(n.id, { x: COL_X[n.type], y: 40 + i * ROW_H, node: n });
    }
    const height = 40 + Math.max(counters.person, counters.organization, counters.counterparty, 1) * ROW_H;
    return { pos, height };
  }, [graph]);

  const edgeEndpoints = (e: AffiliationEdge | FlowEdge) => {
    const a = e.kind === "affiliation" ? layout.pos.get(`person:${e.personId}`) : layout.pos.get(e.from);
    const b = e.kind === "affiliation" ? layout.pos.get(`org:${e.organizationId}`) : layout.pos.get(e.to);
    return a && b ? { a, b } : null;
  };

  const flowLabel = (e: FlowEdge) =>
    `${e.donation ? "寄附" : e.direction === "income" ? "収入" : "支払"} ${e.amount.toLocaleString("ja-JP")}円（${e.years.join("・")}年、${e.count}件）`;

  return (
    <div>
      <svg
        viewBox={`0 0 620 ${layout.height}`}
        className="h-auto w-full"
        role="img"
        aria-label="人物・政治団体・相手先の関係と資金の流れの図。破線は関連、矢印つきの実線は資金の流れ。"
      >
        <defs>
          <marker id="fund-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" fill="currentColor" />
          </marker>
        </defs>
        <text x={COL_X.person} y={18} textAnchor="middle" className="fill-on-surface-variant text-[11px]">人物</text>
        <text x={COL_X.organization} y={18} textAnchor="middle" className="fill-on-surface-variant text-[11px]">政治団体</text>
        <text x={COL_X.counterparty} y={18} textAnchor="middle" className="fill-on-surface-variant text-[11px]">相手先</text>
        {graph.edges.map((e) => {
          const ends = edgeEndpoints(e);
          if (!ends) return null;
          const { a, b } = ends;
          const leftToRight = a.x < b.x;
          const x1 = a.x + (leftToRight ? NODE_W / 2 : -NODE_W / 2);
          const x2 = b.x + (leftToRight ? -NODE_W / 2 : NODE_W / 2);
          const selected = selectedEdgeId === e.id;
          const label = e.kind === "flow" ? flowLabel(e) : "関連（ID）";
          return (
            <g
              key={e.id}
              className={`cursor-pointer ${selected ? "text-primary" : "text-on-surface-variant"}`}
              onClick={() => onSelectEdge(e.id)}
            >
              <title>{label}</title>
              <line
                x1={x1}
                y1={a.y}
                x2={x2}
                y2={b.y}
                stroke="currentColor"
                strokeWidth={selected ? 3 : 1.5}
                strokeDasharray={e.kind === "affiliation" ? "5 4" : undefined}
                markerEnd={e.kind === "flow" ? "url(#fund-arrow)" : undefined}
              />
              {e.kind === "flow" ? (
                <text x={(x1 + x2) / 2} y={(a.y + b.y) / 2 - 4} textAnchor="middle" className="fill-on-surface text-[9px]">
                  {`${e.donation ? "寄附" : "支払"} ${Math.round(e.amount / 1000).toLocaleString("ja-JP")}千円`}
                </text>
              ) : null}
            </g>
          );
        })}
        {[...layout.pos.values()].map(({ x, y, node }) => (
          <g key={node.id}>
            <rect
              x={x - NODE_W / 2}
              y={y - NODE_H / 2}
              width={NODE_W}
              height={NODE_H}
              rx={node.type === "person" ? 18 : node.type === "organization" ? 4 : 10}
              className="fill-surface-container-high stroke-outline"
              strokeWidth={1}
            />
            <text x={x} y={y + 4} textAnchor="middle" className="fill-on-surface text-[11px]">
              {wrapLabel(node.label)}
              <title>{node.label}</title>
            </text>
          </g>
        ))}
      </svg>
      <p className="mt-2 text-xs text-on-surface-variant">
        凡例：破線＝人物と政治団体の関連（IDによる紐付け、資金の流れではありません）／矢印つき実線＝資金の流れ（照合済みの明細のみ）。
      </p>
      <ul className="mt-3 space-y-2" aria-label="図の辺の一覧">
        {graph.edges
          .filter((e): e is FlowEdge => e.kind === "flow")
          .map((e) => {
            const from = graph.nodes.find((n) => n.id === e.from)?.label ?? e.from;
            const to = graph.nodes.find((n) => n.id === e.to)?.label ?? e.to;
            return (
              <li key={e.id}>
                <button
                  type="button"
                  onClick={() => onSelectEdge(e.id)}
                  aria-pressed={selectedEdgeId === e.id}
                  className="min-h-11 w-full rounded-lg border border-outline-variant px-3 py-2 text-left text-sm text-on-surface hover:bg-surface-container-high focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
                >
                  {from} → {to}：{flowLabel(e)}
                </button>
              </li>
            );
          })}
      </ul>
    </div>
  );
}
