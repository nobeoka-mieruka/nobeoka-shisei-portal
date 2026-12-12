import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import type { SearchResult } from "../../lib/search";
import { personIdFromResult, type UnderstoodQuery } from "../../lib/queryUnderstanding";
import { AiAnswerBox } from "./AiAnswerBox";

const linkClass =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

interface DebateRow {
  key: string;
  date: string;
  name: string;
  personId: string | null;
  stanceLabel: string;
  stage: string;
  bill: string;
  sourceUrl: string;
}
interface RollCallRow {
  id: string;
  billId: string;
  date: string;
  label: string;
  tally: string;
  names: { id: string; name: string; vote: "approve" | "oppose" }[];
  sourceUrl: string;
}

/**
 * 質問文の読み取り結果と、出典つきの集計（人物ごと・討論・記名投票）を表示する。
 * 文章の回答は生成しない。集計は検索結果と公開データだけからプログラムで数える。
 */
export function QuestionReadingPanel({
  understood,
  results,
  personName,
  literalHref,
  formatJapaneseDate,
  bodiesLoaded = false,
  relaxed = false,
}: {
  understood: UnderstoodQuery;
  results: SearchResult[];
  personName: (id: string) => { name: string; url: string } | null;
  literalHref: string;
  /** 日付の和暦表記（config/site の関数を検索ページから受け取る。共有チャンクの分け方を変えないため） */
  formatJapaneseDate: (iso: string) => string;
  /** 検索の本文データを読み込み済みか（生成AIの根拠に本文の先頭を使うため） */
  bodiesLoaded?: boolean;
  /** 読み取った語をすべて含む資料がなく、条件をゆるめて探したか（src/lib/questionSearch.ts） */
  relaxed?: boolean;
}) {
  const u = understood;
  const [debates, setDebates] = useState<DebateRow[] | null>(null);
  const [rollCalls, setRollCalls] = useState<RollCallRow[] | null>(null);

  // 討論・記名投票のデータは、その質問のときだけ読み込む（検索ページの初回読み込みを増やさない）
  useEffect(() => {
    let cancelled = false;
    if (u.wantsDebate) {
      Promise.all([import("../../lib/debateRecords"), import("../../lib/minutesSearch")]).then(([d, m]) => {
        if (cancelled) return;
        const billQ = u.billNumber ? m.parseBillNumber(u.billNumber) : null;
        const rows: DebateRow[] = [];
        const stanceLabel = (s: string) => d.DEBATE_STANCE_LABEL[s as "for" | "against" | "mixed"] ?? s;
        for (const x of d.debatesForAll()) {
          if (x.stance === "unclear") continue;
          if (u.stance && x.stance !== u.stance && x.stance !== "mixed") continue;
          if (billQ && !(x.agendaBillId && m.billIdMatches(x.agendaBillId, billQ))) continue;
          rows.push({ key: x.id, date: x.meetingDate ?? "", name: x.speakerName, personId: x.memberId ?? x.formerMemberId, stanceLabel: stanceLabel(x.stance), stage: "確認済み", bill: x.agendaTitle, sourceUrl: x.sourceUrl });
        }
        for (const x of d.aiVerifiedDebates) {
          if (u.stance && x.stance !== u.stance && x.stance !== "mixed") continue;
          if (billQ && !x.targetBills.some((b) => { const p = m.parseBillNumber(b); return !!p && p.number === billQ.number && (billQ.kind === null || p.kind === billQ.kind); })) continue;
          rows.push({ key: x.id, date: x.meetingDate, name: x.speakerName, personId: x.personId, stanceLabel: stanceLabel(x.stance), stage: "複数AIによる独立照合（人による確認前）", bill: x.targetBills.join("、") || "議題の議案番号は本人の発言になし", sourceUrl: x.sourceUrl });
        }
        const inRange = rows.filter((r) => (u.fromYear === null || +r.date.slice(0, 4) >= u.fromYear) && (u.toYear === null || +r.date.slice(0, 4) <= u.toYear));
        setDebates(inRange.sort((a, b) => b.date.localeCompare(a.date)));
      });
    } else setDebates(null);
    if (u.wantsRollCall) {
      Promise.all([import("../../lib/billVoteEvents"), import("../../lib/minutesSearch")]).then(([e, m]) => {
        if (cancelled) return;
        const billQ = u.billNumber ? m.parseBillNumber(u.billNumber) : null;
        const rows: RollCallRow[] = e
          .billVoteEvents()
          .filter((x) => x.individualVotes && (!billQ || m.billIdMatches(x.billId, billQ)))
          .filter((x) => (u.fromYear === null || +x.date.slice(0, 4) >= u.fromYear) && (u.toYear === null || +x.date.slice(0, 4) <= u.toYear))
          .map((x) => ({
            id: x.id,
            billId: x.billId,
            date: x.date,
            label: `${x.billNumber} ${x.billTitle}：${x.subject}`,
            tally: x.resultDetail,
            names: (x.individualVotes ?? [])
              .filter((v) => !u.stance || (u.stance === "for" ? v.vote === "approve" : v.vote === "oppose"))
              .map((v) => ({ id: v.memberId, name: v.memberName, vote: v.vote })),
            sourceUrl: x.sourceUrl,
          }));
        setRollCalls(rows);
      });
    } else setRollCalls(null);
    return () => {
      cancelled = true;
    };
  }, [u.wantsDebate, u.wantsRollCall, u.billNumber, u.stance, u.fromYear, u.toYear]);

  // 「誰か」：検索結果を人物ごとにまとめる（一般質問・発言・人物ページ）
  const byPerson = useMemo(() => {
    if (u.intent !== "who" || u.wantsDebate || u.wantsRollCall) return [];
    const map = new Map<string, SearchResult[]>();
    for (const r of results) {
      if (u.types.length && !u.types.includes(r.entry.type)) continue;
      const pid = personIdFromResult(r.entry.url, r.entry.id);
      if (!pid) continue;
      map.set(pid, [...(map.get(pid) ?? []), r]);
    }
    return [...map.entries()].sort((a, b) => b[1].length - a[1].length);
  }, [results, u]);

  const minutesParams = new URLSearchParams();
  const person = u.persons[0];
  if (person && person.kind !== "former-member") minutesParams.set("person", person.id);
  else if (person) minutesParams.set("speaker", person.name);
  if (u.fromYear) minutesParams.set("from", String(u.fromYear));
  if (u.toYear) minutesParams.set("to", String(u.toYear));
  if (u.billNumber) minutesParams.set("bill", u.billNumber);
  if (u.wantsDebate && u.stance) minutesParams.set("debate", u.stance);
  const pfQuery = person ? person.name : u.keywords;

  return (
    <section className="rounded-xl border border-outline-variant bg-surface-container-low p-4" aria-label="質問の読み取り">
      <h2 className="text-sm font-semibold text-on-surface">質問を次のように読み取りました</h2>
      <ul className="mt-1 list-disc pl-5 text-sm text-on-surface-variant">
        {u.readings.map((r) => (
          <li key={r}>{r}</li>
        ))}
        {relaxed && <li>読み取った語をすべて含む資料がなかったため、一部の語で探した結果を表示しています（人物名・年・議案番号・法人番号の条件は外していません）。関連する資料が見つかっても、質問への答えが書かれているとは限りません</li>}
      </ul>
      <p className="mt-1 text-xs text-on-surface-variant">
        読み取りは規則による自動処理です（文章の回答は作っていません）。違う場合は
        <Link to={literalHref} className={`text-primary underline ${linkClass}`}>
          入力した文のまま検索
        </Link>
        できます。
      </p>

      {!u.wantsDebate && !u.wantsRollCall && results.length > 0 && (
        <AiAnswerBox question={u.original} results={u.types.length ? results.filter((r) => u.types.includes(r.entry.type)).concat(results.filter((r) => !u.types.includes(r.entry.type))) : results} bodiesLoaded={bodiesLoaded} />
      )}

      {byPerson.length > 0 && (
        <div className="mt-3">
          <h3 className="text-sm font-semibold text-on-surface">人物ごとの該当（{byPerson.length}人）</h3>
          <p className="text-xs text-on-surface-variant">下の検索結果のうち、一般質問・発言の記録を人物ごとにまとめたものです。件数は該当した記録の数で、活動の評価ではありません。</p>
          <ul className="mt-1 space-y-1 text-sm">
            {byPerson.slice(0, 30).map(([pid, rs]) => {
              const p = personName(pid);
              return (
                <li key={pid}>
                  {p ? (
                    <Link to={p.url} className={`text-primary underline ${linkClass}`}>
                      {p.name}
                    </Link>
                  ) : (
                    pid
                  )}
                  ：
                  {rs.slice(0, 3).map((r, i) => (
                    <span key={r.entry.id}>
                      {i > 0 && "、"}
                      <Link to={r.entry.url} className={`text-primary underline ${linkClass}`}>
                        {r.entry.title}
                      </Link>
                    </span>
                  ))}
                  {rs.length > 3 && ` ほか${rs.length - 3}件`}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {debates && (
        <div className="mt-3">
          <h3 className="text-sm font-semibold text-on-surface">本会議での討論（{debates.length}件）</h3>
          <p className="text-xs text-on-surface-variant">
            討論での立場（本人の発言から読み取れたもの）で、実際の採決での賛否ではありません。収録しているのは確認済みの43件と、複数AIで独立に照合した129件だけです。
            {u.billNumber && "議案番号は会期ごとに振り直されるため、年も指定すると絞り込めます。"}
          </p>
          {debates.length === 0 ? (
            <p className="mt-1 text-sm text-on-surface-variant">該当する討論は収録していません。</p>
          ) : (
            <ul className="mt-1 space-y-1 text-sm">
              {debates.slice(0, 50).map((d) => {
                const p = d.personId ? personName(d.personId) : null;
                return (
                  <li key={d.key}>
                    {d.date && formatJapaneseDate(d.date)}・
                    {p ? (
                      <Link to={p.url} className={`text-primary underline ${linkClass}`}>
                        {d.name}
                      </Link>
                    ) : (
                      d.name
                    )}
                    ：{d.stanceLabel}（{d.bill}）・{d.stage}・
                    <a href={d.sourceUrl} target="_blank" rel="noopener noreferrer" className={`text-primary underline ${linkClass}`}>
                      会議録
                    </a>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {rollCalls && (
        <div className="mt-3">
          <h3 className="text-sm font-semibold text-on-surface">記名投票で記録された議員ごとの賛否（{rollCalls.length}回）</h3>
          <p className="text-xs text-on-surface-variant">
            議員ごとの賛否が会議録に記録されるのは記名投票だけです。起立採決・「異議なし」の採決では分からないため、表示していません。討論の立場から推測もしていません。
          </p>
          {rollCalls.length === 0 ? (
            <p className="mt-1 text-sm text-on-surface-variant">該当する記名投票はありません（議員ごとの賛否は確認できません）。</p>
          ) : (
            <ul className="mt-1 space-y-2 text-sm">
              {rollCalls.map((r) => (
                <li key={r.id}>
                  {formatJapaneseDate(r.date)}・
                  <Link to={`/bills/votes/${r.billId}#vote-events`} className={`text-primary underline ${linkClass}`}>
                    {r.label}
                  </Link>
                  （{r.tally}）
                  <span className="block text-xs text-on-surface-variant">
                    {u.stance ? (u.stance === "for" ? "賛成" : "反対") : "投票者"}：{r.names.map((n) => n.name).join("、") || "なし"}
                  </span>
                  <a href={r.sourceUrl} target="_blank" rel="noopener noreferrer" className={`text-xs text-primary underline ${linkClass}`}>
                    会議録（記名投票の結果）
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="mt-3 flex flex-wrap gap-2 text-sm">
        {(u.wantsMinutes || u.persons.length > 0 || u.wantsDebate || u.billNumber) && (
          <Link to={`/council-minutes/search?${minutesParams.toString()}`} className={`inline-flex min-h-11 items-center rounded-full border border-outline-variant px-3 text-primary ${linkClass}`}>
            会議録検索で探す
          </Link>
        )}
        {(u.wantsPoliticalFunds || u.types.includes("political-fund")) && pfQuery && (
          <Link to={`/political-funds/search?q=${encodeURIComponent(pfQuery)}`} className={`inline-flex min-h-11 items-center rounded-full border border-outline-variant px-3 text-primary ${linkClass}`}>
            政治資金の明細検索で探す
          </Link>
        )}
        {u.types.includes("bill") && (
          <Link to={`/bills/votes?q=${encodeURIComponent(u.billNumber ?? u.keywords)}`} className={`inline-flex min-h-11 items-center rounded-full border border-outline-variant px-3 text-primary ${linkClass}`}>
            議案の一覧で探す
          </Link>
        )}
        {u.keywords && (
          <Link to={`/documents/search?q=${encodeURIComponent(u.keywords)}`} className={`inline-flex min-h-11 items-center rounded-full border border-outline-variant px-3 text-primary ${linkClass}`}>
            公開資料（PDF本文）で探す
          </Link>
        )}
      </div>
      {u.wantsMinutes && (
        <p className="mt-2 text-xs text-on-surface-variant">
          会議録の発言内容（本文）の検索は、利用条件などの確認が終わるまで公開していません。会議録検索では、発言者・会議日・会期・議案番号で探せます。
        </p>
      )}
    </section>
  );
}
