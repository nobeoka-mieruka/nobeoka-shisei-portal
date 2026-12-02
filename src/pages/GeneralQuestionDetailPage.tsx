import { Link, useLocation, useParams } from "react-router-dom";
import generalQuestionsData from "../data/generalQuestions.json";
import membersData from "../data/members.json";
import billVotesData from "../data/billVotes.json";
import mayorPromisesData from "../data/mayorPromises.json";
import type { BillVoteItem, CouncilMember, GeneralQuestionItem, MayorPromisesData } from "../types";
import { BackLink } from "../components/BackLink";
import { Breadcrumbs } from "../components/Breadcrumbs";
import { JsonLd } from "../components/JsonLd";
import { SectionCard } from "../components/SectionCard";
import { FactionChip } from "../components/FactionChip";
import { CorrectionRequestButton } from "../components/CorrectionRequestButton";
import { LastUpdated } from "../components/LastUpdated";
import { GlobeIcon, PlayIcon } from "../components/icons";
import { getFaction } from "../lib/factions";
import { usePageTitle } from "../hooks/usePageTitle";
import { formatJapaneseDate } from "../config/site";
import { getSeoForPath } from "../lib/seoDetail";
import { publicBills } from "../lib/billVotes";
import { fiscalYearOfIsoDate } from "../lib/archiveTimeline";
import {
  councilSessionPhaseForSessionName,
  questionTranscriptConfirmedForSessionName,
  scheduledQuestionSessions,
} from "../lib/generalQuestionStats";
import { questionDateLabelPrefix } from "../lib/councilSessionSchedule";
import { CouncilSessionStatusBadge } from "../components/council/CouncilSessionStatusBadge";
import { humanizeDataNote } from "../lib/citizenTermLabels";
import { RelatedRecords } from "../components/RelatedRecords";
import { relatedLinksForQuestion } from "../lib/relatedRecords";

const questions = generalQuestionsData as GeneralQuestionItem[];
const members = membersData as CouncilMember[];
const billVotes = publicBills(billVotesData as BillVoteItem[]);
const promisesData = mayorPromisesData as MayorPromisesData;
// Phase221：会期の状態は、質問1件の予定日ではなく会期全体の日程（質問通告書の実データ）から
// 判定する。一覧ページ・議員詳細ページと同じ集計関数を使い、ページ間で表示が食い違わないようにする。
const scheduledSessionByName = new Map(scheduledQuestionSessions(questions).map((s) => [s.sessionName, s]));

const linkClass =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

const RECORDING_PAGE_LABEL = "録画配信（延岡市議会の配信ページ）";

/**
 * 録画は市議会が「公式記録ではない」としているため、質問・答弁の内容確認には使わないことを示す。
 * 会議録が公開されるまでは、録画があっても質問内容は通告時点の予定のまま扱う。
 */
function RecordingNotice({ item }: { item: GeneralQuestionItem }) {
  return (
    <div className="mt-3 rounded-lg bg-surface-container-low px-3 py-2 text-xs leading-relaxed text-on-surface-variant">
      {item.videoTitle && (
        <p className="text-on-surface">
          録画：{item.videoTitle}
          {item.videoChannelName && `（${item.videoChannelName}）`}
          {item.videoPublishedDate && `／公開日：${formatJapaneseDate(item.videoPublishedDate)}`}
        </p>
      )}
      <p className={item.videoTitle ? "mt-1" : undefined}>
        録画は延岡市議会の公式記録ではありません（市議会の配信ページに明記されています）。答弁を確かめる参考にはなりますが、このページの質問・答弁の内容は会議録で確認します。
        {!item.transcriptUrl && "会議録はまだ公開されていないため、質問内容は質問通告書に基づく予定のままです。"}
      </p>
      {item.videoLastVerified && <p className="mt-1">当サイト確認日：{formatJapaneseDate(item.videoLastVerified)}</p>}
    </div>
  );
}

function videoHref(item: GeneralQuestionItem): string {
  if (!item.videoUrl) return "";
  if (item.videoStartSeconds == null) return item.videoUrl;
  const sep = item.videoUrl.includes("?") ? "&" : "?";
  return `${item.videoUrl}${sep}t=${item.videoStartSeconds}s`;
}

export function GeneralQuestionDetailPage() {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const item = questions.find((q) => q.id === id);
  const seo = getSeoForPath(location.pathname);
  // Phase221：日本標準時の「今日」はハイドレーション完了後にだけ確定する（プリレンダリング済み
  // HTMLへビルド日時の状態を焼き付けないため）。フックの呼び出し順を固定するため早期returnより前に置く。

  usePageTitle(seo);

  if (!item) {
    return (
      <div className="px-4 py-6 sm:px-6">
        <BackLink to="/questions" label="一般質問データベースに戻る" />
        <div className="mt-4 space-y-4 rounded-xl bg-surface-container-low p-8 text-center">
          <p className="text-sm text-on-surface-variant">該当する一般質問が見つかりません</p>
          <Link
            to="/questions"
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-full bg-primary-container px-4 py-2.5 text-sm font-medium text-on-primary-container shadow-e1 transition hover:opacity-90 ${linkClass}`}
          >
            一般質問データベースへ戻る
          </Link>
        </div>
      </div>
    );
  }

  const member = members.find((m) => m.id === item.memberId);
  const faction = member ? getFaction(member.factionId) : undefined;

  const relatedBills = (item.relatedBillVoteIds ?? [])
    .map((billId) => billVotes.find((b) => b.id === billId))
    .filter((b): b is BillVoteItem => !!b);
  const relatedPromises = (item.relatedMayorPromiseIds ?? [])
    .map((promiseId) => promisesData.promises.find((p) => p.id === promiseId))
    .filter((p): p is (typeof promisesData.promises)[number] => !!p);

  // 質問通告書そのものが出典になっている質問では、通告書の掲載が終了すると
  // 出典リンクも開けなくなる。開けないリンクは出さず、資料名と経緯を文字で示す。
  const sourceRemoved = item.noticeUrlStatus === "removed" && item.sourceUrl === item.noticeUrl;

  const sourceLinks = [
    // 延岡市の公式サイトで掲載が終了した資料は、開けないリンクを出さない。
    // どこにあった資料かは notes に残している。
    item.noticeUrl && item.noticeUrlStatus !== "removed" && { label: "質問通告書", url: item.noticeUrl },
    item.newsletterUrl && { label: item.newsletterTitle ?? "市議会だより", url: item.newsletterUrl },
    item.transcriptPdfUrl && { label: "会議録PDF", url: item.transcriptPdfUrl },
    item.transcriptUrl && { label: "会議録ページ", url: item.transcriptUrl },
    item.videoUrl && { label: "議会中継・録画", url: videoHref(item) },
    // 録画のアドレスの無断転載が禁止されている会期は、市議会の配信ページへ案内する。
    !item.videoUrl && item.videoSourcePageUrl && { label: RECORDING_PAGE_LABEL, url: item.videoSourcePageUrl },
    item.documentUrl && { label: "質問資料", url: item.documentUrl },
  ].filter((l): l is { label: string; url: string } => !!l);

  // Phase203／Phase221：データ上の状態（収録対象として登録済みか）はquestionCollectionStatus.jsonの
  // 登録有無だけで決まる。市民向けの表示状態（開催予定／開催中／一般質問終了・結果確認中）は、
  // 会期の日程と閲覧日（日本標準時）から導出する。
  const sessionPhase = councilSessionPhaseForSessionName(item.sessionName);
  const scheduleInput = scheduledSessionByName.get(item.sessionName) ?? {
    phase: sessionPhase,
    firstQuestionDate: item.questionDate,
    lastQuestionDate: item.questionDate,
  };

  const sameSessionQuestions = questions
    .filter((q) => q.sessionName === item.sessionName)
    .sort((a, b) => (a.questionOrder ?? 0) - (b.questionOrder ?? 0));
  const idx = sameSessionQuestions.findIndex((q) => q.id === item.id);
  const prevQuestion = idx > 0 ? sameSessionQuestions[idx - 1] : undefined;
  const nextQuestion = idx >= 0 && idx < sameSessionQuestions.length - 1 ? sameSessionQuestions[idx + 1] : undefined;

  return (
    <div className="mx-auto max-w-3xl space-y-4 px-4 py-4 sm:px-6">
      {seo.jsonLd.map((entry) => (
        <JsonLd key={entry.id} id={entry.id} data={entry.data} />
      ))}
      <Breadcrumbs items={seo.breadcrumbs} />
      <BackLink to="/questions" label="一般質問データベースに戻る" />

      <div className="rounded-2xl bg-gradient-to-br from-primary-container to-surface-container-low p-5 shadow-e1 sm:p-6">
        <div className="flex flex-wrap items-center gap-2 text-xs text-on-primary-container/80">
          <span>
            {questionDateLabelPrefix(questionTranscriptConfirmedForSessionName(item.sessionName))}
            {formatJapaneseDate(item.questionDate)}
          </span>
          <span>{item.sessionName}</span>
          <span className="rounded-full bg-surface-container-low px-2 py-0.5 text-on-surface">{item.questionType}</span>
          {/* Phase221：会期がこれからなのか、開催中なのか、結果待ちなのかを日付の隣で明示する。 */}
          <CouncilSessionStatusBadge
            session={scheduleInput}
            className="bg-surface-container-low font-normal text-on-surface"
          />
        </div>
        <h1 className="mt-2 text-lg font-semibold leading-snug text-on-primary-container sm:text-xl">{item.title}</h1>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Link to={`/members/${item.memberId}`} className={`inline-flex min-h-11 items-center text-sm font-medium text-on-primary-container underline ${linkClass}`}>
            {item.memberName}議員
          </Link>
          {faction && <FactionChip faction={faction} />}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Link
            to={`/timeline/${fiscalYearOfIsoDate(item.questionDate)}`}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-full bg-surface-container-high px-3 py-1.5 text-xs font-medium text-on-surface transition hover:bg-surface-container-highest ${linkClass}`}
          >
            年表で見る
          </Link>
          <Link
            to="/compare"
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-full bg-surface-container-high px-3 py-1.5 text-xs font-medium text-on-surface transition hover:bg-surface-container-highest ${linkClass}`}
          >
            比較ページを見る
          </Link>
        </div>
      </div>

      <SectionCard title="質問内容（要約）">
        <p className="text-sm leading-relaxed text-on-surface">{humanizeDataNote(item.summary)}</p>
      </SectionCard>

      <SectionCard title="質問項目">
        {item.questionItems.length > 0 ? (
          <ol className="list-decimal space-y-1.5 pl-5 text-sm text-on-surface">
            {item.questionItems.map((qi, i) => (
              <li key={i}>{qi}</li>
            ))}
          </ol>
        ) : (
          <p className="text-sm text-on-surface-variant">情報未登録</p>
        )}
      </SectionCard>

      <SectionCard title="市の答弁（要約）">
        {item.answerSummary ? (
          <div className="space-y-1.5">
            <p className="text-sm leading-relaxed text-on-surface">{item.answerSummary}</p>
            {(item.answerSpeaker || item.answerDepartment) && (
              <p className="text-xs text-on-surface-variant">
                {item.answerSpeaker && `答弁者：${item.answerSpeaker}`}
                {item.answerSpeaker && item.answerDepartment && "／"}
                {item.answerDepartment && `担当部署：${item.answerDepartment}`}
              </p>
            )}
          </div>
        ) : item.transcriptUrl ? (
          // 会議録本文と照合済みの質問は、質問項目ごとの答弁の要約を議員ページの発言記録に
          // 収録している（このページで同じ内容を二重に持たない）。
          <p className="text-sm leading-relaxed text-on-surface-variant">
            答弁の内容は公式会議録で確認済みです。質問項目ごとの答弁の要約は
            {member ? (
              <Link to={`/members/${member.id}`} className={`text-primary underline ${linkClass}`}>
                {member.name}議員のページ
              </Link>
            ) : (
              "議員のページ"
            )}
            に掲載しています。原文は下の出典欄の会議録ページからご覧いただけます。
          </p>
        ) : (
          <p className="text-sm text-on-surface-variant">
            会議録で答弁内容を確認できていないため、現時点では掲載していません。
          </p>
        )}
      </SectionCard>

      <SectionCard title="基本情報">
        <dl className="grid grid-cols-1 gap-x-4 gap-y-2 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs text-on-surface-variant">年度</dt>
            <dd className="text-on-surface">{item.fiscalYear}</dd>
          </div>
          <div>
            <dt className="text-xs text-on-surface-variant">定例会・臨時会</dt>
            <dd className="text-on-surface">{item.sessionName}</dd>
          </div>
          {item.durationMinutes !== undefined && (
            <div>
              <dt className="text-xs text-on-surface-variant">質問時間</dt>
              <dd className="text-on-surface">約{item.durationMinutes}分</dd>
            </div>
          )}
          <div>
            <dt className="text-xs text-on-surface-variant">最終確認日</dt>
            <dd className="text-on-surface">{formatJapaneseDate(item.lastVerified)}</dd>
          </div>
        </dl>
      </SectionCard>

      <RelatedRecords links={relatedLinksForQuestion(item.id)} />

      <SectionCard title="関連情報">
        {relatedBills.length > 0 || relatedPromises.length > 0 || (item.relatedFinanceItems?.length ?? 0) > 0 ? (
          <ul className="space-y-2 text-sm">
            {relatedBills.map((bill) => (
              <li key={bill.id}>
                <Link to={`/bills/votes/${bill.id}`} className={`text-primary underline ${linkClass}`}>
                  関連議案：{bill.billTitle}
                </Link>
              </li>
            ))}
            {relatedPromises.map((promise) => (
              <li key={promise.id}>
                <Link to={`/mayor/policy-progress/${promise.id}`} className={`text-primary underline ${linkClass}`}>
                  関連する市長公約：{promise.promiseText}
                </Link>
              </li>
            ))}
            {item.relatedFinanceItems && item.relatedFinanceItems.length > 0 && (
              <li>
                <Link to="/finance" className={`text-primary underline ${linkClass}`}>
                  関連する予算・財政情報：{item.relatedFinanceItems.join("、")}
                </Link>
              </li>
            )}
          </ul>
        ) : (
          <p className="text-sm text-on-surface-variant">関連情報は登録されていません</p>
        )}
      </SectionCard>

      <SectionCard title="出典">
        {sourceLinks.length > 0 ? (
          <ul className="space-y-2">
            {sourceLinks.map((l) => (
              <li key={l.url}>
                <a
                  href={l.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`${l.label}を新しいタブで開く`}
                  className={`inline-flex min-h-11 items-center gap-1.5 text-sm text-primary underline ${linkClass}`}
                >
                  {l.label === "議会中継・録画" || l.label === RECORDING_PAGE_LABEL ? <PlayIcon className="h-3.5 w-3.5" /> : <GlobeIcon className="h-3.5 w-3.5" />}
                  {l.label}
                </a>
              </li>
            ))}
            <li>
              {sourceRemoved ? (
                <span className="inline-flex items-start gap-1.5 text-sm text-on-surface-variant">
                  <GlobeIcon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>
                    {item.sourceTitle}（延岡市の公式サイトでの掲載は終了しています）
                  </span>
                </span>
              ) : (
                <a
                  href={item.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`${item.sourceTitle}を新しいタブで開く`}
                  className={`inline-flex min-h-11 items-center gap-1.5 text-sm text-primary underline ${linkClass}`}
                >
                  <GlobeIcon className="h-3.5 w-3.5" />
                  {item.sourceTitle}
                </a>
              )}
            </li>
          </ul>
        ) : (
          sourceRemoved ? (
            <span className="inline-flex items-start gap-1.5 text-sm text-on-surface-variant">
              <GlobeIcon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{item.sourceTitle}（延岡市の公式サイトでの掲載は終了しています）</span>
            </span>
          ) : (
            <a
              href={item.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`${item.sourceTitle}を新しいタブで開く`}
              className={`inline-flex min-h-11 items-center gap-1.5 text-sm text-primary underline ${linkClass}`}
            >
              <GlobeIcon className="h-3.5 w-3.5" />
              {item.sourceTitle}
            </a>
          )
        )}
        {(item.videoUrl || item.videoSourcePageUrl) && <RecordingNotice item={item} />}
        <p className="mt-2 text-xs text-on-surface-variant">公表機関：{item.sourceOrganization}</p>
        {item.notes && <p className="mt-1 text-xs leading-relaxed text-on-surface-variant">{humanizeDataNote(item.notes)}</p>}
      </SectionCard>

      {(prevQuestion || nextQuestion) && (
        <div className="flex flex-wrap items-stretch justify-between gap-2">
          {prevQuestion ? (
            <Link
              to={`/questions/${prevQuestion.id}`}
              className={`min-w-0 flex-1 rounded-xl bg-surface-container-low p-3 text-sm shadow-e1 transition hover:bg-surface-container-high ${linkClass}`}
            >
              <span className="block text-xs text-on-surface-variant">同じ定例会の前の質問</span>
              <span className="block truncate font-medium text-on-surface">{prevQuestion.title}</span>
            </Link>
          ) : (
            <span className="flex-1" />
          )}
          {nextQuestion ? (
            <Link
              to={`/questions/${nextQuestion.id}`}
              className={`min-w-0 flex-1 rounded-xl bg-surface-container-low p-3 text-right text-sm shadow-e1 transition hover:bg-surface-container-high ${linkClass}`}
            >
              <span className="block text-xs text-on-surface-variant">同じ定例会の次の質問</span>
              <span className="block truncate font-medium text-on-surface">{nextQuestion.title}</span>
            </Link>
          ) : (
            <span className="flex-1" />
          )}
        </div>
      )}

      {item.lastVerified && (
        <LastUpdated
          // 会議録本文と照合済みの質問は「予定」ではなくなるため、確認日のラベルも切り替える。
          dataAsOfLabel={item.transcriptUrl ? "この質問データの最終確認日" : "この予定質問データの最終確認日"}
          dataAsOf={formatJapaneseDate(item.lastVerified)}
        />
      )}

      <CorrectionRequestButton pageName={`${item.memberName}議員の一般質問「${item.title}」`} />
    </div>
  );
}
