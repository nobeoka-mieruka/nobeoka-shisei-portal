import { Link } from "react-router-dom";
import { SectionCard } from "../SectionCard";

/**
 * 人物ページから会議録検索（第1段階：書誌情報）へ移る欄。発言の件数は表示しない（件数で活動を評価しないため）。
 * 人物IDは、氏名が1人だけに一致し、選挙の当選記録（議員）または任期（市長）で発言日に在任していたと確認できた発言だけに付いている。
 */
export function MinutesSearchLink({ personId, name, roleLabel }: { personId: string; name: string; roleLabel: "議員" | "市長" }) {
  return (
    <SectionCard title="会議録での発言" id="minutes">
      <p className="text-sm leading-relaxed text-on-surface-variant">
        本会議の会議録（平成12年以降）で、{name}{roleLabel === "議員" ? "議員" : "市長"}が発言した会議日・会期・発言当時の役職を検索し、公式の会議録の該当箇所を開けます。
      </p>
      <Link
        to={`/council-minutes/search?person=${encodeURIComponent(personId)}`}
        className="mt-2 inline-flex min-h-11 items-center text-sm font-medium text-primary underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        会議録検索で発言を探す
      </Link>
      <p className="mt-1 text-xs leading-relaxed text-on-surface-variant">
        同姓同名などで本人と確認できない発言は含めていません。発言の回数は活動の評価を示すものではありません。
      </p>
    </SectionCard>
  );
}
