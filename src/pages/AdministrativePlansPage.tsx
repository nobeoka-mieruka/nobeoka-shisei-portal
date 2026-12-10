/**
 * /plans 行政計画と行政評価。
 * データは src/data/administrativePlans.json（公式ページに書かれた計画名・計画期間・担当課・更新日、公表された評価の件数）。
 */
import { useLocation } from "react-router-dom";
import data from "../data/administrativePlans.json";
import { Breadcrumbs } from "../components/Breadcrumbs";
import { JsonLd } from "../components/JsonLd";
import { SectionCard } from "../components/SectionCard";
import { formatJapaneseDate } from "../config/site";
import { usePageTitle } from "../hooks/usePageTitle";
import { getSeoForPath } from "../lib/seo";

const linkClass =
  "underline decoration-1 underline-offset-2 text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

interface Plan { id: string; name: string; category: string; period: string | null; department: string | null; pageUpdated: string; url: string }
interface Evaluation { id: string; name: string; summary: string; evaluator: string; pageUpdated: string; url: string }
const file = data as unknown as { description: string; checkedAt: string; plans: Plan[]; evaluations: Evaluation[]; notPublished: { name: string; note: string }[] };

export function AdministrativePlansPage() {
  const location = useLocation();
  const seo = getSeoForPath(location.pathname);
  usePageTitle(seo);

  return (
    <div className="mx-auto max-w-3xl space-y-4 px-4 py-4 sm:px-6">
      {seo.jsonLd.map((entry) => (
        <JsonLd key={entry.id} id={entry.id} data={entry.data} />
      ))}
      <Breadcrumbs items={seo.breadcrumbs} />
      <h1 className="text-xl font-semibold text-on-surface sm:text-2xl">行政計画と行政評価</h1>
      <p className="text-sm leading-relaxed text-on-surface-variant">
        延岡市の公式ホームページに掲載されている主な行政計画と、公表されている行政評価の結果を整理しています。計画の内容は、各計画の公式ページ（PDF）でご確認ください。
      </p>
      <p className="rounded-xl bg-surface-container-low p-3 text-xs leading-relaxed text-on-surface-variant">
        計画期間と担当課は、公式ページに書かれているものだけを記載し、書かれていない場合は「ページに記載なし」としています（計画書のPDFには書かれている場合があります）。更新日は公式ページの更新日で、計画の策定日ではありません。最終確認日：{formatJapaneseDate(file.checkedAt)}
      </p>

      <SectionCard title={`行政計画（${file.plans.length}件）`}>
        <ul className="space-y-2">
          {file.plans.map((p) => (
            <li key={p.id} id={p.id} className="scroll-mt-20 rounded-lg border border-outline-variant p-3 text-sm">
              <a href={p.url} target="_blank" rel="noopener noreferrer" className={`break-words font-semibold ${linkClass}`}>
                {p.name}
              </a>
              <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs text-on-surface-variant">
                <dt>分野</dt>
                <dd>{p.category}</dd>
                <dt>計画期間</dt>
                <dd>{p.period ?? "ページに記載なし"}</dd>
                <dt>担当課</dt>
                <dd>{p.department ?? "ページに記載なし"}</dd>
                <dt>ページ更新日</dt>
                <dd>{formatJapaneseDate(p.pageUpdated)}</dd>
              </dl>
            </li>
          ))}
        </ul>
      </SectionCard>

      <SectionCard title="公表されている行政評価">
        <ul className="space-y-2">
          {file.evaluations.map((e) => (
            <li key={e.id} id={e.id} className="scroll-mt-20 rounded-lg border border-outline-variant p-3 text-sm">
              <a href={e.url} target="_blank" rel="noopener noreferrer" className={`break-words font-semibold ${linkClass}`}>
                {e.name}
              </a>
              <p className="mt-1 leading-relaxed">{e.summary}</p>
              <p className="mt-1 text-xs text-on-surface-variant">
                評価：{e.evaluator}（ページ更新日 {formatJapaneseDate(e.pageUpdated)}）。市による自己評価・会議での検証の結果で、当サイトの評価ではありません。
              </p>
            </li>
          ))}
        </ul>
        <ul className="mt-3 text-xs text-on-surface-variant">
          {file.notPublished.map((n) => (
            <li key={n.name}>
              {n.name}：{n.note}
            </li>
          ))}
        </ul>
      </SectionCard>
    </div>
  );
}
