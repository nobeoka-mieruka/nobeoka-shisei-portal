import { Link } from "react-router-dom";
import { MATRIX_STATES, type MatrixRow, type MatrixState } from "../../lib/politicalFundMatrix";
import { toEraYearLabel } from "../../config/site";

const linkClass =
  "underline decoration-1 underline-offset-2 text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

const STATE_NOTE: Record<MatrixState, string> = {
  登録済み: "報告書を登録している年分",
  原本閲覧可: "報告書本体の公式PDFを閲覧できる",
  原本照合済み: "報告書本体を原本で確認済み",
  明細抽出済み: "原本で照合した明細が1件以上",
  要旨のみ: "県公表の要旨から総額（または寄附）だけを収録",
  明細記載なし: "原本に個別明細の記載がない",
  収支0円: "収入・支出ともに0円",
  取得不能: "公式資料を取得できない",
  公開終了: "県の公開が終了（保存版・リンク切れ）",
  所在未確認: "登録済みの年分の間で、報告書を登録していない年分（0円ではない）",
  関連未確認: "一次資料で関係を確認できた政治団体がない人物（関係がないという意味ではない）",
  訂正確認中: "前後の年分の繰越額が資料間で一致しない",
};

/**
 * TASK-263：人物×政治団体×年分の収録マトリクス（12区分）。集計はビルド時（src/lib/dataStatusHeavy.ts）。
 * 区分は排他的ではない。関係は一次資料で確認したものだけ（同姓同名・名称の類似では結び付けない）。
 */
export function PoliticalFundMatrixPanel({
  matrix,
}: {
  matrix: { persons: number; personsWithOrganizations: number; personOrganizationPairs: number; cells: number; counts: Record<MatrixState, number>; rows: MatrixRow[] };
}) {
  const withOrgs = matrix.rows.filter((r) => r.organizations.length > 0);
  const without = matrix.rows.filter((r) => r.organizations.length === 0);
  return (
    <div className="space-y-3 text-sm">
      <p className="text-xs leading-relaxed text-on-surface-variant">
        現職・元職の市議会議員と現職・歴代の市長 {matrix.persons}人について、一次資料で関係を確認できた政治団体と、その年分ごとの収録状況です。関係を確認できた人物 {matrix.personsWithOrganizations}人・人物と団体の組 {matrix.personOrganizationPairs}組・年分のマス {matrix.cells}件。1つのマスが複数の区分に当てはまることがあります。
      </p>
      <dl className="grid grid-cols-1 gap-1 sm:grid-cols-2">
        {MATRIX_STATES.map((s) => (
          <div key={s} className="rounded-lg bg-surface-container-low px-3 py-2">
            <dt className="text-xs text-on-surface-variant">
              {s}
              <span className="block">{STATE_NOTE[s]}</span>
            </dt>
            <dd className="font-semibold tabular-nums">
              {matrix.counts[s]}
              {s === "関連未確認" ? "人" : "件"}
            </dd>
          </div>
        ))}
      </dl>
      <details>
        <summary className={`cursor-pointer py-2 ${linkClass}`}>人物ごとの内訳（関係を確認できた{withOrgs.length}人）</summary>
        <ul className="mt-1 space-y-2">
          {withOrgs.map((r) => (
            <li key={r.person.id} className="rounded-lg border border-outline-variant p-2">
              <Link to={r.person.profileHref} className={linkClass}>
                {r.person.name}
              </Link>
              <span className="text-xs text-on-surface-variant">（{r.person.role}）</span>
              <ul className="mt-1 space-y-1 text-xs">
                {r.organizations.map((o) => (
                  <li key={o.organizationId} className="break-words">
                    <Link to={`/political-funds/${o.organizationId}`} className={linkClass}>
                      {o.organizationName}
                    </Link>
                    ：
                    {o.cells.length === 0
                      ? "報告書の登録なし"
                      : o.cells.map((c) => `${toEraYearLabel(c.year)}分（${c.states.filter((s) => s !== "登録済み").join("・") || "登録済み"}）`).join("、")}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      </details>
      <details>
        <summary className={`cursor-pointer py-2 ${linkClass}`}>関係を確認できた政治団体がない人物（{without.length}人）</summary>
        <p className="mt-1 text-xs leading-relaxed text-on-surface-variant">
          {without.map((r) => r.person.name).join("、")}
        </p>
        <p className="mt-1 text-xs text-on-surface-variant">政治団体がないという意味ではなく、関係を示す一次資料をまだ確認できていないという意味です。</p>
      </details>
    </div>
  );
}
