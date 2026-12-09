/**
 * /council-minutes 会議録の収録台帳（TASK-258）。
 * 延岡市議会 会議録検索システムの会期・本会議日の一覧から作った台帳（src/data/minutesLedger.json）。
 * 会議録の本文は取得・保存していない（利用条件の照会中）。当サイトでは会議録本文を検索できないことを明記し、
 * 本文の検索は公式の会議録検索システムへ案内する。
 */
import { useMemo, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import ledger from "../data/minutesLedger.json";
import bodyStatus from "../data/minutesBodyStatus.json";
import sessionDecisions from "../data/minutesSessionDecisions.json";
import { Breadcrumbs } from "../components/Breadcrumbs";
import { JsonLd } from "../components/JsonLd";
import { SectionCard } from "../components/SectionCard";
import { formatJapaneseDate, toEraYearLabel } from "../config/site";
import { usePageTitle } from "../hooks/usePageTitle";
import { getSeoForPath } from "../lib/seo";

interface LedgerSession {
  id: string;
  title: string;
  year: number;
  sessionType: string | null;
  sessionNumber: string | null;
  firstMeetingDate: string;
  lastMeetingDate: string;
  meetingDays: { fileName: string; date: string; label: string }[];
  siteSessionId: string | null;
}

/** 会議録検索システムの本会議日のページ（本会議日のファイル名から組み立てる）。 */
/** 会期ページのない臨時会のうち、会議録から議決事項を整理した会期（/council-minutes/sessions/:id） */
const decisionSessionIds = new Set((sessionDecisions as { sessions: { id: string }[] }).sessions.map((s) => s.id));

function minutesUrlOf(fileName: string): string {
  return `https://www.kensakusystem.jp/nobeoka/cgi-bin3/ResultFrame.exe?Code=48o046ot0cia1xvtw7&fileName=${encodeURIComponent(fileName)}&startPos=0`;
}

const linkClass =
  "underline decoration-1 underline-offset-2 text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

export function CouncilMinutesLedgerPage() {
  const location = useLocation();
  const seo = getSeoForPath(location.pathname);
  usePageTitle(seo);
  const sessions = ledger.sessions as LedgerSession[];
  const years = useMemo(() => {
    const by = new Map<number, LedgerSession[]>();
    for (const s of sessions) by.set(s.year, [...(by.get(s.year) ?? []), s]);
    return [...by.entries()].sort((a, b) => b[0] - a[0]);
  }, [sessions]);
  const totalDays = sessions.reduce((a, s) => a + s.meetingDays.length, 0);
  const linked = sessions.filter((s) => s.siteSessionId).length;
  // 2026-12-08：会議録本文の取得状況（件数だけの公開データ。本文・発言者名は含めない）
  const bodyDays = bodyStatus.days as Record<string, { speechCount: number; debateCount: number; voteEventCount: number }>;
  const agendaOnly = new Set(bodyStatus.agendaOnlyDays);
  const fetchedDaysOf = (list: LedgerSession[]) => list.reduce((a, s) => a + s.meetingDays.filter((d) => bodyDays[d.fileName]).length, 0);
  const speechesOf = (list: LedgerSession[]) =>
    list.reduce((a, s) => a + s.meetingDays.reduce((b, d) => b + (bodyDays[d.fileName]?.speechCount ?? 0), 0), 0);
  // 年ごとの会期一覧は、開いた年だけ描画する（全666日分のリンクを最初から描くとページが重くなるため）。
  const [openYears, setOpenYears] = useState<Set<number>>(() => new Set());

  return (
    <div className="mx-auto max-w-3xl space-y-4 px-4 py-4 sm:px-6">
      {seo.jsonLd.map((entry) => (
        <JsonLd key={entry.id} id={entry.id} data={entry.data} />
      ))}
      <Breadcrumbs items={seo.breadcrumbs} />
      <h1 className="text-xl font-semibold text-on-surface sm:text-2xl">会議録の収録台帳</h1>
      <p className="text-sm leading-relaxed text-on-surface-variant">
        延岡市議会の本会議の会議録が、公式の会議録検索システムでどの会期・どの日の分まで公開されているかを、年ごとに一覧にしたものです。
        各日の「公式会議録」から、会議録検索システムの該当ページを開けます。
      </p>
      <p className="text-sm">
        <Link to="/council-minutes/search" className="inline-flex min-h-11 items-center font-medium text-primary underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
          会議録検索（発言者・会議日・会期・議案番号で探す）
        </Link>
      </p>
      <p className="rounded-xl bg-surface-container-low p-3 text-xs leading-relaxed text-on-surface-variant">
        <strong>会議録の本文は、当サイトでは公開しておらず、本文のキーワード検索はまだできません。</strong>
        管理者の判断（2026年12月8日）により、本文を当サイト内部で取得して発言単位に分割する作業を進めています（下の表の「本文を取得した日」「発言」。いずれも機械的な処理で、人による原本照合はしていません）。
        本文の公開・全文検索は、会議録の二次利用の条件を確認してから行います。
        発言内容を探すときは、
        <a href="https://www.kensakusystem.jp/nobeoka/" target="_blank" rel="noopener noreferrer" className={linkClass}>
          延岡市議会 会議録検索システム（外部サイト）
        </a>
        の検索機能をお使いください。台帳は会議録検索システムの一覧（{formatJapaneseDate(ledger.retrievedAt)}取得）から作っています。
      </p>

      <SectionCard title="年ごとの収録状況">
        <p className="mb-2 text-xs text-on-surface-variant">
          合計：会期 {sessions.length}件・本会議日 {totalDays}日（うち当サイトに会期のページがある会期 {linked}件）。本文を取得した本会議日 {bodyStatus.totals.fetchedDays}日・発言 {bodyStatus.totals.speeches.toLocaleString("ja-JP")}件（機械抽出。全文検索は未公開）。{bodyStatus.totals.agendaOnlyDays > 0 && `公式の会議録システム上、議事日程だけで本文が無い日が${bodyStatus.totals.agendaOnlyDays}日あります。`}「当サイトの会期ページ」がある会期では、議案・審議結果・一般質問などを当サイトで確認できます。
        </p>
        <p className="mb-2 text-xs text-on-surface-variant">
          本文の機械的な解析の状況（人による確認前・件数のみ）：発言の区切りは、公式の会議録システムの発言一覧と{" "}
          {bodyStatus.analysis.speakerListMatch.matched.toLocaleString("ja-JP")}／{bodyStatus.analysis.speakerListMatch.speeches.toLocaleString("ja-JP")}件で一致しました。本会議の討論{" "}
          {bodyStatus.analysis.debates.detected}件を検出し、そのうち人が原文で確認したもの{bodyStatus.analysis.debates.humanVerified}件はすべて検出できています。議長の宣告による採決の単位は
          {bodyStatus.analysis.voteEvents.substantive.toLocaleString("ja-JP")}件（会期の決定・休会などの議事手続を除く。一括採決は1件と数えるため、議案の数とは一致しません）で、当サイトの議案{" "}
          {bodyStatus.analysis.billLinks.billsWithVotingDate.toLocaleString("ja-JP")}件のうち{bodyStatus.analysis.billLinks.linked.toLocaleString("ja-JP")}件を会議録の採決と対応付けました。
          議員ごとの賛否は、記名投票で会議録に氏名が記載された採決（{bodyStatus.analysis.rollCalls.count}回）だけが対象です。起立採決や「異議なし」の採決からは、議員ごとの賛否を判断していません。
        </p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[18rem] text-sm">
            <caption className="sr-only">年ごとの会期数・本会議日数・当サイトの会期ページの数・本文を取得した本会議日数・発言数</caption>
            <thead>
              <tr className="border-b border-outline-variant text-left text-xs text-on-surface-variant">
                <th scope="col" className="py-2 pr-2 font-medium">年</th>
                <th scope="col" className="py-2 pr-2 text-right font-medium">会期（定例会／臨時会）</th>
                <th scope="col" className="py-2 pr-2 text-right font-medium">本会議日</th>
                <th scope="col" className="py-2 pr-2 text-right font-medium">当サイトの会期ページ</th>
                <th scope="col" className="py-2 pr-2 text-right font-medium">本文を取得した日</th>
                <th scope="col" className="py-2 text-right font-medium">発言（機械抽出）</th>
              </tr>
            </thead>
            <tbody>
              {years.map(([y, list]) => (
                <tr key={y} className="border-b border-outline-variant/50">
                  <th scope="row" className="py-2 pr-2 text-left font-normal">
                    <a href={`#year-${y}`} className={`inline-flex min-h-11 items-center ${linkClass}`}>
                      {y}年（{toEraYearLabel(y)}）
                    </a>
                  </th>
                  <td className="py-2 pr-2 text-right">
                    {list.length}（{list.filter((s) => s.sessionType === "定例会").length}／{list.filter((s) => s.sessionType === "臨時会").length}）
                  </td>
                  <td className="py-2 pr-2 text-right">{list.reduce((a, s) => a + s.meetingDays.length, 0)}</td>
                  <td className="py-2 pr-2 text-right">{list.filter((s) => s.siteSessionId).length}</td>
                  <td className="py-2 pr-2 text-right">
                    {fetchedDaysOf(list)}／{list.reduce((a, s) => a + s.meetingDays.length, 0)}
                  </td>
                  <td className="py-2 text-right">{speechesOf(list).toLocaleString("ja-JP")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SectionCard>

      {years.map(([y, list]) => (
        <section key={y} id={`year-${y}`} className="scroll-mt-20">
          <details
            className="rounded-2xl bg-surface-container-low p-4 shadow-e1"
            onToggle={(e) => {
              const open = (e.currentTarget as HTMLDetailsElement).open;
              setOpenYears((prev) => {
                const next = new Set(prev);
                if (open) next.add(y);
                else next.delete(y);
                return next;
              });
            }}
          >
            <summary className="flex min-h-11 cursor-pointer items-center text-base font-semibold text-on-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
              {y}年（{toEraYearLabel(y)}）の会期（{list.length}件）
            </summary>
            {openYears.has(y) && (
            <ul className="mt-3 space-y-3">
              {list.map((s) => (
                <li key={s.id} className="rounded-xl border border-outline-variant p-3 text-sm">
                  <p className="font-medium text-on-surface">
                    {s.title}
                    {s.sessionType && <span className="ml-2 text-xs font-normal text-on-surface-variant">{s.sessionType}</span>}
                  </p>
                  <p className="text-xs text-on-surface-variant">
                    本会議：{formatJapaneseDate(s.firstMeetingDate)}
                    {s.lastMeetingDate !== s.firstMeetingDate && `〜${formatJapaneseDate(s.lastMeetingDate)}`}（{s.meetingDays.length}日）
                  </p>
                  {s.siteSessionId ? (
                    <Link to={`/council-documents/${s.siteSessionId}`} className={`inline-flex min-h-11 items-center text-xs ${linkClass}`}>
                      当サイトの会期ページ（議案・審議結果・一般質問など）
                    </Link>
                  ) : decisionSessionIds.has(s.id) ? (
                    <Link to={`/council-minutes/sessions/${s.id}`} className={`inline-flex min-h-11 items-center text-xs ${linkClass}`}>
                      会議録で確認できる議決事項（会期ページ）
                    </Link>
                  ) : (
                    <p className="mt-1 text-xs text-on-surface-variant">当サイトには、この会期のページはまだありません。</p>
                  )}
                  <ul className="mt-1 flex flex-wrap gap-x-3">
                    {s.meetingDays.map((d) => (
                      <li key={d.fileName}>
                        <a href={minutesUrlOf(d.fileName)} target="_blank" rel="noopener noreferrer" className={`inline-flex min-h-11 items-center text-xs ${linkClass}`}>
                          {d.label} 公式会議録
                          {bodyDays[d.fileName] && <span className="ml-1 text-on-surface-variant">（発言{bodyDays[d.fileName].speechCount}件）</span>}
                          {agendaOnly.has(d.fileName) && <span className="ml-1 text-on-surface-variant">（公式の会議録は議事日程のみ）</span>}
                        </a>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
            )}
          </details>
        </section>
      ))}
    </div>
  );
}
