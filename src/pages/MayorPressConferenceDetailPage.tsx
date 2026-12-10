import { Link, useLocation, useParams } from "react-router-dom";
import { getMayorPressConferenceByDate } from "../data/mayorPressConferences";
import { Breadcrumbs } from "../components/Breadcrumbs";
import { JsonLd } from "../components/JsonLd";
import { SectionCard } from "../components/SectionCard";
import { MayorPressConferenceAnnouncementCard } from "../components/MayorPressConferenceAnnouncementCard";
import { LastUpdatedInfo } from "../components/LastUpdatedInfo";
import { CorrectionRequestButton } from "../components/CorrectionRequestButton";
import { GlobeIcon } from "../components/icons";
import { usePageTitle } from "../hooks/usePageTitle";
import { formatJapaneseDate } from "../config/site";
import { getSeoForPath } from "../lib/seoDetail";

export function MayorPressConferenceDetailPage() {
  const { date } = useParams<{ date: string }>();
  const location = useLocation();
  const conference = date ? getMayorPressConferenceByDate(date) : undefined;
  const seo = getSeoForPath(location.pathname);

  usePageTitle(seo);

  if (!conference) {
    return (
      <div className="mx-auto max-w-3xl space-y-4 px-4 py-4 sm:px-6">
        <Breadcrumbs
          items={[{ label: "ホーム", to: "/" }, { label: "市長情報", to: "/mayor" }, { label: "記者会見" }]}
        />
        <p className="rounded-xl bg-surface-container-low p-8 text-center text-sm text-on-surface-variant">
          お探しの記者会見の情報が見つかりませんでした。
        </p>
        <Link
          to="/mayor"
          className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-primary-container px-4 py-2 text-sm font-medium text-on-primary-container transition hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          市長情報に戻る
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4 px-4 py-4 sm:px-6">
      {seo.jsonLd.map((entry) => (
        <JsonLd key={entry.id} id={entry.id} data={entry.data} />
      ))}
      <Breadcrumbs
        items={[
          { label: "ホーム", to: "/" },
          { label: "市長情報", to: "/mayor" },
          { label: conference.title },
        ]}
      />

      <div className="rounded-2xl bg-gradient-to-br from-primary-container to-surface-container-low p-5 shadow-e1 sm:p-6">
        <span className="inline-flex rounded-full bg-surface-container-lowest px-2.5 py-0.5 text-xs font-semibold text-on-surface">
          延岡市公式発表
        </span>
        <h1 className="mt-2 text-xl font-semibold leading-relaxed text-on-primary-container break-words sm:text-2xl">
          {conference.title}
        </h1>
        <p className="mt-1 text-sm text-on-primary-container/80">開催日：{formatJapaneseDate(conference.date)}</p>
        <a
          href={conference.sourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="延岡市公式ホームページで見る（延岡市公式ホームページの記者会見情報を新しいタブで開く）"
          className="mt-4 inline-flex min-h-11 items-center gap-1.5 rounded-full bg-primary px-4 py-2 text-sm font-medium text-on-primary transition hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <GlobeIcon className="h-4 w-4" />
          延岡市公式ホームページで見る
        </a>
      </div>

      <p className="rounded-xl bg-surface-container-low p-3 text-xs leading-relaxed text-on-surface-variant">
        出典：{conference.sourceLabel}
        {conference.sourcePageUpdatedAt && <>（公式ページの更新日：{formatJapaneseDate(conference.sourcePageUpdatedAt)}）</>}
        ／当サイトは延岡市公式サイトではありません。掲載内容は公式資料の記載をそのまま整理したもので、独自の評価や意見は加えていません。
      </p>

      {conference.sourceNotice && (
        <aside
          aria-label="題名の表記について"
          className="rounded-xl border border-outline-variant bg-surface-container-low p-3 text-sm leading-relaxed text-on-surface break-words"
        >
          <p className="font-semibold">題名の表記について</p>
          <p className="mt-1">{conference.sourceNotice}</p>
        </aside>
      )}

      <SectionCard title="発表事項">
        <ul className="space-y-3">
          {conference.announcements.map((a) => (
            <MayorPressConferenceAnnouncementCard key={a.id} announcement={a} />
          ))}
        </ul>
      </SectionCard>

      <LastUpdatedInfo verifiedAt={conference.verifiedAt} className="px-1" />

      <CorrectionRequestButton pageName={conference.title} />
    </div>
  );
}
