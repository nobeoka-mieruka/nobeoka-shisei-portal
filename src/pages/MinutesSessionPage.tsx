/**
 * 会議録の台帳にある会期のうち、当サイトに会期ページ（/council-documents/:id）がない臨時会のページ。
 * 議決された議案等は、会議録から2つのAIが独立に抽出して照合したもの（人による確認ではない）。
 * 情報のない会期のページは作らない（minutesSessionDecisions.json に議決事項がある会期だけ）。
 */
import { Link, useParams } from "react-router-dom";
import data from "../data/minutesSessionDecisions.json";
import { Breadcrumbs } from "../components/Breadcrumbs";
import { JsonLd } from "../components/JsonLd";
import { SectionCard } from "../components/SectionCard";
import { formatJapaneseDate } from "../config/site";
import { usePageTitle } from "../hooks/usePageTitle";
import { getSeoForPath } from "../lib/seoDetail";
import { aiVerifiedDebates, debatesForAll, DEBATE_STANCE_LABEL } from "../lib/debateRecords";
import { billVoteEvents } from "../lib/billVoteEvents";

const linkClass =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

interface Decision {
  date: string;
  itemNumber: string;
  title: string;
  subject: string;
  method: string;
  result: string;
  sourceUrl: string;
}
interface Session {
  id: string;
  title: string;
  year: number;
  sessionType: string;
  meetingDays: { fileName: string; date: string; label: string }[];
  decisions: Decision[];
}
const sessions = (data as { sessions: Session[] }).sessions;
const minutesUrlOf = (fileName: string) =>
  `https://www.kensakusystem.jp/nobeoka/cgi-bin3/ResultFrame.exe?Code=48o046ot0cia1xvtw7&fileName=${encodeURIComponent(fileName)}&startPos=0`;

export function MinutesSessionPage() {
  const { sessionId = "" } = useParams();
  const seo = getSeoForPath(`/council-minutes/sessions/${sessionId}`);
  usePageTitle(seo);
  const s = sessions.find((x) => x.id === sessionId);
  if (!s) {
    return (
      <div className="space-y-4">
        <h1 className="text-xl font-semibold text-on-surface">会期が見つかりません</h1>
        <Link to="/council-minutes" className={`text-primary underline ${linkClass}`}>
          会議録の収録台帳へ
        </Link>
      </div>
    );
  }
  const files = new Set(s.meetingDays.map((d) => d.fileName));
  const fileOf = (url: string) => url.match(/\/([A-Z]\d{6}[A-Z])\//)?.[1] ?? "";
  const debates = [
    ...debatesForAll()
      .filter((d) => files.has(d.meetingFileName ?? fileOf(d.sourceUrl)))
      .map((d) => ({ key: d.id, date: d.meetingDate ?? "", name: d.speakerName, personId: d.memberId ?? d.formerMemberId, stance: DEBATE_STANCE_LABEL[d.stance], stage: "確認済み", url: d.sourceUrl })),
    ...aiVerifiedDebates
      .filter((d) => files.has(d.meetingFileName))
      .map((d) => ({ key: d.id, date: d.meetingDate, name: d.speakerName, personId: d.personId, stance: DEBATE_STANCE_LABEL[d.stance], stage: "複数AIによる独立照合（人による確認前）", url: d.sourceUrl })),
  ];
  const rollCalls = billVoteEvents().filter((e) => files.has(e.meetingId));

  return (
    <div className="space-y-4">
      {seo.jsonLd.map((entry) => (
        <JsonLd key={entry.id} id={entry.id} data={entry.data} />
      ))}
      <Breadcrumbs items={seo.breadcrumbs} />
      <header>
        <h1 className="text-2xl font-semibold text-on-surface">{s.title}</h1>
        <p className="mt-1 text-sm text-on-surface-variant">
          開催日：{s.meetingDays.map((d) => formatJapaneseDate(d.date)).join("、")}
        </p>
      </header>

      <SectionCard title="公式の会議録">
        <ul className="space-y-1 text-sm">
          {s.meetingDays.map((d) => (
            <li key={d.fileName}>
              <a href={minutesUrlOf(d.fileName)} target="_blank" rel="noopener noreferrer" className={`inline-flex min-h-11 items-center text-primary underline ${linkClass}`}>
                {formatJapaneseDate(d.date)}{d.label}の会議録（延岡市議会 会議録検索システム）
              </a>
            </li>
          ))}
        </ul>
        <p className="mt-1 text-xs text-on-surface-variant">
          この会期の発言者・発言当時の役職は
          <Link to={`/council-minutes/search?session=${encodeURIComponent(s.id)}`} className={`text-primary underline ${linkClass}`}>
            会議録検索
          </Link>
          で確認できます。
        </p>
      </SectionCard>

      <SectionCard title={`議決された議案等（${s.decisions.length}件）`}>
        <ul className="space-y-2">
          {s.decisions.map((d, i) => (
            <li key={`${d.itemNumber}-${i}`} className="rounded-lg border border-outline-variant p-3">
              <p className="text-xs text-on-surface-variant">
                {formatJapaneseDate(d.date)}・{d.itemNumber}
              </p>
              <p className="mt-0.5 text-sm font-medium text-on-surface">{d.title}</p>
              <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 text-xs text-on-surface-variant">
                <dt>採決の対象</dt>
                <dd className="text-on-surface">{d.subject}</dd>
                <dt>採決方法</dt>
                <dd className="text-on-surface">{d.method}</dd>
                <dt>結果</dt>
                <dd className="text-on-surface">{d.result}</dd>
              </dl>
              <a href={d.sourceUrl} target="_blank" rel="noopener noreferrer" className={`mt-1 inline-flex min-h-11 items-center text-xs text-primary underline ${linkClass}`}>
                会議録（結果を宣告した箇所）
              </a>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs leading-relaxed text-on-surface-variant">
          会議録から、2つのAIが互いの結論を見ずに議決事項を読み取り、番号・件名・採決方法・結果が一致したもの（不一致は原文を読み直して確定）です。人による確認はまだです。選挙・辞職の許可などの議決は載せていません。起立採決・「異議なし」の採決では、議員ごとの賛否は会議録に記録されていません。
        </p>
      </SectionCard>

      {rollCalls.length > 0 && (
        <SectionCard title="記名投票">
          <ul className="space-y-1 text-sm">
            {rollCalls.map((e) => (
              <li key={e.id}>
                <Link to={`/bills/votes/${e.billId}#vote-events`} className={`text-primary underline ${linkClass}`}>
                  {e.billNumber} {e.billTitle}
                </Link>
                ：{e.subject}（{e.result}・{e.resultDetail}）
              </li>
            ))}
          </ul>
        </SectionCard>
      )}

      {debates.length > 0 && (
        <SectionCard title={`本会議での討論（${debates.length}件）`}>
          <ul className="space-y-1 text-sm">
            {debates.map((d) => (
              <li key={d.key}>
                {formatJapaneseDate(d.date)}・
                {d.personId ? (
                  <Link to={`/members/${d.personId}`} className={`text-primary underline ${linkClass}`}>
                    {d.name}
                  </Link>
                ) : (
                  d.name
                )}
                ：{d.stance}（{d.stage}）・
                <a href={d.url} target="_blank" rel="noopener noreferrer" className={`text-primary underline ${linkClass}`}>
                  会議録
                </a>
              </li>
            ))}
          </ul>
          <p className="mt-1 text-xs text-on-surface-variant">討論での立場で、実際の採決での賛否ではありません。</p>
        </SectionCard>
      )}

      <p className="text-xs text-on-surface-variant">
        <Link to="/council-minutes" className={`text-primary underline ${linkClass}`}>
          会議録の収録台帳
        </Link>
        に、すべての会期の公式会議録へのリンクがあります。
      </p>
    </div>
  );
}
