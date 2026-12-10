/**
 * /designated-managers 指定管理者（公の施設の管理を任せる団体）の指定議案を施設ごとに整理したページ。
 * データは src/data/designatedManagers.json（scripts/build-designated-managers.mjs）。
 * 団体名は会議録の市長の提案理由説明に明記されたものだけ。指定期間・指定管理料は公開資料で確認できないため掲載しない。
 */
import { Link, useLocation } from "react-router-dom";
import data from "../data/designatedManagers.json";
import { Breadcrumbs } from "../components/Breadcrumbs";
import { JsonLd } from "../components/JsonLd";
import { SectionCard } from "../components/SectionCard";
import { formatJapaneseDate } from "../config/site";
import { usePageTitle } from "../hooks/usePageTitle";
import { getSeoForPath } from "../lib/seo";

const linkClass =
  "underline decoration-1 underline-offset-2 text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

interface Designation {
  billId: string;
  billNumber: string;
  session: string;
  facility: string;
  votingDate: string;
  result: string;
  committee: string | null;
  designee: string | null;
  designeeSource: { kind: string; meetingDates: string[]; url: string | null } | null;
  resultDocumentUrl: string | null;
}
interface Facility {
  id: string;
  facility: string;
  latestDesignation: string;
  designations: Designation[];
  auditMentions: { facility: string; organization: string; result: string | null; auditDocumentId: string; auditTitle: string; pdfUrl: string }[];
}
const file = data as unknown as { description: string; checkedAt: string; totals: { bills: number; withDesignee: number; facilities: number; auditCrossChecked: number }; facilities: Facility[] };

export function DesignatedManagersPage() {
  const location = useLocation();
  const seo = getSeoForPath(location.pathname);
  usePageTitle(seo);
  const { totals, facilities } = file;

  return (
    <div className="mx-auto max-w-3xl space-y-4 px-4 py-4 sm:px-6">
      {seo.jsonLd.map((entry) => (
        <JsonLd key={entry.id} id={entry.id} data={entry.data} />
      ))}
      <Breadcrumbs items={seo.breadcrumbs} />
      <h1 className="text-xl font-semibold text-on-surface sm:text-2xl">指定管理者の指定（施設ごと）</h1>
      <p className="text-sm leading-relaxed text-on-surface-variant">
        市の施設の管理を民間の団体などに任せる「指定管理者」は、市議会の議決を経て指定されます。延岡市議会で議決された「指定管理者の指定」の議案を施設ごとに整理しています。
      </p>
      <div className="rounded-xl bg-surface-container-low p-3 text-xs leading-relaxed text-on-surface-variant">
        <p>
          議案 {totals.bills}件・施設 {totals.facilities}件。指定管理者の団体名は、会議録の市長の提案理由説明に明記されているもの（{totals.withDesignee}件）だけを掲載し、それ以外は「未確認」としています。議案書は市のサイトで公開されていないため、会議録で確認できない議案の団体名は確認できていません。
        </p>
        <p className="mt-1">
          指定の期間・指定管理料は、公開資料で確認できないため掲載していません。議決日は指定の開始日ではありません。新しい議決があっても、前の指定の期間が終わるまでは前の指定管理者が管理しています。
          「監査での記載」は、延岡市監査委員の財政援助団体等監査で、その施設の指定管理者として監査を受けた団体です（監査の対象年度の管理者で、議決の時期とは一致しない場合があります）。
        </p>
        <p className="mt-1">最終確認日：{formatJapaneseDate(file.checkedAt)}</p>
      </div>

      <SectionCard title="施設の一覧（五十音順）">
        <ul className="space-y-2">
          {facilities.map((f) => (
            <li key={f.id} id={f.id} className="scroll-mt-20 rounded-lg border border-outline-variant p-3">
              <h3 className="break-words text-sm font-semibold text-on-surface">{f.facility}</h3>
              <ol className="mt-1 space-y-1 text-sm">
                {f.designations.map((d, i) => (
                  <li key={d.billId} className="break-words">
                    <span className="text-xs text-on-surface-variant">{i === 0 ? "最新の議決" : "過去の議決"}：</span>
                    {formatJapaneseDate(d.votingDate)}
                    <Link to={`/bills/votes/${d.billId}`} className={linkClass}>
                      {d.session} {d.billNumber}
                    </Link>
                    （{d.result}）
                    <br />
                    指定管理者：
                    {d.designee ? (
                      <>
                        {d.designee}
                        <span className="text-xs text-on-surface-variant">
                          （出典：
                          {d.designeeSource?.url ? (
                            <a href={d.designeeSource.url} target="_blank" rel="noopener noreferrer" className={linkClass}>
                              会議録（市長の提案理由説明）
                            </a>
                          ) : (
                            "会議録（市長の提案理由説明）"
                          )}
                          ）
                        </span>
                      </>
                    ) : (
                      <span className="text-on-surface-variant">未確認（会議録で団体名を確認できず、議案書は非公開）</span>
                    )}
                  </li>
                ))}
              </ol>
              {f.auditMentions.length > 0 && (
                <ul className="mt-1 text-xs text-on-surface-variant">
                  {f.auditMentions.map((a) => (
                    <li key={a.auditDocumentId + a.organization} className="break-words">
                      監査での記載：{a.organization}（
                      <Link to={`/audits#${a.auditDocumentId}`} className={linkClass}>
                        {a.auditTitle}
                      </Link>
                      ）
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      </SectionCard>
    </div>
  );
}
