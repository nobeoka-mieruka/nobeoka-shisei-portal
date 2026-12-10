import { useState } from "react";
import { Link } from "react-router-dom";
import type { GeneralQuestionItem } from "../../types";
import { formatJapaneseDate } from "../../config/site";
import { GlobeIcon, PlayIcon } from "../icons";
import { councilSessionPhaseForSessionName, questionTranscriptConfirmedForSessionName } from "../../lib/generalQuestionStats";
import {
  questionDateLabelPrefix,
  type CouncilSessionScheduleInput,
} from "../../lib/councilSessionSchedule";
import { CouncilSessionStatusBadge } from "../council/CouncilSessionStatusBadge";
import { humanizeDataNote } from "../../lib/citizenTermLabels";

const linkClass =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

const questionTypeStyle: Record<GeneralQuestionItem["questionType"], string> = {
  一般質問: "bg-primary-container text-on-primary-container",
  代表質問: "bg-tertiary-container text-on-tertiary-container",
};

function videoHref(item: GeneralQuestionItem): string {
  if (!item.videoUrl) return "";
  if (item.videoStartSeconds == null) return item.videoUrl;
  const sep = item.videoUrl.includes("?") ? "&" : "?";
  return `${item.videoUrl}${sep}t=${item.videoStartSeconds}s`;
}

function videoLabel(item: GeneralQuestionItem): string {
  if (item.videoStartSeconds != null) {
    return `質問開始位置から再生（${item.videoStartLabel ?? `${item.videoStartSeconds}秒`}）`;
  }
  return "議会映像を見る";
}

export function GeneralQuestionCard({
  item,
  session,
}: {
  item: GeneralQuestionItem;
  /**
   * この質問が属する会期の日程（scheduledQuestionSessions()の1件）。ページ間で会期の状態表示が
   * 食い違わないよう、呼び出し側から会期全体の日程を渡す。渡されない場合は、この質問の
   * 予定日1日だけを日程とみなして判定する（推測で会期の日程を作らない）。
   */
  session?: CouncilSessionScheduleInput;
}) {
  const [expanded, setExpanded] = useState(false);
  // Phase203：開催済み（会議録の公開待ち）の会期と、これから開催される会期を1枚のカード上でも
  // 見分けられるようにする。データ上の状態はquestionCollectionStatus.jsonへの登録有無だけで決まる。
  // Phase221：市民向けの表示状態（開催予定／開催中／一般質問終了・結果確認中）は、
  // 閲覧日（日本標準時。ハイドレーション完了後にだけ確定）と実際の日程から導出する。
  const sessionPhase = councilSessionPhaseForSessionName(item.sessionName);
  const datePrefix = questionDateLabelPrefix(questionTranscriptConfirmedForSessionName(item.sessionName));
  const scheduleInput: CouncilSessionScheduleInput = session ?? {
    phase: sessionPhase,
    firstQuestionDate: item.questionDate,
    lastQuestionDate: item.questionDate,
  };

  return (
    <li className="cv-auto rounded-xl bg-surface-container-low p-4 shadow-e1 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs text-on-surface-variant">
          <span>
            {datePrefix}
            {formatJapaneseDate(item.questionDate)}
          </span>
          <span>{item.sessionName}</span>
          <CouncilSessionStatusBadge
            session={scheduleInput}
            className="bg-surface-container-high font-medium text-on-surface-variant"
          />
          <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${questionTypeStyle[item.questionType]}`}>
            {item.questionType}
          </span>
          {!item.transcriptUrl && (
            <span
              className="rounded-full bg-secondary-container px-2 py-0.5 text-xs font-medium text-on-secondary-container"
              title={item.newsletterConfirmed ? "会議録は未公開ですが、市議会だよりで開催・実施は確認済みです。" : "会議録・市議会だよりとも未確認です。"}
            >
              {item.newsletterConfirmed ? "市議会だよりで開催確認済み（会議録未公開）" : "質問通告書ベース（会議録未公開）"}
            </span>
          )}
        </div>
        <Link
          to={`/questions/${item.id}`}
          className={`inline-flex min-h-11 shrink-0 items-center rounded-full bg-primary-container px-3.5 py-1.5 text-xs font-medium text-on-primary-container shadow-e1 transition hover:opacity-90 ${linkClass}`}
        >
          詳細を見る
        </Link>
      </div>

      <div className="mt-2">
        <Link
          to={`/members/${item.memberId}`}
          className={`inline-flex min-h-11 items-center py-1 text-sm font-medium text-primary underline ${linkClass}`}
        >
          {item.memberName}
        </Link>
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          /* Phase197：開閉ボタンの高さが22pxでWCAG 2.2 AA（24px）に2px足りなかったため縦paddingを追加する。 */
          className={`flex min-h-11 w-full items-center py-1 text-left ${linkClass}`}
        >
          <h2 className="min-w-0 break-words text-base font-semibold leading-snug text-on-surface">{item.title}</h2>
        </button>
      </div>

      {item.topics.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {item.topics.map((topic) => (
            <span key={topic} className="rounded-full bg-surface-container-high px-2.5 py-1 text-xs text-on-surface-variant">
              {topic}
            </span>
          ))}
        </div>
      )}

      <p className="mt-2 text-sm leading-relaxed text-on-surface-variant">{humanizeDataNote(item.summary)}</p>
      <p className="mt-1 text-xs text-on-surface-variant">質問項目 {item.questionItems.length}件</p>

      {(item.noticeUrl || item.newsletterUrl || item.transcriptUrl || item.videoUrl || item.videoSourcePageUrl) && (
        <div className="mt-3 flex flex-wrap gap-2">
          {item.noticeUrl && item.noticeUrlStatus !== "removed" && (
            <a
              href={item.noticeUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`質問通告書を見る（${item.title}の質問通告書を新しいタブで開く）`}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border border-outline-variant px-3 py-2 text-xs font-medium text-on-surface transition hover:bg-surface-container-high ${linkClass}`}
            >
              <GlobeIcon className="h-3.5 w-3.5" />
              質問通告書を見る
            </a>
          )}
          {item.newsletterUrl && (
            <a
              href={item.newsletterUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`市議会だよりを見る（${item.newsletterTitle ?? "市議会だより"}を新しいタブで開く）`}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border border-outline-variant px-3 py-2 text-xs font-medium text-on-surface transition hover:bg-surface-container-high ${linkClass}`}
            >
              <GlobeIcon className="h-3.5 w-3.5" />
              市議会だよりを見る
            </a>
          )}
          {item.transcriptUrl && (
            <a
              href={item.transcriptUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`会議録を見る（${item.title}の会議録を新しいタブで開く）`}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border border-outline-variant px-3 py-2 text-xs font-medium text-on-surface transition hover:bg-surface-container-high ${linkClass}`}
            >
              <GlobeIcon className="h-3.5 w-3.5" />
              会議録を見る
            </a>
          )}
          {item.videoUrl && (
            <a
              href={videoHref(item)}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`${item.title}の議会映像を新しいタブで開く`}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border border-outline-variant px-3 py-2 text-xs font-medium text-on-surface transition hover:bg-surface-container-high ${linkClass}`}
            >
              <PlayIcon className="h-3.5 w-3.5" />
              {videoLabel(item)}
            </a>
          )}
          {!item.videoUrl && item.videoSourcePageUrl && (
            <a
              href={item.videoSourcePageUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`録画配信（公式記録ではありません）（${item.title}の録画配信（延岡市議会の配信ページ、公式記録ではありません）を新しいタブで開く）`}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border border-outline-variant px-3 py-2 text-xs font-medium text-on-surface transition hover:bg-surface-container-high ${linkClass}`}
            >
              <PlayIcon className="h-3.5 w-3.5" />
              録画配信（公式記録ではありません）
            </a>
          )}
          {item.documentUrl && (
            <a
              href={item.documentUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`質問資料を見る（${item.title}の質問資料を新しいタブで開く）`}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border border-outline-variant px-3 py-2 text-xs font-medium text-on-surface transition hover:bg-surface-container-high ${linkClass}`}
            >
              <GlobeIcon className="h-3.5 w-3.5" />
              質問資料を見る
            </a>
          )}
        </div>
      )}

      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className={`mt-3 inline-flex min-h-11 items-center text-sm font-medium text-primary underline ${linkClass}`}
      >
        {expanded ? "閉じる" : "詳しく見る"}
      </button>

      {expanded && (
        <div className="mt-3 space-y-3 border-t border-outline-variant pt-3">
          {item.questionItems.length > 0 && (
            <div>
              <p className="text-xs font-medium text-on-surface-variant">質問項目</p>
              <ol className="mt-1 list-decimal space-y-1 pl-5 text-sm text-on-surface">
                {item.questionItems.map((qi, i) => (
                  <li key={i}>{qi}</li>
                ))}
              </ol>
            </div>
          )}
          <div className="text-xs leading-relaxed text-on-surface-variant">
            {/* 市のサイトから削除された通告書（会議録公開後に掲載終了）は、切れたリンクにしない。詳細ページと同じ判定。 */}
            {item.noticeUrlStatus === "removed" && item.sourceUrl === item.noticeUrl ? (
              <span className="inline-flex items-start gap-1">
                <GlobeIcon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{item.sourceTitle}（延岡市の公式サイトでの掲載は終了しています）</span>
              </span>
            ) : (
              <a
                href={item.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`${item.sourceTitle}を新しいタブで開く`}
                className={`inline-flex min-h-11 items-center gap-1 text-primary underline ${linkClass}`}
              >
                <GlobeIcon className="h-3.5 w-3.5" />
                {item.sourceTitle}
              </a>
            )}
            <p className="mt-1">公表機関：{item.sourceOrganization}</p>
            <p className="mt-1">最終確認：{formatJapaneseDate(item.lastVerified)}</p>
            {item.notes && <p className="mt-1">{humanizeDataNote(item.notes)}</p>}
          </div>
        </div>
      )}
    </li>
  );
}
