import { Link } from "react-router-dom";
import { SectionCard } from "../SectionCard";
import { BillVoteBadge } from "./BillVoteBadge";
import { formatJapaneseDate } from "../../config/site";
import {
  BILL_VOTE_EVENT_KIND_LABEL,
  BILL_VOTE_EVENT_STAGE_NOTE,
  voteEventsForBill,
  voteOutcomeForBill,
} from "../../lib/billVoteEvents";

const linkClass =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

/**
 * 議案詳細の「採決の経過」。当初の議決・再議・原案の採決を、採決ごとに分けて表示する。
 * 記名投票の議員別の賛否は、その採決の記録としてだけ表示する（議案全体の賛否として扱わない）。
 */
export function BillVoteEventsSection({ billId }: { billId: string }) {
  const events = voteEventsForBill(billId);
  if (events.length === 0) return null;
  const outcome = voteOutcomeForBill(billId);
  return (
    <SectionCard title="採決の経過（再議を含む）" id="vote-events">
      {outcome && (
        <div className="mb-3 rounded-lg border border-outline-variant p-3">
          <p className="text-xs text-on-surface-variant">会議録で確認できる最終的な結果（{formatJapaneseDate(outcome.finalDate)}）</p>
          <p className="mt-0.5 text-lg font-bold text-on-surface">{outcome.finalResult}</p>
          <p className="mt-1 text-xs leading-relaxed text-on-surface-variant">{outcome.note}</p>
        </div>
      )}
      <ol className="space-y-3">
        {events.map((e) => (
          <li key={e.id} className="rounded-lg border border-outline-variant p-3">
            <p className="text-xs text-on-surface-variant">
              {formatJapaneseDate(e.date)}・{e.meetingLabel}・{BILL_VOTE_EVENT_KIND_LABEL[e.kind]}
            </p>
            <p className="mt-1 text-sm font-medium text-on-surface">{e.subject}</p>
            <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs text-on-surface-variant">
              <dt>採決方法</dt>
              <dd className="text-on-surface">{e.method}</dd>
              <dt>結果</dt>
              <dd className="text-on-surface">
                {e.result}（{e.resultDetail}）
              </dd>
              {e.requirement && (
                <>
                  <dt>要件</dt>
                  <dd>{e.requirement}</dd>
                </>
              )}
            </dl>
            {e.relatedBillId && e.billId !== billId && (
              <p className="mt-1 text-xs">
                <Link to={`/bills/votes/${e.billId}`} className={`inline-flex min-h-11 items-center text-primary underline ${linkClass}`}>
                  この再議の記録を見る
                </Link>
              </p>
            )}
            {e.individualVotes ? (
              <details className="mt-2">
                <summary className="flex min-h-11 cursor-pointer items-center text-sm text-primary underline">
                  記名投票の議員別の賛否（{e.individualVotes.length}名）を表示
                </summary>
                {e.voteMeaning && <p className="mt-1 text-xs leading-relaxed text-on-surface-variant">{e.voteMeaning}</p>}
                <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">
                  {e.individualVotes.map((v) => (
                    <li key={v.memberId} className="flex items-center justify-between gap-2 rounded border border-outline-variant px-2 py-1">
                      <Link to={`/members/${v.memberId}`} className={`text-sm text-primary underline ${linkClass}`}>
                        {v.memberName}
                      </Link>
                      <BillVoteBadge vote={v.vote} />
                    </li>
                  ))}
                </ul>
              </details>
            ) : (
              e.individualVotesNote && <p className="mt-1 text-xs text-on-surface-variant">{e.individualVotesNote}</p>
            )}
            <p className="mt-1 text-xs">
              <a
                href={e.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`${formatJapaneseDate(e.date)}の会議録（該当の発言）を新しいタブで開く`}
                className={`inline-flex min-h-11 items-center text-primary underline ${linkClass}`}
              >
                会議録（該当の発言）
              </a>
            </p>
          </li>
        ))}
      </ol>
      <p className="mt-3 text-xs leading-relaxed text-on-surface-variant">{BILL_VOTE_EVENT_STAGE_NOTE}</p>
    </SectionCard>
  );
}
