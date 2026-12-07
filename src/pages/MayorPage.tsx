import mayorData from "../data/mayor.json";
import mayorPromisesData from "../data/mayorPromises.json";
import mayorAssetDisclosuresData from "../data/mayorAssetDisclosures.json";
import billVotesData from "../data/billVotes.json";
import archiveMayorsData from "../data/archiveMayors.json";
import type { ArchiveMayor } from "../types/historicalArchive";
import { PoliticalFundProfileSection } from "../components/politicalFunds/PoliticalFundProfileSection";
import { getSortedMayorPressConferences } from "../data/mayorPressConferences";
import type { BillVoteItem, Mayor, MayorAssetDisclosuresData, MayorPromisesData } from "../types";
import { Avatar } from "../components/Avatar";
import { SnsLinks } from "../components/SnsLinks";
import { SectionCard } from "../components/SectionCard";
import { StatCard } from "../components/StatCard";
import { SourceList } from "../components/SourceList";
import { publicBills } from "../lib/billVotes";
import { LastUpdatedInfo } from "../components/LastUpdatedInfo";
import { LastUpdated } from "../components/LastUpdated";
import { Breadcrumbs } from "../components/Breadcrumbs";
import { JsonLd } from "../components/JsonLd";
import { CorrectionRequestButton } from "../components/CorrectionRequestButton";
import { EmptyState } from "../components/EmptyState";
import { PlayIcon, GlobeIcon, ChartBarIcon, YenIcon } from "../components/icons";
import { usePageTitle } from "../hooks/usePageTitle";
import { Link, useLocation } from "react-router-dom";
import { aggregateCategoryStatus } from "../lib/mayorPromiseStatus";
import {
  MAYOR_PROMISE_GLOSSARY,
  MAYOR_PROMISE_LEVELS,
  MAYOR_PROMISE_SCALE_NOTE,
  mayorPromiseCounts,
} from "../lib/mayorPromiseTerms";
import { GlossaryNote } from "../components/GlossaryNote";
import { MayorPromiseStatusBadge } from "../components/mayor/MayorPromiseStatusBadge";
import { formatJapaneseDate } from "../config/site";
import { getSeoForPath } from "../lib/seo";

const mayor = mayorData as Mayor;
// Phase309：政治資金セクションは政治家ID（archiveMayors.json のid）で団体を引く。現職市長のIDはデータから求める。
const currentMayorId = (archiveMayorsData as ArchiveMayor[]).find((m) => m.isCurrentMayor)?.id;
const promisesData = mayorPromisesData as MayorPromisesData;
const assetDisclosures = mayorAssetDisclosuresData as MayorAssetDisclosuresData;
const assetDisclosureCount = assetDisclosures.groups.reduce((sum, g) => sum + g.documents.length, 0);
const pressConferences = getSortedMayorPressConferences();
const billVotes = publicBills(billVotesData as BillVoteItem[]);
const mayorSubmittedBills = billVotes
  .filter((b) => b.proposerType === "mayor")
  .sort((a, b) => (b.votingDate ?? b.submittedDate ?? "").localeCompare(a.votingDate ?? a.submittedDate ?? ""));

const linkClass =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

const termStartEntry = mayor.career.find((c) => c.description.includes("市長") && c.description.includes("就任"));
const termStart = termStartEntry?.year ?? mayor.career[mayor.career.length - 1]?.year;

export function MayorPage() {
  const location = useLocation();
  const seo = getSeoForPath(location.pathname);
  usePageTitle(seo);

  return (
    <div className="mx-auto max-w-3xl space-y-4 px-4 py-4 sm:px-6">
      {seo.jsonLd.map((entry) => (
        <JsonLd key={entry.id} id={entry.id} data={entry.data} />
      ))}
      <Breadcrumbs items={seo.breadcrumbs} />
      <section className="rounded-2xl bg-surface-container-low p-5 shadow-e1 sm:p-6">
        <div className="flex flex-col items-center gap-4 text-center sm:flex-row sm:text-left">
          <Avatar name={mayor.name} photoUrl={mayor.photoUrl} color="#375ca8" size="xl" loading="eager" />
          <div className="min-w-0 flex-1">
            <p className="text-sm text-on-surface-variant">延岡市長</p>
            <h1 className="text-2xl font-semibold text-on-surface">{mayor.name}</h1>
            <p className="text-sm text-on-surface-variant">{mayor.nameKana}</p>
            <div className="mt-1 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-sm text-on-surface-variant sm:justify-start">
              {mayor.termCount && <span>当選{mayor.termCount}回</span>}
              {termStart && (
                <>
                  {mayor.termCount && <span aria-hidden>・</span>}
                  <span>任期 {termStart}〜</span>
                </>
              )}
            </div>
          </div>
        </div>

        <p className="mt-4 text-base leading-loose text-on-surface">{mayor.profile}</p>

        <Link
          to="/mayor/policy-progress"
          className={`mt-4 inline-flex min-h-11 items-center gap-1.5 rounded-full bg-primary px-4 py-2 text-sm font-medium text-on-primary transition hover:opacity-90 ${linkClass}`}
        >
          <ChartBarIcon className="h-4 w-4" />
          公約の進捗状況
        </Link>

        <Link
          to="/mayor/entertainment-expenses"
          className={`mt-4 inline-flex min-h-11 items-center gap-1.5 rounded-full border border-outline-variant px-4 py-2 text-sm font-medium text-on-surface-variant transition hover:bg-surface-container-high ${linkClass}`}
        >
          <YenIcon className="h-4 w-4" />
          市長交際費を見る
        </Link>

        {mayor.officialUrl && (
          <a
            href={mayor.officialUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="延岡市長 公式ホームページを新しいタブで開く"
            className={`mt-4 inline-flex min-h-11 items-center gap-1.5 rounded-full bg-primary-container px-4 py-2 text-sm font-medium text-on-primary-container transition hover:opacity-90 ${linkClass}`}
          >
            <GlobeIcon className="h-4 w-4" />
            公式ホームページ
          </a>
        )}
        <SnsLinks links={mayor.sns} className="mt-4" />
        {mayor.sourceUrl && (
          <a
            href={mayor.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="このページの情報源を新しいタブで開く"
            className={`mt-4 inline-flex min-h-11 items-center gap-1.5 rounded-full border border-outline-variant px-4 py-2 text-sm font-medium text-on-surface-variant transition hover:bg-surface-container-high ${linkClass}`}
          >
            <GlobeIcon className="h-4 w-4" />
            情報源を見る
          </a>
        )}
      </section>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard
          label={MAYOR_PROMISE_LEVELS.policyArea.statLabel}
          value={mayorPromiseCounts.policyArea}
          unit="件"
          hint={`${MAYOR_PROMISE_LEVELS.policyArea.definition}${MAYOR_PROMISE_SCALE_NOTE}`}
        />
        <StatCard
          label={MAYOR_PROMISE_LEVELS.promise.statLabel}
          value={mayorPromiseCounts.promise}
          unit="件"
          hint={`${MAYOR_PROMISE_LEVELS.promise.definition}${MAYOR_PROMISE_SCALE_NOTE}`}
        />
        <StatCard
          label={MAYOR_PROMISE_LEVELS.measure.statLabel}
          value={mayorPromiseCounts.measure}
          unit="件"
          hint={`${MAYOR_PROMISE_LEVELS.measure.definition}${MAYOR_PROMISE_SCALE_NOTE}`}
        />
        <StatCard label="任期開始" value={termStart ?? "情報確認中"} compact />
        <StatCard label="SNS" value={mayor.sns.length} unit="件" />
      </div>

      <GlossaryNote term={MAYOR_PROMISE_GLOSSARY.term} definition={MAYOR_PROMISE_GLOSSARY.definition} />

      {mayor.career.length > 0 && (
        <SectionCard title="経歴">
          <ul className="space-y-2">
            {mayor.career.map((c) => (
              <li key={c.id} className="flex gap-3 text-sm">
                <span className="w-28 shrink-0 text-on-surface-variant">{c.year}</span>
                <span className="text-on-surface">{c.description}</span>
              </li>
            ))}
          </ul>
        </SectionCard>
      )}

      <SectionCard title={`公約の${MAYOR_PROMISE_LEVELS.policyArea.label}（${mayorPromiseCounts.policyArea}件）`}>
        <p className="mb-3 text-xs leading-relaxed text-on-surface-variant">
          {MAYOR_PROMISE_SCALE_NOTE}下の{mayorPromiseCounts.policyArea}件はいちばん大きな区分で、それぞれに
          {MAYOR_PROMISE_LEVELS.promise.label}が含まれます。
        </p>
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {mayor.pledges.map((p) => {
            const category = promisesData.categories.find((c) => c.id === p.id);
            const status = aggregateCategoryStatus(promisesData.promises, p.id);
            const to = category ? `/mayor/policy-progress#${category.anchor}` : "/mayor/policy-progress";
            return (
              <li key={p.id}>
                <Link
                  to={to}
                  className={`block rounded-lg border border-outline-variant p-3 transition hover:bg-surface-container-high ${linkClass}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-medium text-on-surface">{p.title}</p>
                    {status && <MayorPromiseStatusBadge status={status} className="shrink-0" />}
                  </div>
                  {p.category && <p className="mt-1 text-xs text-on-surface-variant">{p.category}</p>}
                  <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-on-surface-variant">
                    {p.description}
                  </p>
                  <p className="mt-2 border-t border-outline-variant pt-2 text-sm text-primary">
                    詳しい進捗と根拠資料を見る
                  </p>
                </Link>
              </li>
            );
          })}
        </ul>
      </SectionCard>

      <SectionCard title="市長提出議案">
        {mayorSubmittedBills.length > 0 ? (
          <>
            <p className="mb-3 text-xs leading-relaxed text-on-surface-variant">
              市長が提出した議案のうち、公開資料で確認できたものを新しい順に表示しています。
            </p>
            <ul className="space-y-2">
              {mayorSubmittedBills.slice(0, 5).map((bill) => (
                <li key={bill.id}>
                  <Link
                    to={`/bills/votes/${bill.id}`}
                    className={`block rounded-lg border border-outline-variant p-3 transition hover:bg-surface-container-high ${linkClass}`}
                  >
                    <div className="flex flex-wrap items-center gap-2 text-xs text-on-surface-variant">
                      <span>{bill.billNumber}</span>
                      <span>{bill.session}</span>
                    </div>
                    <p className="mt-1 font-medium text-on-surface">{bill.billTitle}</p>
                    <p className="mt-1 text-xs text-on-surface-variant">議決結果：{bill.result}</p>
                  </Link>
                </li>
              ))}
            </ul>
            {mayorSubmittedBills.length > 5 && (
              <Link to="/bills/votes" className={`mt-3 inline-flex min-h-11 items-center text-sm font-medium text-primary underline ${linkClass}`}>
                市長提出議案をすべて見る
              </Link>
            )}
          </>
        ) : (
          <EmptyState message="現在、公開資料を確認しながら順次追加しています。" status="under_review" />
        )}
      </SectionCard>

      {pressConferences.length > 0 && (
        <SectionCard title="市長定例記者会見・発表">
          <p className="mb-3 text-xs leading-relaxed text-on-surface-variant">
            延岡市公式ホームページに掲載された市長定例記者会見の発表内容を、そのまま整理して掲載しています。当サイトは延岡市公式サイトではありません。
          </p>
          <ul className="space-y-2">
            {pressConferences.map((c) => (
              <li key={c.date}>
                <Link
                  to={`/mayor/press-conferences/${c.date}`}
                  className={`block rounded-lg border border-outline-variant p-3 transition hover:bg-surface-container-high ${linkClass}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-medium text-on-surface">{c.title}</p>
                    <span className="shrink-0 rounded-full bg-primary-container px-2.5 py-0.5 text-xs font-semibold text-on-primary-container">
                      延岡市公式発表
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-on-surface-variant">
                    開催日：{formatJapaneseDate(c.date)}／発表事項{c.announcements.length}件
                  </p>
                  {c.sourceNotice && (
                    <p className="mt-1 text-xs text-on-surface-variant">※題名の年の表記は公式ページのまま掲載しています（詳しくは発表内容のページ）</p>
                  )}
                  <p className="mt-2 border-t border-outline-variant pt-2 text-sm text-primary">
                    発表内容を見る
                  </p>
                </Link>
              </li>
            ))}
          </ul>
          <Link to="/mayor/press-conferences" className={`mt-3 inline-flex min-h-11 items-center text-sm font-medium text-primary underline ${linkClass}`}>
            市長定例記者会見をすべて見る
          </Link>
        </SectionCard>
      )}

      {mayor.policies.length > 0 && (
        <SectionCard title="市政方針">
          <ul className="space-y-3">
            {mayor.policies.map((s) => (
              <li key={s.id} className="rounded-lg border border-outline-variant p-3">
                <div className="flex flex-wrap items-center gap-2 text-xs text-on-surface-variant">
                  {s.date && <span>{s.date}</span>}
                </div>
                <p className="mt-1 font-medium text-on-surface">{s.title}</p>
                <p className="mt-1 text-sm leading-relaxed text-on-surface-variant">{s.body}</p>
              </li>
            ))}
          </ul>
        </SectionCard>
      )}

      {mayor.videos.length > 0 && (
        <SectionCard title="動画">
          <ul className="space-y-2">
            {mayor.videos.map((v) => (
              <li key={v.id}>
                <a
                  href={v.url}
                  target="_blank"
                  rel="noreferrer noopener"
                  aria-label={`${v.title}を新しいタブで開く`}
                  className={`flex items-center gap-3 rounded-lg border border-outline-variant p-3 transition hover:bg-surface-container-high ${linkClass}`}
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-tertiary-container text-on-tertiary-container">
                    <PlayIcon className="h-5 w-5" />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-on-surface">{v.title}</span>
                    {v.date && <span className="block text-xs text-on-surface-variant">{v.date}</span>}
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </SectionCard>
      )}

      {assetDisclosureCount > 0 && (
        <SectionCard title={`市長の資産などの公開（${assetDisclosureCount}件）`}>
          <p className="text-sm leading-relaxed text-on-surface">
            「{assetDisclosures.legalBasis}」に基づき、延岡市が公開している資産報告書です。
          </p>
          <p className="mt-2 text-xs leading-relaxed text-on-surface-variant">{assetDisclosures.overview}</p>

          <h3 className="mt-4 text-sm font-semibold text-on-surface">公開される報告書の種類</h3>
          <dl className="mt-2 space-y-2">
            {assetDisclosures.reportTypes.map((t) => (
              <div key={t.id} className="rounded-lg border border-outline-variant p-3">
                <dt className="text-sm font-medium text-on-surface">{t.name}</dt>
                <dd className="mt-1 text-xs leading-relaxed text-on-surface-variant">{t.description}</dd>
              </div>
            ))}
          </dl>

          {assetDisclosures.groups.map((group) => (
            <div key={group.id} className="mt-4">
              <h3 className="text-sm font-semibold text-on-surface">{group.label}</h3>
              <ul className="mt-2 space-y-2">
                {group.documents.map((doc) => (
                  <li key={doc.id}>
                    <a
                      href={doc.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`${doc.label}（延岡市公式ホームページのPDF）を新しいタブで開く`}
                      className={`flex min-h-11 items-center gap-3 rounded-lg border border-outline-variant p-3 transition hover:bg-surface-container-high ${linkClass}`}
                    >
                      <GlobeIcon className="h-4 w-4 shrink-0 text-on-surface-variant" aria-hidden />
                      <span className="min-w-0">
                        <span className="block text-sm font-medium text-on-surface">{doc.label}</span>
                        <span className="block text-xs text-on-surface-variant">
                          延岡市公式ホームページ／{doc.fileType}
                          {doc.fileSizeLabel ? `／${doc.fileSizeLabel}` : ""}
                        </span>
                        {doc.note && (
                          <span className="mt-1 block text-xs leading-relaxed text-on-surface-variant">{doc.note}</span>
                        )}
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ))}

          <p className="mt-4 text-xs leading-relaxed text-on-surface-variant">
            {assetDisclosures.originalInspection}
            <br />
            出典：
            <a
              href={assetDisclosures.sourcePageUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={`underline ${linkClass}`}
            >
              {assetDisclosures.sourcePageTitle}
            </a>
            （公式ページ更新日 {formatJapaneseDate(assetDisclosures.sourcePageUpdatedAt)}／当サイト最終確認日{" "}
            {formatJapaneseDate(assetDisclosures.lastVerified)}）
          </p>
        </SectionCard>
      )}

      {currentMayorId && <PoliticalFundProfileSection politicianId={currentMayorId} politicianName={mayor.name} />}

      {mayor.sources && mayor.sources.length > 0 && (
        <SectionCard title="出典・参考資料">
          <SourceList sources={mayor.sources} />
        </SectionCard>
      )}

      <LastUpdatedInfo verifiedAt={mayor.verifiedAt} updatedAt={mayor.updatedAt} className="px-1" />
      <LastUpdated className="px-1" />

      <CorrectionRequestButton pageName={`${mayor.name}（市長）`} />
    </div>
  );
}
