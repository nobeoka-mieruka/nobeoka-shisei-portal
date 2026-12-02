import { Link, useLocation, useParams, useSearchParams } from "react-router-dom";
import { useIsHydrated } from "../hooks/useIsHydrated";
import membersData from "../data/members.json";
import formerMembersData from "../data/formerMembers.json";
import archiveMayorsData from "../data/archiveMayors.json";
import archiveMayorTermsData from "../data/archiveMayorTerms.json";
import factionsData from "../data/factions.json";
import type { CouncilMember, FormerMember } from "../types";
import type { ArchiveMayor, ArchiveMayorTerm } from "../types/historicalArchive";
import { Breadcrumbs } from "../components/Breadcrumbs";
import { BackLink } from "../components/BackLink";
import { JsonLd } from "../components/JsonLd";
import { SectionCard } from "../components/SectionCard";
import { LastUpdated } from "../components/LastUpdated";
import { CorrectionRequestButton } from "../components/CorrectionRequestButton";
import { DataAvailabilityBadge } from "../components/DataAvailabilityBadge";
import { BriefcaseIcon } from "../components/icons";
import { usePageTitle } from "../hooks/usePageTitle";
import { getSeoForPath } from "../lib/seoDetail";
import { SITE_URL } from "../config/site";
import { archiveVerificationStatusLabel, termsForMayor } from "../lib/archiveMayors";
import {
  buildPersonIndex,
  councilDocumentsForPerson,
  parsePersonSlug,
  personTypeLabel,
  policiesForPerson,
  voteCountForPerson,
  type PersonType,
} from "../lib/people";
import { documentResultLabel, documentTypeLabel } from "../lib/archiveCouncilDocuments";
import { buildCompareSearchParams } from "../lib/archiveCompare";
import { fiscalYearOfIsoDate } from "../lib/archiveTimeline";
import { policyStatusLabel, categoryLabel } from "../lib/archivePolicies";
import archivePolicyCategoriesData from "../data/archivePolicyCategories.json";
import type { ArchivePolicyCategory } from "../types/historicalArchive";
import type { PersonSummary } from "../lib/people";
import { CsvDownloadButton } from "../components/CsvDownloadButton";
import type { CsvColumn } from "../lib/csv";
import {
  FORMER_MEMBER_DATA_TIER_LABELS,
  FORMER_MEMBER_DATA_TIER_DESCRIPTIONS,
  FORMER_MEMBER_DATA_TIER_DISCLAIMER,
  type FormerMemberDataTier,
} from "../lib/formerMemberActivity";

const members = membersData as CouncilMember[];
const formerMembers = formerMembersData as FormerMember[];
const archiveMayors = archiveMayorsData as ArchiveMayor[];
const archiveMayorTerms = archiveMayorTermsData as ArchiveMayorTerm[];
const factions = factionsData as { id: string; name: string }[];
const archivePolicyCategories = archivePolicyCategoriesData as ArchivePolicyCategory[];

const linkClass =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

const PERSON_TYPE_OPTIONS: PersonType[] = ["member", "former-member", "mayor"];

function factionName(id?: string): string | undefined {
  if (!id) return undefined;
  return factions.find((f) => f.id === id)?.name;
}

/** 既存の人物ごとの詳細ページ（プロフィール・発言等）への導線。表示済みの内容を重複実装しない。 */
function primaryDetailLinkFor(personType: PersonType, id: string): string {
  if (personType === "member") return `/members/${id}`;
  if (personType === "former-member") {
    const found = formerMembers.find((m) => m.id === id);
    return `/members/former/${found?.id ?? id}`;
  }
  const mayor = archiveMayors.find((m) => m.id === id);
  return mayor ? `/mayors/${mayor.slug}` : "/mayors";
}

/**
 * 「この人物を比較」への導線。市長は/compare/mayors（市長id基準）、
 * 議員・元議員は/compare/members（/people/:slugと同じslug基準）へ、この人物を選択済みの状態でリンクする。
 */
function compareLinkFor(personType: PersonType, id: string, slug: string): string {
  if (personType === "mayor") return `/compare/mayors?${buildCompareSearchParams([id]).toString()}`;
  return `/compare/members?${buildCompareSearchParams([slug]).toString()}`;
}

const PEOPLE_CSV_COLUMNS: CsvColumn<PersonSummary>[] = [
  { header: "種別", value: (p) => personTypeLabel(p.personType) },
  { header: "氏名", value: (p) => p.name },
  { header: "読み仮名", value: (p) => p.nameKana },
  { header: "現職・元職", value: (p) => (p.isCurrent ? "現職" : "元職") },
  { header: "会派", value: (p) => factionName(p.factionId) },
  { header: "在籍期間", value: (p) => p.tenureLabel },
  { header: "確認状況", value: (p) => archiveVerificationStatusLabel(p.verificationStatus) },
  { header: "元議員データ充足レベル", value: (p) => (p.dataTier ? FORMER_MEMBER_DATA_TIER_LABELS[p.dataTier] : "") },
  { header: "政策・議案等アーカイブ紐付け件数", value: (p) => p.relatedDocumentCount },
  { header: "一般質問（確認済み）件数", value: (p) => p.activityBreakdown.generalQuestionCount },
  { header: "議案賛否（個人別確認済み）件数", value: (p) => p.activityBreakdown.billVoteCount },
  { header: "委員会所属の確認", value: (p) => (p.activityBreakdown.committeeLinked ? "確認済み" : "未確認") },
  { header: "詳細ページURL", value: (p) => `${SITE_URL}/people/${p.slug}` },
];

export function PeoplePage() {
  const location = useLocation();
  const seo = getSeoForPath(location.pathname);
  usePageTitle(seo);
  const [searchParams, setSearchParams] = useSearchParams();

  // 静的ホスティング（Cloudflare Pages）はクエリ文字列を無視して同一ファイルを配信するため、
  // 本来は/people/?type=member等でアクセスされた場合もサーバー生成HTMLの中身は常に
  // 絞り込みなし版になってしまう。それでは検索エンジン・OGPプレビュー等JavaScriptを実行しない
  // 閲覧者に絞り込み後の内容（例：現職議員26名）が伝わらないため、type（現職／元議員／市長の
  // 種別）については、scripts/prerender.mjsが既知の値ごとにバリアントHTMLを事前生成し、
  // functions/people/[[slug]].tsがリクエストのtypeパラメータに応じて配信を出し分けている。
  // そのため、サーバー側で実際に処理されたtype値と、クライアント側でhydration時に
  // 読み取るtype値は常に一致し、hydrationの不整合は発生しない。
  // 一方、status・faction・yearはバリアントを持たない（組み合わせが膨大なため）。
  // これらをtypeと同様に即座に反映すると、サーバーHTML（常に絞り込みなし相当）と
  // 食い違いhydrationエラーになるため、マウント後（＝通常のクライアント側再描画）に
  // のみ反映する。
  // Phase240：以前はこのページ専用の hasMounted（useState + useEffect）で判定していたが、
  // 同じ目的の仕組みがサイト内に複数あると抜け漏れが起きるため、共通の useIsHydrated()
  // （src/hooks/useIsHydrated.ts）へ統一した。判定の意味・タイミングは従来と同じ。
  const hasMounted = useIsHydrated();

  const people = buildPersonIndex();

  // 既知のtype値（PERSON_TYPE_OPTIONS＝バリアントを事前生成済み）だけをそのまま使う。
  // 未指定・未知の値（例："type=bogus"）は、既定のバリアント（絞り込みなし）と一致するよう、
  // 常に「絞り込みなし」へ安全にフォールバックする（サーバー側が返すのも常にこの既定
  // バリアントであるため、クライアント側だけ異なる値で絞り込もうとする食い違いを防ぐ）。
  const rawTypeParam = searchParams.get("type");
  const typeFilter = rawTypeParam && (PERSON_TYPE_OPTIONS as readonly string[]).includes(rawTypeParam) ? rawTypeParam : "";
  const statusFilter = hasMounted ? (searchParams.get("status") ?? "") : "";
  const factionFilter = hasMounted ? (searchParams.get("faction") ?? "") : "";
  const yearFilter = hasMounted ? (searchParams.get("year") ?? "") : "";
  // Phase134：データ充足レベル（元議員限定）での絞り込み。type等と同様、hydration不整合を
  // 避けるためマウント後にのみ反映する。
  const dataTierFilter = hasMounted ? (searchParams.get("dataTier") ?? "") : "";

  const factionIds = [...new Set(members.map((m) => m.factionId))];
  // 在職年代（tenureYears）と選挙年代（electionYears）の両方を選択肢に含める（別概念だが、
  // 絞り込みの利便性のため一覧としては合算する。選挙年から在職期間を自動推定するものではない）。
  const yearOptions = [...new Set(people.flatMap((p) => [...p.tenureYears, ...p.electionYears]))].sort((a, b) => b - a);

  const filtered = people.filter((p) => {
    if (typeFilter && p.personType !== typeFilter) return false;
    if (statusFilter === "current" && !p.isCurrent) return false;
    if (statusFilter === "former" && p.isCurrent) return false;
    if (factionFilter && p.factionId !== factionFilter) return false;
    if (yearFilter && !p.tenureYears.includes(Number(yearFilter)) && !p.electionYears.includes(Number(yearFilter))) return false;
    if (dataTierFilter && p.dataTier !== dataTierFilter) return false;
    return true;
  });

  const updateParam = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, value);
    else next.delete(key);
    setSearchParams(next, { replace: true });
  };

  return (
    <div className="space-y-4 px-4 py-4 sm:px-6">
      {seo.jsonLd.map((entry) => (
        <JsonLd key={entry.id} id={entry.id} data={entry.data} />
      ))}
      <Breadcrumbs items={seo.breadcrumbs} />

      <div className="rounded-2xl bg-gradient-to-br from-primary-container to-surface-container-low p-5 shadow-e1 sm:p-6">
        <div className="flex items-center gap-2">
          <BriefcaseIcon className="h-6 w-6 shrink-0 text-on-primary-container" aria-hidden />
          <h1 className="text-xl font-semibold text-on-primary-container sm:text-2xl">人物から探す</h1>
        </div>
        <p className="mt-2 text-sm leading-relaxed text-on-primary-container/80">
          現職議員・元議員・市長を横断して、関連する政策・議案・条例・請願・陳情をまとめて確認できます。人物評価・順位付けは行っていません。
        </p>
      </div>

      <SectionCard title="絞り込み">
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-xs font-medium text-on-surface-variant">人物種別</span>
            <select
              className="min-h-[44px] max-w-full min-w-0 rounded-lg border border-outline-variant bg-surface px-3 py-2 text-sm text-on-surface"
              value={typeFilter}
              onChange={(e) => updateParam("type", e.target.value)}
            >
              <option value="">すべて</option>
              {PERSON_TYPE_OPTIONS.map((t) => (
                <option key={t} value={t}>
                  {personTypeLabel(t)}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-xs font-medium text-on-surface-variant">現職・元職</span>
            <select
              className="min-h-[44px] max-w-full min-w-0 rounded-lg border border-outline-variant bg-surface px-3 py-2 text-sm text-on-surface"
              value={statusFilter}
              onChange={(e) => updateParam("status", e.target.value)}
            >
              <option value="">すべて</option>
              <option value="current">現職</option>
              <option value="former">元職</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-xs font-medium text-on-surface-variant">会派</span>
            <select
              className="min-h-[44px] max-w-full min-w-0 rounded-lg border border-outline-variant bg-surface px-3 py-2 text-sm text-on-surface"
              value={factionFilter}
              onChange={(e) => updateParam("faction", e.target.value)}
            >
              <option value="">すべて</option>
              {factionIds.map((id) => (
                <option key={id} value={id}>
                  {factionName(id) ?? id}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-xs font-medium text-on-surface-variant">在職年代・選挙年代</span>
            <select
              className="min-h-[44px] max-w-full min-w-0 rounded-lg border border-outline-variant bg-surface px-3 py-2 text-sm text-on-surface"
              value={yearFilter}
              onChange={(e) => updateParam("year", e.target.value)}
            >
              <option value="">すべて</option>
              {yearOptions.map((y) => (
                <option key={y} value={y}>
                  {y}年
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-xs font-medium text-on-surface-variant">元議員の資料充足レベル</span>
            <select
              className="min-h-[44px] max-w-full min-w-0 rounded-lg border border-outline-variant bg-surface px-3 py-2 text-sm text-on-surface"
              value={dataTierFilter}
              onChange={(e) => updateParam("dataTier", e.target.value)}
            >
              <option value="">すべて</option>
              {(["A", "B", "C", "D"] as FormerMemberDataTier[]).map((t) => (
                <option key={t} value={t}>
                  {FORMER_MEMBER_DATA_TIER_LABELS[t]}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="mt-2 text-xs leading-relaxed text-on-surface-variant">
          「在職年代・選挙年代」は、公式資料で確認できた在職期間（在職年代）または選挙の当選年（選挙年代）のいずれかに一致する人物を表示します。選挙年から在職期間を自動的に推定してはいません（当選の翌年もそのまま在職していたとは限りません）。現職議員の在職年代は、在籍履歴データが未整備のため今年度のみを表示しています。
        </p>
        <p className="mt-1 text-xs leading-relaxed text-on-surface-variant">
          「元議員の資料充足レベル」は元議員のみに設定されます（現職議員・市長は対象外）。{FORMER_MEMBER_DATA_TIER_DISCLAIMER}
        </p>
      </SectionCard>

      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-on-surface-variant" aria-live="polite" aria-atomic="true">
          {filtered.length}件
        </p>
        <CsvDownloadButton
          filename="nobeoka-people.csv"
          rows={filtered}
          columns={PEOPLE_CSV_COLUMNS}
        />
      </div>

      <ul className="space-y-3">
        {filtered.map((p) => (
          <li key={p.slug}>
            <Link
              to={`/people/${p.slug}`}
              className={`block rounded-xl bg-surface-container-low p-4 shadow-e1 transition hover:bg-surface-container-high ${linkClass}`}
            >
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-semibold text-on-surface">{p.name}</p>
                <span className="rounded-full bg-surface-container-high px-2 py-0.5 text-xs text-on-surface-variant">
                  {personTypeLabel(p.personType)}
                </span>
                {p.dataTier && (
                  <span
                    className="rounded-full bg-tertiary-container px-2 py-0.5 text-xs font-medium text-on-tertiary-container"
                    title={FORMER_MEMBER_DATA_TIER_DESCRIPTIONS[p.dataTier]}
                  >
                    {FORMER_MEMBER_DATA_TIER_LABELS[p.dataTier]}
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-on-surface-variant">
                {p.tenureLabel}
                {p.factionId ? `／${factionName(p.factionId) ?? p.factionId}` : ""}
              </p>
              <p className="mt-2 text-xs text-on-surface-variant">
                政策・議案等アーカイブへの紐付け：{p.relatedDocumentCount}件
                {p.personType === "mayor" && !p.isCurrent && p.relatedDocumentCount === 0 && "（歴代市長の公約・関連議案データは未収集のため）"}
                ／確認状況：{archiveVerificationStatusLabel(p.verificationStatus)}
              </p>
              {p.relatedDocumentCount === 0 &&
                (() => {
                  const otherActivityCount =
                    p.activityBreakdown.generalQuestionCount +
                    p.activityBreakdown.billVoteCount +
                    p.activityBreakdown.electionCount +
                    (p.activityBreakdown.committeeLinked ? 1 : 0);
                  return (
                    <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-on-surface-variant">
                      <DataAvailabilityBadge status={otherActivityCount > 0 ? "not_collected" : "under_review"} />
                      <span>
                        {otherActivityCount > 0
                          ? `この人物自体の活動は他のページで確認できています（一般質問${p.activityBreakdown.generalQuestionCount}件・議案賛否${p.activityBreakdown.billVoteCount}件等）。政策・議案アーカイブへの個別の紐付けが未整備なだけで、「活動実績がない」という意味ではありません。`
                          : "本サイトでは、この人物についての活動記録をまだ確認できていません（未確認。活動が無かったという意味ではありません）。"}
                      </span>
                    </p>
                  );
                })()}
            </Link>
          </li>
        ))}
        {filtered.length === 0 && (
          <p className="rounded-xl bg-surface-container-low p-4 text-sm text-on-surface-variant">条件に一致する人物は見つかりませんでした。</p>
        )}
      </ul>

      <LastUpdated className="mt-4" />

      <div className="mt-4">
        <CorrectionRequestButton pageName="人物から探す" />
      </div>
    </div>
  );
}

export function PersonDetailPage() {
  const { slug } = useParams<{ slug: string }>();
  const location = useLocation();
  const seo = getSeoForPath(location.pathname);
  usePageTitle(seo);

  const parsed = slug ? parsePersonSlug(slug) : undefined;
  const people = buildPersonIndex();
  const person = parsed ? people.find((p) => p.slug === slug) : undefined;

  if (!parsed || !person) {
    return (
      <div className="space-y-4 px-4 py-4 sm:px-6">
        <BackLink to="/people" label="人物から探すに戻る" />
        <p className="mt-4 rounded-xl bg-surface-container-low p-8 text-center text-sm text-on-surface-variant">
          指定された人物情報は見つかりませんでした。
        </p>
      </div>
    );
  }

  const { personType, id } = parsed;
  const primaryDetailLink = primaryDetailLinkFor(personType, id);
  const policies = policiesForPerson(personType, id);
  const councilDocuments = councilDocumentsForPerson(id);
  const voteCount = voteCountForPerson(id);
  const mayorTerms = personType === "mayor" ? termsForMayor(archiveMayorTerms, id) : [];
  const relatedFiscalYears = [
    ...new Set([...policies.flatMap((p) => p.relatedFiscalYears ?? []), ...councilDocuments.flatMap((d) => d.relatedFiscalYears ?? [])]),
  ].sort((a, b) => b - a);

  return (
    <div className="space-y-4 px-4 py-4 sm:px-6">
      {seo.jsonLd.map((entry) => (
        <JsonLd key={entry.id} id={entry.id} data={entry.data} />
      ))}
      <Breadcrumbs items={seo.breadcrumbs} />
      <BackLink to="/people" label="人物から探すに戻る" />

      <section className="rounded-2xl bg-surface-container-low p-5 shadow-e1 sm:p-6">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-semibold text-on-surface sm:text-2xl">{person.name}</h1>
          <span className="rounded-full bg-primary-container px-2.5 py-0.5 text-xs font-semibold text-on-primary-container">
            {personTypeLabel(personType)}
          </span>
        </div>
        {person.nameKana && <p className="mt-1 text-sm text-on-surface-variant">{person.nameKana}</p>}
        <p className="mt-2 text-sm text-on-surface-variant">
          {person.tenureLabel}
          {person.factionId ? `／会派：${factionName(person.factionId) ?? person.factionId}` : ""}
        </p>
        <p className="mt-1 text-xs text-on-surface-variant">確認状況：{archiveVerificationStatusLabel(person.verificationStatus)}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link
            to={primaryDetailLink}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-full bg-primary px-4 py-2 text-sm font-medium text-on-primary transition hover:opacity-90 ${linkClass}`}
          >
            プロフィール・発言記録の詳細を見る
          </Link>
          <Link
            to={compareLinkFor(personType, id, person.slug)}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-full bg-surface-container-high px-4 py-2 text-sm font-medium text-on-surface transition hover:bg-surface-container-highest ${linkClass}`}
          >
            この人物を比較
          </Link>
          <Link
            to={
              personType === "mayor" && mayorTerms[0]
                ? `/timeline/${fiscalYearOfIsoDate(mayorTerms[0].termStart)}`
                : relatedFiscalYears[0] != null
                  ? `/timeline/${relatedFiscalYears[0]}`
                  : "/timeline"
            }
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-full bg-surface-container-high px-4 py-2 text-sm font-medium text-on-surface transition hover:bg-surface-container-highest ${linkClass}`}
          >
            年表で見る
          </Link>
        </div>
      </section>

      {personType === "mayor" && (
        <section className="rounded-xl bg-surface-container-low p-4 shadow-e1 sm:p-5">
          <h2 className="text-base font-semibold text-on-surface">任期</h2>
          {mayorTerms.length === 0 ? (
            <p className="mt-2 text-sm text-on-surface-variant">資料未確認</p>
          ) : (
            <ul className="mt-2 space-y-1 text-sm text-on-surface">
              {mayorTerms.map((t) => (
                <li key={t.id}>
                  第{t.termNumber ?? "?"}期：{t.termStart}〜{t.termEnd ?? "現在"}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section className="rounded-xl bg-surface-container-low p-4 shadow-e1 sm:p-5">
        <h2 className="text-base font-semibold text-on-surface">会派・委員会・役職履歴</h2>
        {personType === "member" ? (
          <p className="mt-2 text-sm text-on-surface-variant">
            現在の所属のみ確認できています（過去の異動履歴は未整備）：
            {factionName(person.factionId) ?? "会派情報確認中"}
            {(members.find((m) => m.id === id)?.committees ?? []).length > 0 &&
              `／${members.find((m) => m.id === id)?.committees.join("、")}`}
          </p>
        ) : (
          <p className="mt-2 text-sm text-on-surface-variant">資料未確認</p>
        )}
      </section>

      <section className="rounded-xl bg-surface-container-low p-4 shadow-e1 sm:p-5">
        <h2 className="text-base font-semibold text-on-surface">一般質問・議案賛否</h2>
        <p className="mt-2 text-sm text-on-surface-variant">
          議案の議員別賛否記録：{voteCount}件
          {voteCount > 0 && (
            <>
              （
              <Link to="/bills/votes" className={`text-primary underline ${linkClass}`}>
                議案ごとの賛否ページ
              </Link>
              で確認できます）
            </>
          )}
        </p>
        {(personType === "member" || personType === "former-member") && (
          <p className="mt-1 text-sm text-on-surface-variant">
            一般質問・答弁の詳細は
            <Link to={primaryDetailLink} className={`mx-1 text-primary underline ${linkClass}`}>
              プロフィールページ
            </Link>
            でご確認いただけます。選挙・任期・委員会所属・一般質問・議案への賛否を時系列でまとめた
            <Link to={primaryDetailLink} className={`mx-1 text-primary underline ${linkClass}`}>
              活動タイムライン
            </Link>
            も同じページで確認できます。
          </p>
        )}
      </section>

      <section className="rounded-xl bg-surface-container-low p-4 shadow-e1 sm:p-5">
        <h2 className="text-base font-semibold text-on-surface">政策</h2>
        {policies.length === 0 ? (
          <p className="mt-2 text-sm text-on-surface-variant">該当資料なし（確認できた政策の登録がありません）</p>
        ) : (
          <ul className="mt-2 space-y-2">
            {policies.map((p) => (
              <li key={p.id} className="rounded-lg border border-outline-variant p-3 text-sm">
                <Link to={`/policies/${p.slug}`} className={`text-primary underline ${linkClass}`}>
                  {p.title}
                </Link>
                <div className="mt-1 flex flex-wrap gap-1">
                  <span className="rounded-full bg-surface-container-high px-2 py-0.5 text-xs text-on-surface-variant">
                    {policyStatusLabel(p.status)}
                  </span>
                  {p.categoryIds.map((cid) => (
                    <span key={cid} className="rounded-full bg-primary-container px-2 py-0.5 text-xs text-on-primary-container">
                      {categoryLabel(archivePolicyCategories, cid)}
                    </span>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-xl bg-surface-container-low p-4 shadow-e1 sm:p-5">
        <h2 className="text-base font-semibold text-on-surface">条例・請願・陳情との関わり</h2>
        {councilDocuments.length === 0 ? (
          <p className="mt-2 text-sm text-on-surface-variant">該当資料なし（確認できた関連の登録がありません）</p>
        ) : (
          <ul className="mt-2 space-y-2">
            {councilDocuments.map((d) => {
              const basePath =
                d.documentType === "bill" ? "/bills" : d.documentType === "ordinance" ? "/ordinances" : d.documentType === "petition" ? "/petitions" : "/requests";
              return (
                <li key={d.id} className="rounded-lg border border-outline-variant p-3 text-sm">
                  <Link to={`${basePath}/${d.slug}`} className={`text-primary underline ${linkClass}`}>
                    {d.title}
                  </Link>
                  <p className="mt-1 text-xs text-on-surface-variant">
                    {documentTypeLabel(d.documentType)}
                    {d.result ? `／${documentResultLabel(d.result)}` : ""}
                  </p>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="rounded-xl bg-surface-container-low p-4 shadow-e1 sm:p-5">
        <h2 className="text-base font-semibold text-on-surface">関連する財政年度</h2>
        {relatedFiscalYears.length === 0 ? (
          <p className="mt-2 text-sm text-on-surface-variant">資料未確認</p>
        ) : (
          <ul className="mt-2 flex flex-wrap gap-1">
            {relatedFiscalYears.map((y) => (
              <li key={y}>
                <Link
                  to="/finance/budget"
                  className={`rounded-full bg-surface-container-high px-2 py-0.5 text-xs text-primary underline ${linkClass}`}
                >
                  {y}年度
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <p className="rounded-xl bg-surface-container-low p-3 text-xs leading-relaxed text-on-surface-variant">
        このページは、公式資料で確認できた範囲の情報のみを掲載しています。人物への評価・順位付け・点数化は行っていません。過去の所属・役職は、確認できた当時の情報のみを表示し、現在の所属を過去へ遡って適用していません。
      </p>

      <LastUpdated className="mt-4" />

      <div className="mt-4">
        <CorrectionRequestButton pageName={`${person.name}（人物）`} />
      </div>
    </div>
  );
}
