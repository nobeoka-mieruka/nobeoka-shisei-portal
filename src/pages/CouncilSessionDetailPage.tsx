import { Link, useLocation, useParams } from "react-router-dom";
import councilSessionsData from "../data/councilSessions.json";
import billVotesData from "../data/billVotes.json";
import councilReportsData from "../data/councilReports.json";
import type { BillVoteItem, CouncilReportItem, CouncilSession, GeneralQuestionItem } from "../types";
import { Breadcrumbs } from "../components/Breadcrumbs";
import { BackLink } from "../components/BackLink";
import { JsonLd } from "../components/JsonLd";
import { SectionCard } from "../components/SectionCard";
import { CorrectionRequestButton } from "../components/CorrectionRequestButton";
import { CouncilDocumentCard } from "../components/council/CouncilDocumentCard";
import { SessionSummaryStatusBadge } from "../components/council/SessionSummaryStatusBadge";
import { SessionRecordedVideoCard } from "../components/council/SessionRecordedVideoCard";
import { councilDocumentCategoryLabels, councilDocumentCategoryOrder, publicDocuments } from "../lib/councilDocuments";
import {
  billsForSession,
  latestConfirmedCouncilSession,
  sessionBillStats,
  sessionSummaryStatusLabels,
} from "../lib/councilSessions";
import { scheduledQuestionSessions } from "../lib/generalQuestionStats";
import { UpcomingSessionsNotice } from "../components/council/UpcomingSessionsNotice";
import generalQuestionsData from "../data/generalQuestions.json";
import { usePageTitle } from "../hooks/usePageTitle";
import { formatJapaneseDate } from "../config/site";
import { getSeoForPath } from "../lib/seoDetail";
import { GlobeIcon } from "../components/icons";
import { humanizeDataNote } from "../lib/citizenTermLabels";
import { questionsForSession } from "../lib/relatedRecords";

const councilSessions = councilSessionsData as CouncilSession[];
const billVotes = billVotesData as BillVoteItem[];
const councilReports = (councilReportsData as { reports: CouncilReportItem[] }).reports;
// Phase203：公式資料を確認できている直近の会期と、質問通告書だけが公開されている開催予定の会期。
const latestConfirmedSessionId = latestConfirmedCouncilSession(councilSessions)?.id;
const upcomingScheduledSessions = scheduledQuestionSessions(generalQuestionsData as GeneralQuestionItem[]).filter(
  (s) => s.phase === "upcoming",
);

const linkClass =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

function formatSessionPeriod(session: CouncilSession): string {
  if (session.startDate && session.endDate) {
    return `${formatJapaneseDate(session.startDate)}～${formatJapaneseDate(session.endDate)}`;
  }
  if (session.startDate) return `${formatJapaneseDate(session.startDate)}～（会期終了日は確認中）`;
  return "確認中";
}

export function CouncilSessionDetailPage() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const location = useLocation();
  const session = councilSessions.find((s) => s.id === sessionId);
  const seo = getSeoForPath(location.pathname);

  usePageTitle(seo);

  if (!session) {
    return (
      <div className="space-y-4 px-4 py-4 sm:px-6">
        <BackLink to="/council-documents" label="定例会・議会資料一覧に戻る" />
        <p className="mt-4 rounded-xl bg-surface-container-low p-8 text-center text-sm text-on-surface-variant">
          指定された定例会の情報は見つかりませんでした。
        </p>
      </div>
    );
  }

  const visibleDocuments = publicDocuments(session.documents);
  const documentsByCategory = councilDocumentCategoryOrder
    .map((category) => ({ category, documents: visibleDocuments.filter((d) => d.category === category) }))
    .filter((group) => group.documents.length > 0);

  const isLatestConfirmedSession = session.id === latestConfirmedSessionId;
  const sessionBills = billsForSession(billVotes, session);
  // 市長報告は議決・採決を要しない案件。議案と同じ一覧に混ぜず、別の節として見せる。
  const sessionReports = councilReports.filter((r) => r.sessionId === session.id);
  // 出典資料ごとの代表（同じsourceUrlの報告は公開日・注記が同じであることをvalidate-dataで検査している）。
  // 確認日は、その資料を出典とする報告のうち最も新しい日を示す。
  const reportSources = [...new Map(sessionReports.map((r) => [r.sourceUrl, r])).values()].map((r) => ({
    ...r,
    lastVerified: sessionReports
      .filter((x) => x.sourceUrl === r.sourceUrl)
      .reduce((latest, x) => (x.lastVerified > latest ? x.lastVerified : latest), r.lastVerified),
  }));
  const stats = sessionBillStats(sessionBills);
  const summaryStatus = session.summaryStatus;

  return (
    <div className="space-y-4 px-4 py-4 sm:px-6">
      {seo.jsonLd.map((entry) => (
        <JsonLd key={entry.id} id={entry.id} data={entry.data} />
      ))}
      <Breadcrumbs items={seo.breadcrumbs} />
      <BackLink to="/council-documents" label="定例会・議会資料一覧に戻る" />

      <div className="rounded-2xl bg-gradient-to-br from-primary-container to-surface-container-low p-5 shadow-e1 sm:p-6">
        <span
          className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
            session.sessionType === "定例会"
              ? "bg-surface-container-lowest text-on-surface"
              : "bg-tertiary-container text-on-tertiary-container"
          }`}
        >
          {session.sessionType}
        </span>
        <h1 className="mt-2 text-xl font-semibold leading-snug text-on-primary-container sm:text-2xl">
          {session.title}
        </h1>
        <dl className="mt-3 grid grid-cols-1 gap-x-4 gap-y-1.5 text-sm text-on-primary-container/80 sm:grid-cols-2">
          <div>
            <dt className="inline text-xs">会期：</dt>
            <dd className="inline">{formatSessionPeriod(session)}</dd>
          </div>
          <div>
            <dt className="inline text-xs">登録資料数：</dt>
            <dd className="inline">{visibleDocuments.length}件</dd>
          </div>
          <div>
            <dt className="inline text-xs">最終更新日：</dt>
            <dd className="inline">{session.lastVerified ? formatJapaneseDate(session.lastVerified) : "確認中"}</dd>
          </div>
        </dl>
        {session.officialSessionUrl && (
          <a
            href={session.officialSessionUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="延岡市議会公式サイトで確認する（延岡市議会公式サイトの定例会関連ページを新しいタブで開く）"
            className={`mt-4 inline-flex min-h-11 items-center gap-1.5 rounded-full bg-primary px-4 py-2.5 text-sm font-medium text-on-primary transition hover:opacity-90 ${linkClass}`}
          >
            <GlobeIcon className="h-4 w-4" aria-hidden="true" />
            延岡市議会公式サイトで確認する
          </a>
        )}
      </div>

      <p className="rounded-xl bg-surface-container-low p-3 text-xs leading-relaxed text-on-surface-variant">
        掲載しているPDFは、延岡市議会および延岡市が公開している公式資料を、市民が確認しやすいよう定例会ごとに整理したものです。資料の内容は変更せず掲載しています。最新情報および正式な内容については、延岡市議会公式サイトもあわせてご確認ください。当サイトは、特定の議員、会派、政党、議案への支持・反対を目的とするものではありません。
      </p>

      {/* Phase203：直近の確認済み会期の詳細ページで、「この会期が最新」と「これから開催される
          会期がある」を取り違えないよう、開催予定の会期を別枠で案内する。 */}
      {isLatestConfirmedSession && <UpcomingSessionsNotice sessions={upcomingScheduledSessions} />}

      <SectionCard title="この会期の概要">
        {summaryStatus && summaryStatus !== "unavailable" ? (
          <div className="space-y-3">
            {summaryStatus !== "verified" && <SessionSummaryStatusBadge status={summaryStatus} />}
            <p className="whitespace-pre-line text-sm leading-relaxed text-on-surface">{humanizeDataNote(session.summary)}</p>
            {summaryStatus !== "verified" && (
              <p className="rounded-lg bg-surface-container-high p-3 text-xs leading-relaxed text-on-surface-variant">
                この要約は公式資料を基に作成していますが、一部の内容（{sessionSummaryStatusLabels[summaryStatus]}）を確認中です。正式な内容は出典資料をご確認ください。
              </p>
            )}

            {stats && (
              <div className="rounded-lg bg-surface-container-high p-3 text-sm text-on-surface">
                <p className="font-medium">主な件数</p>
                <ul className="mt-1 space-y-0.5 text-xs text-on-surface-variant">
                  <li>登録議案：{stats.registered}件</li>
                  {stats.byResult.map(({ result, count }) => (
                    <li key={result}>
                      {result}：{count}件
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="border-t border-outline-variant pt-3">
              <p className="text-xs leading-relaxed text-on-surface-variant">
                この要約は延岡市議会が公開している会議録、議案書、審議結果等を基に作成しています。
              </p>
              {session.summarySources && session.summarySources.length > 0 && (
                <ul className="mt-2 space-y-1.5">
                  {session.summarySources.map((src, i) => {
                    const href = src.filePath ?? src.sourceUrl;
                    return (
                      <li key={`${src.documentId ?? src.title}-${i}`} className="text-xs text-on-surface-variant">
                        {href ? (
                          <a
                            href={href}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`${src.title}を新しいタブで開く`}
                            className={`inline-flex min-h-11 items-center gap-1 text-primary underline ${linkClass}`}
                          >
                            {src.title}
                            {src.page && `（${src.page}ページ）`}
                          </a>
                        ) : (
                          <span>
                            {src.title}
                            {src.page && `（${src.page}ページ）`}
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
              {/* summaryGeneratedAt＝自動作成日、summaryVerifiedAt＝人が内容を確認した日（2026-12-08 から分離）。
                  確認日が作成日より前なら、現在の要約はまだ確認されていない。 */}
              {session.summaryGeneratedAt && (
                <p className="mt-1.5 text-xs text-on-surface-variant">
                  要約の作成日（登録データからの自動作成）：{formatJapaneseDate(session.summaryGeneratedAt)}
                </p>
              )}
              {session.summaryVerifiedAt &&
                (!session.summaryGeneratedAt || session.summaryVerifiedAt >= session.summaryGeneratedAt ? (
                  <p className="mt-0.5 text-xs text-on-surface-variant">確認日：{formatJapaneseDate(session.summaryVerifiedAt)}</p>
                ) : (
                  <p className="mt-0.5 text-xs text-on-surface-variant">
                    前回の確認日：{formatJapaneseDate(session.summaryVerifiedAt)}（現在の要約は、その後の登録データの更新に合わせて自動で作り直したもので、確認前です）
                  </p>
                ))}
            </div>

            <CorrectionRequestButton
              pageName={`${session.title}の要約`}
              buttonLabel="要約内容の訂正・情報提供"
            />
          </div>
        ) : (
          <p className="text-sm leading-relaxed text-on-surface-variant">
            要約作成に必要な公式資料が不足しています。資料を確認でき次第、掲載します。
          </p>
        )}
      </SectionCard>

      {/* 開催日が未登録の会期は、その理由（会議録の公開待ち等）を示す。未登録を「開催なし」と読ませない。 */}
      {session.meetingDaysStatus === "minutesNotYetPublished" && !(session.meetingDays ?? []).length && (
        <SectionCard title="本会議の開催日と会議録（会議録の公開待ち）">
          <p className="text-sm leading-relaxed text-on-surface">
            {session.meetingDaysStatusNote}
            {session.meetingDaysScheduleSourceUrl && (
              <>
                {" "}
                <a
                  href={session.meetingDaysScheduleSourceUrl}
                  target="_blank"
                  rel="noreferrer"
                  className={`text-primary underline ${linkClass}`}
                >
                  議会が公表した会議日程（案）
                  {session.meetingDaysScheduleAsOf && `（${formatJapaneseDate(session.meetingDaysScheduleAsOf)}現在）`}
                  （PDF）
                </a>
              </>
            )}
          </p>
        </SectionCard>
      )}

      {/* 本会議の開催日と、日ごとの会議録。会議録検索システムには会期単位の固定URLが無いため、日単位で示す。 */}
      {(session.meetingDays ?? []).some((d) => d.minutesUrl) && (
        <SectionCard title={`本会議の開催日と会議録（${session.meetingDays!.length}日）`}>
          {session.periodSourceRef && (
            <p className="mb-2 text-xs leading-relaxed text-on-surface-variant">
              会期：{formatSessionPeriod(session)}（第1号で議長が「{session.periodSourceRef.quote}」と宣告
              <a
                href={session.periodSourceRef.url}
                target="_blank"
                rel="noopener noreferrer"
                className={`ml-1 text-primary underline ${linkClass}`}
              >
                会議録
              </a>
              ）
            </p>
          )}
          <ul className="grid grid-cols-1 gap-1 text-sm sm:grid-cols-2">
            {session.meetingDays!.map((d) => (
              <li key={d.id}>
                {d.minutesUrl ? (
                  <a
                    href={d.minutesUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`${formatJapaneseDate(d.date)}（${d.meetingNumber ?? "本会議"}）の会議録を新しいタブで開く`}
                    className={`inline-flex min-h-11 items-center text-primary underline ${linkClass}`}
                  >
                    {formatJapaneseDate(d.date)}（{d.meetingNumber ?? "本会議"}）の会議録
                  </a>
                ) : (
                  <span className="text-on-surface-variant">
                    {formatJapaneseDate(d.date)}（{d.meetingNumber ?? "本会議"}）
                  </span>
                )}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs leading-relaxed text-on-surface-variant">
            延岡市議会 会議録検索システムの日ごとの会議録です。委員会の会議録は公開されていないため、ここには含まれません。
          </p>
        </SectionCard>
      )}

      {documentsByCategory.length === 0 ? (
        <SectionCard title="議会資料">
          <p className="text-sm leading-relaxed text-on-surface-variant">
            この定例会の資料は現在整理中です。公式資料を確認後、順次掲載します。
          </p>
        </SectionCard>
      ) : (
        documentsByCategory.map((group) => (
          <SectionCard key={group.category} title={councilDocumentCategoryLabels[group.category]}>
            <ul className="space-y-3">
              {group.documents.map((doc) => (
                <CouncilDocumentCard key={doc.id} document={doc} />
              ))}
            </ul>
          </SectionCard>
        ))
      )}

      {/* 録画配信は公式記録ではないため、会議録・議会資料とは別の枠で示す。 */}
      {session.recordedVideo && <SessionRecordedVideoCard session={session} video={session.recordedVideo} />}

      {questionsForSession(session.id).length > 0 && (
        <SectionCard title={`この会期の一般質問（${questionsForSession(session.id).length}件）`}>
          <p className="mb-2 text-xs leading-relaxed text-on-surface-variant">
            一般質問データベースに登録済みの、この会期の一般質問です（会期名で対応づけています）。
          </p>
          <ul className="space-y-1.5">
            {questionsForSession(session.id).map((q) => (
              <li key={q.id} className="rounded-lg border border-outline-variant px-3 py-1.5 text-sm">
                <Link
                  to={`/questions/${q.id}`}
                  className="inline-flex min-h-11 items-center break-words text-primary underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                >
                  {q.memberName}議員：{q.title}
                </Link>
                {q.date && <p className="text-xs text-on-surface-variant">質問日：{formatJapaneseDate(q.date)}</p>}
              </li>
            ))}
          </ul>
        </SectionCard>
      )}

      <SectionCard title="この定例会の議案">
        <p className="text-sm leading-relaxed text-on-surface-variant">
          この定例会で審議された個別の議案・採決結果は「議案ごとの賛否」ページで確認できます。
        </p>
        {sessionBills.length > 0 && (
          <ul className="mt-3 space-y-1.5">
            {sessionBills.map((bill) => (
              <li key={bill.id}>
                <Link
                  to={`/bills/votes/${bill.id}`}
                  className={`block rounded-lg bg-surface-container-low px-3 py-2 text-sm text-on-surface transition hover:bg-surface-container ${linkClass}`}
                >
                  <span className="font-medium">{bill.billNumber}</span>
                  <span className="ml-1.5">{bill.billTitle}</span>
                  {bill.result && bill.result !== "確認中" && (
                    <span className="ml-2 text-xs text-on-surface-variant">（{bill.result}）</span>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        )}
        <Link
          to={`/bills/votes?session=${encodeURIComponent(session.title)}`}
          className={`mt-3 inline-flex min-h-11 items-center gap-1.5 rounded-full bg-primary-container px-4 py-2.5 text-sm font-medium text-on-primary-container transition hover:opacity-90 ${linkClass}`}
        >
          この定例会の議案一覧を見る
        </Link>
      </SectionCard>

      {sessionReports.length > 0 && (
        <SectionCard title={`この定例会の市長報告（${sessionReports.length}件）`}>
          <p className="text-sm leading-relaxed text-on-surface-variant">
            市長から議会へ提出された報告です。<strong className="font-semibold text-on-surface">議決・採決を行わない案件</strong>のため、
            賛成・反対といった議決結果はありません。議員ごとの賛否もなく、議員の賛否の集計にも含めていません。
          </p>
          <ul className="mt-3 space-y-1.5">
            {sessionReports.map((report) => (
              <li key={report.id} className="rounded-lg bg-surface-container-low px-3 py-2">
                <p className="text-sm text-on-surface">
                  <span className="font-medium">{report.reportNumber}</span>
                  <span className="ml-1.5">{report.title}</span>
                </p>
                <p className="mt-0.5 text-xs text-on-surface-variant">
                  {report.category}／報告日：{formatJapaneseDate(report.reportedDate)}（議決日ではありません）
                </p>
                {report.notes && <p className="mt-1 text-xs leading-relaxed text-on-surface-variant">{report.notes}</p>}
              </li>
            ))}
          </ul>
          {/* 出典は資料（sourceUrl）ごとに1行ずつ出す。先頭の報告の日付を全体の代表にすると、
              出典の版が混在したときに別の版の公開日を表示してしまうため。 */}
          {reportSources.map((source) => (
            <div key={source.sourceUrl} className="mt-3 text-xs leading-relaxed text-on-surface-variant">
              <p>
                出典：
                <a href={source.sourceUrl} target="_blank" rel="noopener noreferrer" className={`text-primary underline ${linkClass}`}>
                  {source.sourceTitle}
                </a>
                （延岡市議会、この版の公開日：{formatJapaneseDate(source.publishedDate)}／当サイト確認日：
                {formatJapaneseDate(source.lastVerified)}／延岡市公式の一次資料）
              </p>
              {source.publishedDateNote && <p className="mt-1">{source.publishedDateNote}</p>}
            </div>
          ))}
        </SectionCard>
      )}

      <div>
        <CorrectionRequestButton pageName={session.title} />
      </div>
    </div>
  );
}
