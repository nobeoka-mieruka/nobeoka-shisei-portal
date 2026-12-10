import { Link } from "react-router-dom";
import { formatJapaneseDate } from "../../config/site";
import { SectionCard } from "../SectionCard";
import {
  DEBATE_SCOPE_NOTE,
  DEBATE_STANCE_LABEL as STANCE_LABEL,
  DEBATE_TARGET_LABEL as TARGET_LABEL,
  AI_DEBATE_STAGE_NOTE,
  type AiVerifiedDebate,
  type DebateRecord,
} from "../../lib/debateRecords";

const linkClass =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

/**
 * 本会議の討論の一覧。討論での立場は本人の発言から読み取れたものだけで、採決での賛否とは別に扱う。
 * showSpeaker=true で発言者名（議案ページ）、false で議題名（議員ページ）を主に表示する。
 */
export function DebateRecordList({ records, showSpeaker }: { records: DebateRecord[]; showSpeaker: boolean }) {
  return (
    <ul className="space-y-2">
      {records.map((d) => {
        const personId = d.memberId ?? d.formerMemberId;
        return (
          <li key={d.id} className="rounded-lg border border-outline-variant p-3">
            <p className="text-xs text-on-surface-variant">
              {d.meetingDate ? formatJapaneseDate(d.meetingDate) : "日付確認中"}
              {d.meetingTitle ? `・${d.meetingTitle}` : ""}
            </p>
            {showSpeaker ? (
              <p className="mt-1 text-sm font-medium">
                {personId ? (
                  <Link to={`/members/${personId}`} className={`text-primary underline ${linkClass}`}>
                    {d.speakerName}
                  </Link>
                ) : (
                  d.speakerName
                )}
              </p>
            ) : (
              <p className="mt-1 text-sm font-medium text-on-surface">
                {d.agendaBillId ? (
                  <Link to={`/bills/votes/${d.agendaBillId}`} className={`text-primary underline ${linkClass}`}>
                    {d.agendaTitle}
                  </Link>
                ) : (
                  d.agendaTitle
                )}
              </p>
            )}
            <p className="mt-1 text-sm text-on-surface">
              討論での立場：{STANCE_LABEL[d.stance]}
              {d.stance !== "unclear" && TARGET_LABEL[d.stanceTarget]}
            </p>
            {d.agendaIsGroup && (
              <p className="mt-0.5 text-xs text-on-surface-variant">
                複数の議案をまとめた議題での討論です。どの議案に対する立場かは会議録の本文でご確認ください。
              </p>
            )}
            {d.stanceBasis && (
              <p className="mt-1 text-xs leading-relaxed text-on-surface-variant">
                本人の発言（立場の根拠）：「{d.stanceBasis}」
              </p>
            )}
            <a
              href={d.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`会議録（討論の全文）（${d.speakerName}議員の討論の会議録を新しいタブで開く）`}
              className={`mt-1 inline-flex min-h-11 items-center text-xs text-primary underline ${linkClass}`}
            >
              会議録（討論の全文）
            </a>
          </li>
        );
      })}
    </ul>
  );
}

/** 議員ページ・議案ページの「本会議での討論」欄。記録がなければ何も表示しない。 */
export function DebateSection({ records, showSpeaker, title }: { records: DebateRecord[]; showSpeaker: boolean; title: string }) {
  if (records.length === 0) return null;
  return (
    <SectionCard title={title} id="debates">
      <p className="mb-3 text-xs leading-relaxed text-on-surface-variant">{DEBATE_SCOPE_NOTE}</p>
      <DebateRecordList records={records} showSpeaker={showSpeaker} />
    </SectionCard>
  );
}

/** 複数AI独立照合の討論（人による確認前）の欄。既存の確認済みの討論とは別の欄に出す。 */
export function AiDebateSection({ records }: { records: AiVerifiedDebate[] }) {
  if (records.length === 0) return null;
  return (
    <SectionCard title={`本会議での討論（AIによる独立照合・${records.length}件）`} id="debates-ai">
      <p className="mb-3 text-xs leading-relaxed text-on-surface-variant">{AI_DEBATE_STAGE_NOTE}</p>
      <ul className="space-y-2">
        {records.map((d) => (
          <li key={d.id} className="rounded-lg border border-outline-variant p-3">
            <p className="text-xs text-on-surface-variant">{formatJapaneseDate(d.meetingDate)}</p>
            <p className="mt-1 text-sm text-on-surface">
              討論での立場：{STANCE_LABEL[d.stance]}
              {d.targetBills.length > 0 && `（${d.targetBills.join("、")}）`}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-on-surface-variant">本人の発言（立場の根拠）：「{d.declarationQuote}」</p>
            <a
              href={d.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`会議録（討論の全文）（${formatJapaneseDate(d.meetingDate)}の${d.speakerName}議員の討論を公式の会議録で開く（新しいタブ））`}
              className={`mt-1 inline-flex min-h-11 items-center text-xs text-primary underline ${linkClass}`}
            >
              会議録（討論の全文）
            </a>
          </li>
        ))}
      </ul>
    </SectionCard>
  );
}
