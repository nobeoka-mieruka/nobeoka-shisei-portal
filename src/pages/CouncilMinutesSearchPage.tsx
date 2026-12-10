/**
 * 会議録検索（第1段階：書誌情報）。
 *
 * 検索できるのは、会議日・会期名・発言者の氏名・発言当時の役職・発言区分と、既存の確認済みデータ（議案の採決箇所・討論）だけ。
 * 発言の本文・抜粋・本文の索引は公開ビルドに含めていない（第2・第3段階は、利用条件・個人情報・品質の確認が終わるまで公開しない）。
 * 索引は年ごとの静的JSON（/data/minutes-index/）で、検索したときに必要な年の分だけ読み込む。
 */
import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import debateData from "../data/councilDebateSpeeches.json";
import voteLinks from "../data/billMinutesVoteLinks.json";
import { Breadcrumbs } from "../components/Breadcrumbs";
import { JsonLd } from "../components/JsonLd";
import { SectionCard } from "../components/SectionCard";
import { formatJapaneseDate, toEraYearLabel } from "../config/site";

/** 西暦年の和暦表記（2019年は改元の年のため「平成31年／令和元年」）。 */
const eraLabel = (year: number) => (year === 2019 ? "平成31年／令和元年" : toEraYearLabel(year));
import { usePageTitle } from "../hooks/usePageTitle";
import { getSeoForPath } from "../lib/seo";
import { DEBATE_STANCE_LABEL, aiVerifiedDebates, type AiVerifiedDebate, type DebateRecord } from "../lib/debateRecords";
import {
  EMPTY_MINUTES_QUERY as EMPTY,
  MINUTES_SEARCH_STAGES,
  billLabelFromId,
  hasMinutesCondition as hasCondition,
  highlightParts,
  searchMinutesIndex,
  yearsForQuery,
  type MinutesHit,
  type MinutesManifest as Manifest,
  type MinutesQuery as Query,
  type MinutesYearFile as YearFile,
} from "../lib/minutesSearch";

const linkClass =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";
const PAGE_SIZE = 50;
const INDEX_BASE = "/data/minutes-index";

type Row = MinutesHit<DebateRecord, AiVerifiedDebate>;

const cache = new Map<string, Promise<unknown>>();
function load<T>(path: string): Promise<T> {
  if (!cache.has(path)) {
    cache.set(
      path,
      fetch(path).then((r) => {
        if (!r.ok) throw new Error(`${path}: ${r.status}`);
        return r.json();
      }),
    );
  }
  return cache.get(path) as Promise<T>;
}

// 既存の確認済みデータ：採決の箇所（議案）と討論（確認済み43件）を、会議録ファイル名＋発言位置で引けるようにする。
const debates = (debateData as { speeches: DebateRecord[] }).speeches;
const posKey = (url: string) => url.match(/\/([A-Z]\d{6}[A-Z])\/(\d+)\//)?.slice(1, 3).join("/") ?? "";
const debateByPos = new Map(debates.map((d) => [posKey(d.sourceUrl), d]));
const aiDebateByPos = new Map(aiVerifiedDebates.map((d) => [posKey(d.sourceUrl), d]));
const billsByPos = new Map<string, string[]>();
for (const [billId, v] of Object.entries((voteLinks as unknown as { links: Record<string, [string, number, number, number]> }).links)) {
  const k = `${v[0]}/${v[1]}`;
  billsByPos.set(k, [...(billsByPos.get(k) ?? []), billId]);
}

function readQuery(search: string): Query {
  const p = new URLSearchParams(search);
  const g = (k: string) => (p.get(k) ?? "").slice(0, 100);
  const mode = g("mode");
  return {
    q: g("q"),
    mode: mode === "or" || mode === "exact" ? mode : "and",
    speaker: g("speaker"),
    person: g("person"),
    role: g("role"),
    kind: g("kind"),
    from: g("from"),
    to: g("to"),
    date: g("date"),
    session: g("session"),
    bill: g("bill"),
    debate: g("debate"),
    page: Math.max(1, Number(g("page")) || 1),
  };
}
function toSearch(q: Query): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) {
    if (k === "page" ? v !== 1 : k === "mode" ? v !== "and" : v) p.set(k, String(v));
  }
  const s = p.toString();
  return s ? `?${s}` : "";
}
function Highlight({ text, q }: { text: string; q: string }) {
  return (
    <>
      {highlightParts(text, q).map((p, i) =>
        p.hit ? (
          <mark key={i} className="rounded bg-tertiary-container px-0.5 text-on-tertiary-container">
            {p.text}
          </mark>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </>
  );
}

export function CouncilMinutesSearchPage() {
  const seo = getSeoForPath("/council-minutes/search");
  usePageTitle(seo);
  const location = useLocation();
  const navigate = useNavigate();
  const query = useMemo(() => readQuery(location.search), [location.search]);
  const [form, setForm] = useState<Query>(query);
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "error">("idle");
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => setForm(query), [query]);
  useEffect(() => {
    load<Manifest>(`${INDEX_BASE}/manifest.json`).then(setManifest, () => setStatus("error"));
  }, []);

  useEffect(() => {
    if (!manifest || !hasCondition(query)) {
      setRows(null);
      return;
    }
    let cancelled = false;
    setStatus("loading");
    const { years, notes } = yearsForQuery(manifest, query);
    Promise.all(years.map((y) => load<YearFile>(`${INDEX_BASE}/${y}.json`)))
      .then((files) => {
        if (cancelled) return;
        setRows(searchMinutesIndex(manifest, files, query, { billsByPos, debateByPos, aiDebateByPos }));
        setNote(notes.join(" ") || null);
        setStatus("idle");
      })
      .catch(() => !cancelled && setStatus("error"));
    return () => {
      cancelled = true;
    };
  }, [manifest, query]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    navigate(`/council-minutes/search${toSearch({ ...form, page: 1 })}`);
  };
  const set = (k: keyof Query) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm({ ...form, [k]: e.target.value });
  const pageRows = rows ? rows.slice((query.page - 1) * PAGE_SIZE, query.page * PAGE_SIZE) : [];
  const pages = rows ? Math.max(1, Math.ceil(rows.length / PAGE_SIZE)) : 1;
  const firstYear = manifest?.years[0]?.year;
  const lastYear = manifest?.years[manifest.years.length - 1]?.year;
  const inputClass =
    "mt-1 block min-h-11 w-full rounded-lg border border-outline-variant bg-surface px-3 py-2 text-sm text-on-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary";
  const label = "block text-xs font-medium text-on-surface-variant";

  return (
    <div className="space-y-4">
      <Breadcrumbs items={seo.breadcrumbs} />
      {seo.jsonLd.map((entry) => (
        <JsonLd key={entry.id} id={entry.id} data={entry.data} />
      ))}
      <header>
        <h1 className="text-2xl font-semibold text-on-surface">会議録検索（発言者・会議日・会期）</h1>
        <p className="mt-2 text-sm leading-relaxed text-on-surface-variant">
          延岡市議会の本会議の会議録から、いつ・どの会期で・だれが（発言当時の役職）発言したかを検索し、公式の会議録検索システムの該当する発言へ移動できます。
          発言の内容（本文）はこのページには表示せず、検索の対象にもしていません。本文は公式の会議録でご確認ください。
        </p>
      </header>

      <SectionCard title="検索の対象と公開の範囲">
        <ul className="space-y-1 text-sm leading-relaxed text-on-surface-variant">
          <li>
            収録期間：{firstYear && lastYear ? `${eraLabel(firstYear)}（${firstYear}年）〜${eraLabel(lastYear)}（${lastYear}年）の本会議` : "読み込み中"}
            {manifest && `（${manifest.years.reduce((a, y) => a + y.days, 0)}会議日・${manifest.totalSpeeches.toLocaleString()}発言）`}
          </li>
          <li>検索できる項目：会議日、会期名、発言者の氏名（ふりがな可）、発言当時の役職、発言の区分、議案番号（会議録で採決の結果を宣告した箇所と、確認済みの討論）、討論の立場（確認済みの討論43件と、2つのAIの独立照合で立場が一致した討論129件。確認の段階を分けて表示）</li>
          <li>
            公開の段階：第1段階（会議日・発言者などの書誌情報と、公式の会議録へのリンク）を公開しています。
            本文のキーワード検索と短い抜粋（第2段階）{MINUTES_SEARCH_STAGES.bodyKeyword ? "も公開しています" : "は、利用条件・個人情報保護・データ品質の確認が終わるまで公開しません"}。発言全文の掲載（第3段階）は行いません。
          </li>
          <li>
            発言の区切り・順番・発言者の氏名は、公式の会議録検索システムの発言一覧と照合しています（機械的な照合）。議員・市長の人物ページへのリンクは、氏名が1人だけに一致し、選挙の当選記録または市長の任期で発言日に在任していたことを確認できた発言だけに付けています。
          </li>
        </ul>
      </SectionCard>

      <form onSubmit={submit} className="space-y-3 rounded-xl bg-surface-container-low p-4 shadow-e1" role="search" aria-label="会議録の検索">
        <div>
          <label className={label} htmlFor="mq">
            キーワード（発言者・役職・会期名・会議日から探します）
          </label>
          <input id="mq" className={inputClass} value={form.q} onChange={set("q")} placeholder="例：市長 予算審査 / 部長 OR 局長 / &quot;第29回定例会&quot;" />
        </div>
        <fieldset className="flex flex-wrap gap-3 text-sm">
          <legend className={label}>複数の語の扱い</legend>
          {(
            [
              ["and", "すべて含む（AND）"],
              ["or", "いずれかを含む（OR）"],
              ["exact", "完全一致"],
            ] as const
          ).map(([v, l]) => (
            <label key={v} className="inline-flex min-h-11 items-center gap-1.5">
              <input type="radio" name="mode" value={v} checked={form.mode === v} onChange={() => setForm({ ...form, mode: v })} />
              {l}
            </label>
          ))}
        </fieldset>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className={label} htmlFor="msp">
              発言者（氏名・ふりがな）
            </label>
            <input id="msp" className={inputClass} value={form.speaker} onChange={set("speaker")} placeholder="例：平田信広、ひらた" />
          </div>
          <div>
            <label className={label} htmlFor="mro">
              役職・部局（発言当時）
            </label>
            <input id="mro" className={inputClass} value={form.role} onChange={set("role")} placeholder="例：市長、教育長、健康福祉部長、委員長" />
          </div>
          <div>
            <label className={label} htmlFor="mki">
              発言の区分
            </label>
            <select id="mki" className={inputClass} value={form.kind} onChange={set("kind")}>
              <option value="">すべて</option>
              {(manifest?.kinds ?? []).map((k, i) => (
                <option key={k} value={String(i)}>
                  {k}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={label} htmlFor="mse">
              会期
            </label>
            <select id="mse" className={inputClass} value={form.session} onChange={set("session")}>
              <option value="">すべての会期</option>
              {(manifest?.sessions ?? [])
                .slice()
                .reverse()
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
            </select>
          </div>
          <div>
            <label className={label} htmlFor="mfr">
              期間（から・和暦も可）
            </label>
            <input id="mfr" className={inputClass} value={form.from} onChange={set("from")} placeholder="例：2019、令和元年、H30" />
          </div>
          <div>
            <label className={label} htmlFor="mto">
              期間（まで）
            </label>
            <input id="mto" className={inputClass} value={form.to} onChange={set("to")} placeholder="例：令和5年" />
          </div>
          <div>
            <label className={label} htmlFor="mda">
              開催日
            </label>
            <input id="mda" type="date" className={inputClass} value={form.date} onChange={set("date")} />
          </div>
          <div>
            <label className={label} htmlFor="mbi">
              議案番号
            </label>
            <input id="mbi" className={inputClass} value={form.bill} onChange={set("bill")} placeholder="例：議案第108号、決議第1号" />
          </div>
          <div>
            <label className={label} htmlFor="mde">
              討論の立場
            </label>
            <select id="mde" className={inputClass} value={form.debate} onChange={set("debate")}>
              <option value="">指定しない</option>
              <option value="for">賛成の立場</option>
              <option value="against">反対の立場</option>
              <option value="mixed">一部賛成・一部反対</option>
            </select>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="submit" className="min-h-11 rounded-full bg-primary px-5 text-sm font-medium text-on-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
            検索する
          </button>
          <button
            type="button"
            onClick={() => {
              setForm(EMPTY);
              navigate("/council-minutes/search");
            }}
            className="min-h-11 rounded-full border border-outline-variant px-5 text-sm text-on-surface-variant focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
          >
            条件をクリア
          </button>
        </div>
        <p className="text-xs text-on-surface-variant">政策テーマ・企業名・政治団体名など、発言の内容による検索は第2段階で対応します（現在は公開していません）。企業・政治団体は<Link to="/companies" className={`text-primary underline ${linkClass}`}>企業の一覧</Link>・<Link to="/political-funds/search" className={`text-primary underline ${linkClass}`}>政治資金の明細検索</Link>で探せます。</p>
      </form>

      <section aria-live="polite" aria-busy={status === "loading"}>
        {status === "error" && <p className="rounded-lg bg-error-container p-3 text-sm text-on-error-container">検索用のデータを読み込めませんでした。時間をおいてもう一度お試しください。</p>}
        {status === "loading" && <p className="text-sm text-on-surface-variant">検索しています…</p>}
        {note && <p className="mb-2 text-sm text-on-surface-variant">{note}</p>}
        {rows && status !== "loading" && (
          <>
            <h2 className="text-base font-semibold text-on-surface">検索結果：{rows.length.toLocaleString()}件</h2>
            {rows.length === 0 ? (
              <div className="mt-2 rounded-lg bg-surface-container-high p-3 text-sm leading-relaxed text-on-surface-variant">
                条件に一致する発言は見つかりませんでした。氏名は一部だけでも検索できます（例：「平田」）。期間は「2019」「令和元年」「H30」のように入力できます。発言の内容による検索は現在公開していません。
              </div>
            ) : (
              <ol className="mt-2 space-y-2">
                {pageRows.map((r) => (
                  <li key={r.key} className="rounded-lg border border-outline-variant p-3">
                    <p className="text-xs text-on-surface-variant">
                      {formatJapaneseDate(r.date)}・<Highlight text={r.sessionTitle} q={query.q} />
                      {r.dayLabel ?? ""}
                    </p>
                    <p className="mt-1 text-sm">
                      <span className="font-medium text-on-surface">
                        {r.personId && manifest?.persons[r.personId] ? (
                          <Link to={manifest.persons[r.personId].path} className={`text-primary underline ${linkClass}`}>
                            <Highlight text={r.name} q={query.q || query.speaker} />
                          </Link>
                        ) : (
                          <Highlight text={r.name} q={query.q || query.speaker} />
                        )}
                      </span>
                      <span className="text-on-surface-variant">
                        （発言当時：<Highlight text={r.role} q={query.q || query.role} />）・{manifest?.kinds[r.kindIndex] ?? ""}
                      </span>
                    </p>
                    {r.bills.length > 0 && (
                      <p className="mt-1 text-xs text-on-surface-variant">
                        この発言で採決の結果を宣告した議案：
                        {r.bills.map((b, i) => (
                          <span key={b}>
                            {i > 0 && "、"}
                            <Link to={`/bills/votes/${b}`} className={`text-primary underline ${linkClass}`}>
                              {billLabelFromId(b)}
                            </Link>
                          </span>
                        ))}
                        （議案番号と議決日で機械的に対応付け）
                      </p>
                    )}
                    {r.debate && (
                      <p className="mt-1 text-xs text-on-surface-variant">
                        討論（確認済み）：{DEBATE_STANCE_LABEL[r.debate.stance]}
                        {r.debate.agendaBillId && (
                          <>
                            ・
                            <Link to={`/bills/votes/${r.debate.agendaBillId}`} className={`text-primary underline ${linkClass}`}>
                              {billLabelFromId(r.debate.agendaBillId)}
                            </Link>
                          </>
                        )}
                        （採決での賛否とは別です）
                      </p>
                    )}
                    {r.aiDebate && (
                      <p className="mt-1 text-xs text-on-surface-variant">
                        討論（AIによる独立照合・人による確認前）：{DEBATE_STANCE_LABEL[r.aiDebate.stance]}
                        {r.aiDebate.targetBills.length > 0 && `（${r.aiDebate.targetBills.join("、")}）`}・本人の発言「{r.aiDebate.declarationQuote}」（採決での賛否とは別です）
                      </p>
                    )}
                    <a
                      href={(manifest?.urlTemplate ?? "").replace("{fileName}", r.fileName).replace("{pos}", String(r.pos))}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`公式の会議録で発言を見る（${formatJapaneseDate(r.date)}の${r.name}の発言を公式の会議録で開く（新しいタブ））`}
                      className={`mt-1 inline-flex min-h-11 items-center text-sm text-primary underline ${linkClass}`}
                    >
                      公式の会議録で発言を見る
                    </a>
                  </li>
                ))}
              </ol>
            )}
            {pages > 1 && (
              <nav className="mt-3 flex flex-wrap items-center gap-2" aria-label="検索結果のページ">
                {query.page > 1 && (
                  <Link to={`/council-minutes/search${toSearch({ ...query, page: query.page - 1 })}`} className={`inline-flex min-h-11 items-center rounded-full border border-outline-variant px-4 text-sm ${linkClass}`}>
                    前へ
                  </Link>
                )}
                <span className="text-sm text-on-surface-variant">
                  {query.page} / {pages}ページ
                </span>
                {query.page < pages && (
                  <Link to={`/council-minutes/search${toSearch({ ...query, page: query.page + 1 })}`} className={`inline-flex min-h-11 items-center rounded-full border border-outline-variant px-4 text-sm ${linkClass}`}>
                    次へ
                  </Link>
                )}
              </nav>
            )}
          </>
        )}
      </section>
      <p className="text-xs text-on-surface-variant">
        <Link to="/council-minutes" className={`text-primary underline ${linkClass}`}>
          会議録の収録台帳
        </Link>
        では、会期ごとの公式会議録へのリンクを一覧で確認できます。発言の件数は議員の活動の評価を示すものではありません。
      </p>
    </div>
  );
}
