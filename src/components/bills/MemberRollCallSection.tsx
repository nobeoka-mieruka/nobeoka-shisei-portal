import { Link } from "react-router-dom";
import { SectionCard } from "../SectionCard";
import { BillVoteBadge } from "./BillVoteBadge";
import { formatJapaneseDate } from "../../config/site";
import { BILL_VOTE_EVENT_STAGE_NOTE, rollCallsForMember } from "../../lib/billVoteEvents";

const linkClass =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

/**
 * 議員ページの「記名投票の記録」。会議録に氏名と賛否が記録された記名投票（再議など）だけを、採決ごとに掲載する。
 * 起立採決・異議なしの採決や討論の立場から賛否を推測しない。件数による評価はしない。
 */
export function MemberRollCallSection({ memberId, memberName }: { memberId: string; memberName: string }) {
  const entries = rollCallsForMember(memberId);
  if (entries.length === 0) return null;
  return (
    <SectionCard title="記名投票の記録（採決ごと）" id="roll-calls">
      <p className="mb-3 text-xs leading-relaxed text-on-surface-variant">
        会議録に議員の氏名と賛否が記録された記名投票だけを掲載しています（{memberName}議員の分）。起立採決や「異議なし」の採決では、議員ごとの賛否は記録されていません。
      </p>
      <ul className="space-y-2">
        {entries.map((e) => (
          <li key={e.eventId} className="rounded-lg border border-outline-variant p-3">
            <p className="text-xs text-on-surface-variant">
              {formatJapaneseDate(e.date)}・{e.meetingLabel}・{e.billNumber}
            </p>
            <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
              <Link
                to={`/bills/votes/${e.billId}#vote-events`}
                className={`flex min-h-11 min-w-0 flex-1 items-center text-sm font-medium text-primary underline ${linkClass}`}
              >
                {e.billTitle}
              </Link>
              <BillVoteBadge vote={e.vote} />
            </div>
            <p className="mt-1 text-xs text-on-surface-variant">採決の対象：{e.subject}</p>
            <p className="mt-0.5 text-xs text-on-surface-variant">
              結果：{e.result}（{e.resultDetail}）
            </p>
            {e.voteMeaning && <p className="mt-0.5 text-xs leading-relaxed text-on-surface-variant">{e.voteMeaning}</p>}
            <a
              href={e.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`${formatJapaneseDate(e.date)}の会議録（記名投票の結果）を新しいタブで開く`}
              className={`mt-1 inline-flex min-h-11 items-center text-xs text-primary underline ${linkClass}`}
            >
              会議録（記名投票の結果）
            </a>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs leading-relaxed text-on-surface-variant">{BILL_VOTE_EVENT_STAGE_NOTE}</p>
    </SectionCard>
  );
}
