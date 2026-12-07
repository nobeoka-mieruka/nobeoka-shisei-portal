import { Link } from "react-router-dom";
import { SectionCard } from "../SectionCard";
import { GlobeIcon } from "../icons";
import { formatJapaneseDate, toEraFiscalYearLabel } from "../../config/site";
import { TRUST_LEVEL_LABEL } from "../../lib/councilGlossary";
import { budgetListingDisplay } from "../../lib/budgetListingStatus";
import { isKnownBrokenSourceLink } from "../../lib/brokenSourceLinks";
import {
  budgetBill,
  budgetProposalsForYear,
  budgetRevisionsForYear,
  formatOkuFromThousand,
  formatThousandYen,
  fundingRows,
  memberVoteText,
  policyCategoryLabel,
  promiseLabel,
} from "../../lib/budgetRevisions";
import type { BudgetRevision, BudgetRevisionAccount, BudgetRevisionProject, BudgetSource } from "../../types/budgetRevision";
import { BUDGET_PROPOSAL_STATUS_LABELS_JA, type BudgetProposal } from "../../types/budgetProposal";

const linkClass =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

function pdfHref(source: BudgetSource): string {
  return `${source.url}#page=${source.pdfPage}`;
}

/** 補正額は増額「＋」・減額「△」（延岡市の資料と同じ記号）を付けて表示する。 */
function formatSupplementary(value: number): string {
  return value < 0 ? `△${formatThousandYen(-value)}` : `＋${formatThousandYen(value)}`;
}

function fundingText(funding: NonNullable<BudgetRevisionAccount["funding"]>): string {
  return fundingRows(funding)
    .map((f) => `${f.label} ${f.value.startsWith("-") ? `△${f.value.slice(1)}` : f.value}`)
    .join("／");
}

function SourceLink({ source, label }: { source: BudgetSource; label?: string }) {
  return (
    <a
      href={pdfHref(source)}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`${source.title}（PDF ${source.pdfPage}ページ）を新しいタブで開く`}
      className={`inline-flex min-h-11 items-center gap-1 text-primary underline ${linkClass}`}
    >
      <GlobeIcon className="h-3.5 w-3.5 shrink-0" />
      {label ?? source.title}（PDF {source.pdfPage}ページ）
    </a>
  );
}

function BillDecision({ billId, billNumber, submittedDate }: { billId: string; billNumber: string; submittedDate?: string | null }) {
  const bill = budgetBill(billId);
  return (
    <span>
      <Link to={`/bills/votes/${billId}`} className={`text-primary underline ${linkClass}`}>
        {billNumber}
      </Link>
      {bill?.result ? `：${bill.result}` : "：議決結果確認中"}
      {(submittedDate || bill?.votingDate) && (
        <span className="text-on-surface-variant">
          （{submittedDate ? `${formatJapaneseDate(submittedDate)}提出` : ""}
          {submittedDate && bill?.votingDate ? "→" : ""}
          {bill?.votingDate ? `${formatJapaneseDate(bill.votingDate)}議決` : ""}）
        </span>
      )}
    </span>
  );
}

/**
 * Phase265：特別会計・企業会計の予算の変化（会計ごと）。一般会計とは別会計のため、
 * 一般会計の予算額と合算した「総額」は表示しない。
 */
function OtherAccountsSection({ revisions, eraYear }: { revisions: BudgetRevision[]; eraYear: string }) {
  const order: string[] = [];
  const rows = new Map<string, { r: BudgetRevision; a: BudgetRevisionAccount }[]>();
  for (const r of revisions) {
    for (const a of r.accounts) {
      if (a.accountCategory === "一般会計") continue;
      if (!rows.has(a.accountName)) {
        rows.set(a.accountName, []);
        order.push(a.accountName);
      }
      rows.get(a.accountName)!.push({ r, a });
    }
  }
  if (order.length === 0) return null;
  return (
    <SectionCard title={`${eraYear} 特別会計・企業会計の予算（一般会計とは別会計）`}>
      <p className="mb-3 text-xs leading-relaxed text-on-surface-variant">
        単位：千円。国民健康保険・介護保険などの特別会計と、水道・下水道の企業会計は、一般会計とは別に予算を立てています。
        会計ごとに目的や財源が異なるため、一般会計と合算した「総額」は表示していません。一覧に無い段階は、その会計の補正が無かった段階です。
      </p>
      <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {order.map((name) => {
          const list = rows.get(name)!;
          const latest = list.at(-1)!;
          return (
            <li key={name} className="rounded-lg border border-outline-variant p-3">
              <p className="text-sm font-semibold text-on-surface">
                {name}
                <span className="ml-2 text-xs font-normal text-on-surface-variant">{list[0].a.accountCategory}</span>
              </p>
              <ol className="mt-2 space-y-1.5 text-sm">
                {list.map(({ r, a }) => (
                  <li key={r.id}>
                    <p className="text-xs font-semibold text-on-surface-variant">{r.label}</p>
                    <p className="text-on-surface">
                      {r.kind === "initial"
                        ? `当初予算額 ${formatThousandYen(a.afterThousandYen)}`
                        : `補正額 ${formatSupplementary(a.supplementaryThousandYen ?? 0)} → 補正後 ${formatThousandYen(a.afterThousandYen)}`}
                    </p>
                    <p className="text-xs text-on-surface-variant">
                      <BillDecision billId={a.billId} billNumber={a.billNumber} submittedDate={a.submittedDate} />
                    </p>
                    {a.note && <p className="text-xs leading-relaxed text-on-surface-variant">{a.note}</p>}
                  </li>
                ))}
              </ol>
              <p className="mt-2 text-xs text-on-surface-variant">
                {latest.r.kind === "initial" ? "現在の予算額（当初予算のまま）" : `現在の予算額（${latest.r.label}後）`}：
                <span className="font-semibold text-on-surface">{formatThousandYen(latest.a.afterThousandYen)}</span>
              </p>
            </li>
          );
        })}
      </ul>
    </SectionCard>
  );
}

/**
 * 議会に提出済み・未議決の補正予算案（budgetProposals.json）。議決済みの予算とは別のカードにし、
 * 「予算の変化」「現在の予算額」には含めない。議決結果は議案等審議結果で確認できてから議決済みとして登録する。
 */
function ProposalsSection({ proposals: allProposals, eraYear }: { proposals: BudgetProposal[]; eraYear: string }) {
  // 議決済み・修正可決の案は議決済みの予算（上の各カード）に登録済みのため、ここでは重ねて表示しない。
  const proposals = allProposals.filter((p) => p.status !== "enacted" && p.status !== "amendedEnacted");
  if (proposals.length === 0) return null;
  return (
    <SectionCard title={`${eraYear} 議会に提出された補正予算案（議決済みの予算とは別枠）`}>
      <p className="mb-3 text-xs leading-relaxed text-on-surface-variant">
        単位：千円。ここに掲載している補正予算は、市長が議会に提出した（または提出予定の）「案」です。状態（提出予定・提出済み・審議中・否決・撤回）を各案に表示しています。
        そのため、上の「一般会計予算の変化」や「現在の予算額」には含めていません。議決結果が議会の公表資料で確認できた後、議決済みの予算として掲載します。
      </p>
      <ul className="space-y-3">
        {proposals.map((p) => (
          <li key={p.id} className="rounded-lg border border-outline-variant p-3">
            <p className="text-sm font-semibold text-on-surface">
              {p.label}
              <span className="ml-2 text-xs font-normal text-on-surface-variant">状態：{BUDGET_PROPOSAL_STATUS_LABELS_JA[p.status]}（{formatJapaneseDate(p.statusCheckedAt)}確認）</span>
            </p>
            <ul className="mt-2 grid grid-cols-1 gap-2 md:grid-cols-2">
              {p.accounts.map((a) => (
                <li key={a.billNumber} className="text-sm">
                  <p className="text-xs font-semibold text-on-surface-variant">
                    {a.accountName}（{a.accountCategory}）・{a.billNumber}
                    {a.submittedDate ? `（${formatJapaneseDate(a.submittedDate)}提出）` : "（提出日は予算書の掲載待ち）"}
                  </p>
                  <p className="break-words text-on-surface">
                    補正前 {formatThousandYen(a.beforeThousandYen)}／補正額 {formatSupplementary(a.supplementaryThousandYen)}／補正後（案） {formatThousandYen(a.afterThousandYen)}
                  </p>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-on-surface-variant">
              全会計の補正額合計（案）：<span className="font-semibold text-on-surface">{formatSupplementary(p.totalSupplementaryThousandYen)}</span>
            </p>
            {p.notes && <p className="mt-1 break-words text-xs leading-relaxed text-on-surface-variant">{p.notes}</p>}
            <p className="mt-1 text-xs text-on-surface-variant">
              出典：
              <SourceLink source={p.sources[0]} />
            </p>
          </li>
        ))}
      </ul>
    </SectionCard>
  );
}

function generalAccount(r: BudgetRevision): BudgetRevisionAccount | undefined {
  return r.accounts.find((a) => a.accountName === "一般会計");
}

/** 年度内の予算の変化（当初予算→各補正→現在の予算額）。 */
function RevisionTimeline({ revisions }: { revisions: BudgetRevision[] }) {
  const general = revisions
    .map((r) => ({ r, a: generalAccount(r) }))
    .filter((x): x is { r: BudgetRevision; a: BudgetRevisionAccount } => Boolean(x.a));
  const initial = general.find((x) => x.r.kind === "initial");
  const latest = general.at(-1);
  return (
    <>
      {initial && latest && latest.r.kind === "supplementary" && (
        <div className="mb-3 rounded-lg bg-surface-container-high p-3 text-sm" aria-label="当初予算と現在の予算額の違い">
          <p className="text-xs text-on-surface-variant">当初予算（年度当初に決まった額）</p>
          <p className="font-semibold text-on-surface">
            {formatThousandYen(initial.a.afterThousandYen)}（{formatOkuFromThousand(initial.a.afterThousandYen)}）
          </p>
          <p className="my-1 text-xs text-on-surface-variant" aria-hidden="true">
            ↓ {general.length - 1}回の補正（累計 {formatSupplementary(latest.a.afterThousandYen - initial.a.afterThousandYen)}、当サイトが各段階の数値から計算）
          </p>
          <p className="text-xs text-on-surface-variant">{latest.r.label}後の予算額（現在の予算額）</p>
          <p className="font-semibold text-on-surface">
            {formatThousandYen(latest.a.afterThousandYen)}（{formatOkuFromThousand(latest.a.afterThousandYen)}）
          </p>
          <p className="sr-only">
            当初予算から{general.length - 1}回の補正を経て現在の予算額になりました。補正額の累計は
            {formatThousandYen(latest.a.afterThousandYen - initial.a.afterThousandYen)}です。
          </p>
        </div>
      )}
      <ol className="space-y-2">
        {general.map(({ r, a }) => (
          <li key={r.id} id={`budget-revision-${r.id}`} className="rounded-lg border border-outline-variant p-3">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <p className="text-sm font-semibold text-on-surface">{r.label}</p>
              <p className="text-xs text-on-surface-variant">
                <BillDecision billId={a.billId} billNumber={a.billNumber} submittedDate={a.submittedDate} />
              </p>
            </div>
            <dl className="mt-1.5 grid grid-cols-1 gap-x-4 gap-y-0.5 text-sm sm:grid-cols-2">
              {r.kind === "initial" ? (
                <div className="flex flex-wrap gap-x-2">
                  <dt className="text-on-surface-variant">当初予算額</dt>
                  <dd className="font-semibold text-on-surface">{formatThousandYen(a.afterThousandYen)}</dd>
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap gap-x-2">
                    <dt className="text-on-surface-variant">今回の補正額</dt>
                    <dd className="font-semibold text-on-surface">{formatSupplementary(a.supplementaryThousandYen ?? 0)}</dd>
                  </div>
                  <div className="flex flex-wrap gap-x-2">
                    <dt className="text-on-surface-variant">補正後の予算額</dt>
                    <dd className="text-on-surface">
                      {formatThousandYen(a.afterThousandYen)}（{formatOkuFromThousand(a.afterThousandYen)}）
                    </dd>
                  </div>
                </>
              )}
              {a.funding && (
                <div className="flex flex-wrap gap-x-2 sm:col-span-2">
                  <dt className="text-on-surface-variant">財源</dt>
                  <dd className="text-xs leading-relaxed text-on-surface">{fundingText(a.funding)}</dd>
                </div>
              )}
            </dl>
            <p className="mt-1 flex flex-wrap gap-x-4 text-xs">
              <SourceLink source={r.sources[a.sourceIndex]} label={`原文を見る（${r.sources[a.sourceIndex].sourceType}）`} />
              {r.projects.length > 0 ? (
                <a href={`#budget-projects-${r.id}`} className={`inline-flex min-h-11 items-center text-primary underline ${linkClass}`}>
                  主な事業（{r.projects.length}件）を見る
                </a>
              ) : (
                <span className="inline-flex min-h-11 items-center text-on-surface-variant">事業内訳は未登録</span>
              )}
            </p>
          </li>
        ))}
      </ol>
    </>
  );
}

function ProjectCard({ p, revision, account }: { p: BudgetRevisionProject; revision: BudgetRevision; account: BudgetRevisionAccount }) {
  const source = revision.sources[p.sourceIndex];
  const related = p.relatedProjectIds
    .map((id) => revision.projects.find((x) => x.id === id))
    .filter((x): x is BudgetRevisionProject => Boolean(x));
  return (
    <li id={`budget-project-${p.id}`} className="rounded-lg border border-outline-variant p-3">
      <p className="text-sm font-semibold text-on-surface">
        {p.name}
        {p.isNew && (
          <span className="ml-2 inline-block rounded bg-primary-container px-1.5 py-0.5 text-xs font-medium text-on-primary-container">
            新規事業
          </span>
        )}
      </p>
      <p className="mt-0.5 text-xs text-on-surface-variant">
        担当：{p.department}／{p.accountName}
      </p>
      {p.policyCategoryIds.length > 0 && (
        <ul className="mt-1.5 flex flex-wrap gap-1.5" aria-label="分野">
          {p.policyCategoryIds.map((c) => (
            <li key={c} className="rounded-full bg-surface-container-high px-2 py-0.5 text-xs text-on-surface-variant">
              {policyCategoryLabel(c)}
            </li>
          ))}
        </ul>
      )}
      <dl className="mt-2 space-y-2 text-sm">
        <div>
          <dt className="text-xs font-semibold text-on-surface-variant">何のためのお金？</dt>
          <dd className="leading-relaxed text-on-surface">{p.purpose}</dd>
        </div>
        <div>
          <dt className="text-xs font-semibold text-on-surface-variant">誰が対象？（対象者・対象施設）</dt>
          <dd className="leading-relaxed text-on-surface">{p.targets ?? "資料に対象者・対象施設の記載はありません"}</dd>
        </div>
        {p.schedule && (
          <div>
            <dt className="text-xs font-semibold text-on-surface-variant">いつ行う？</dt>
            <dd className="leading-relaxed text-on-surface">{p.schedule}</dd>
          </div>
        )}
        <div>
          <dt className="text-xs font-semibold text-on-surface-variant">いくら？</dt>
          <dd className="text-on-surface">
            補正額 <span className="font-semibold">{formatThousandYen(p.supplementaryThousandYen)}</span>
            {p.beforeThousandYen > 0 && (
              <span className="text-xs text-on-surface-variant">
                （補正前 {formatThousandYen(p.beforeThousandYen)} → 補正後 {formatThousandYen(p.afterThousandYen)}）
              </span>
            )}
            <span className="mt-0.5 block text-xs text-on-surface-variant">財源：{fundingText(p.funding)}</span>
            {p.breakdown.length > 0 && (
              <details className="mt-1 text-xs text-on-surface-variant">
                <summary className={`inline-flex min-h-11 cursor-pointer items-center text-primary underline ${linkClass}`}>
                  内訳を見る（{p.breakdown.length}件）
                </summary>
                <ul className="mt-1 space-y-0.5">
                  {p.breakdown.map((b) => (
                    <li key={b.label} className="flex flex-wrap justify-between gap-x-3">
                      <span>{b.label}</span>
                      <span className="font-medium text-on-surface">
                        {b.thousandYen < 0 ? `△${formatThousandYen(-b.thousandYen)}` : formatThousandYen(b.thousandYen)}
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </dd>
        </div>
        <div>
          <dt className="text-xs font-semibold text-on-surface-variant">いつ決まった？・議会では？</dt>
          <dd className="text-on-surface">
            <BillDecision billId={account.billId} billNumber={account.billNumber} submittedDate={account.submittedDate} />
          </dd>
        </div>
        {related.length > 0 && (
          <div>
            <dt className="text-xs font-semibold text-on-surface-variant">資料に記載された関連事業</dt>
            <dd className="text-xs">
              {related.map((r) => (
                <a key={r.id} href={`#budget-project-${r.id}`} className={`mr-2 inline-flex min-h-11 items-center text-primary underline ${linkClass}`}>
                  {r.name}
                </a>
              ))}
            </dd>
          </div>
        )}
        <div>
          <dt className="text-xs font-semibold text-on-surface-variant">関連する公約・政策</dt>
          <dd className="text-xs leading-relaxed text-on-surface">
            {p.relatedPromiseIds.length > 0 ? (
              // Phase274：どの公約かが分かるように公約名を出す。タップ領域も他のリンクに合わせる。
              p.relatedPromiseIds.map((id) => (
                <Link
                  key={id}
                  to={`/mayor/policy-progress/${id}`}
                  className={`mr-2 inline-flex min-h-11 items-center text-primary underline ${linkClass}`}
                >
                  {promiseLabel(id)}
                </Link>
              ))
            ) : (
              "公式資料で関連が明記されたものはありません（内容が似ているだけでは関連付けていません）"
            )}
          </dd>
        </div>
      </dl>
      <p className="mt-1 text-xs">
        <SourceLink source={source} label="原文を見る（延岡市 概要書）" />
      </p>
    </li>
  );
}

/** 1つの補正段階の事業一覧（「9月補正」と「9月補正（2次分）」を別のカードにし、見出しで区別する）。 */
function RevisionProjects({ revision, collapsed }: { revision: BudgetRevision; collapsed: boolean }) {
  const account = generalAccount(revision) ?? revision.accounts[0];
  const bill = budgetBill(account.billId);
  const groups = [...new Set(revision.projects.map((p) => p.group))];
  // 事業一覧が補正額の一部しか示さない場合の注記（会計区分ごと。区分をまたいで合算しない）。
  // 折りたたみの外に常に表示する（補正額の読み違いを防ぐため）。
  const coverageNote =
    revision.projectCoverage === "listedOnly" ? (
      <div className="mb-3 rounded-lg border border-outline-variant p-3 text-xs leading-relaxed text-on-surface-variant">
        <p>延岡市の概要書は、この補正のうち主な事業（概要掲載事業）だけを掲載しています。</p>
        <ul className="mt-1 space-y-0.5">
          {revision.listedProjectTotals.map((t) => {
            const accountTotal = revision.accounts
              .filter((a) => a.accountCategory === t.accountCategory)
              .reduce((s, a) => s + (a.supplementaryThousandYen ?? 0), 0);
            return (
              <li key={t.accountCategory}>
                {t.accountCategory}：補正額 {formatThousandYen(accountTotal)} のうち掲載事業 {formatThousandYen(t.supplementaryThousandYen)}
                （差 {formatThousandYen(accountTotal - t.supplementaryThousandYen)} は事業別の内訳の記載なし）
              </li>
            );
          })}
        </ul>
      </div>
    ) : null;

  const body = (
    <>
      {groups.map((group) => {
        const projects = revision.projects.filter((p) => p.group === group);
        const total = revision.projectGroupTotals.find((g) => g.group === group);
        return (
          <div key={group} className="mb-4 last:mb-0">
            <h3 className="text-sm font-semibold text-on-surface">
              {group}
              {total && <span className="ml-2 text-xs font-normal text-on-surface-variant">合計 {formatThousandYen(total.supplementaryThousandYen)}</span>}
            </h3>
            <ul className="mt-2 grid grid-cols-1 gap-3 md:grid-cols-2">
              {projects.map((p) => {
                const projectAccount = revision.accounts.find((a) => a.accountName === p.accountName) ?? account;
                return <ProjectCard key={p.id} p={p} revision={revision} account={projectAccount} />;
              })}
            </ul>
          </div>
        );
      })}
    </>
  );

  return (
    <SectionCard title={`${revision.label}予算の事業（${account.billNumber}）`}>
      <div id={`budget-projects-${revision.id}`} className="mb-3 rounded-lg bg-surface-container-high p-3 text-sm">
        <dl className="space-y-1">
          <div className="flex flex-wrap gap-x-2">
            <dt className="text-on-surface-variant">補正額（{account.accountName}）</dt>
            <dd className="font-semibold text-on-surface">{formatThousandYen(account.supplementaryThousandYen ?? 0)}</dd>
          </div>
          {account.funding && (
            <div className="flex flex-wrap gap-x-2">
              <dt className="text-on-surface-variant">財源</dt>
              <dd className="text-on-surface">{fundingText(account.funding)}</dd>
            </div>
          )}
          {account.funding?.combinedContentNote && (
            <div>
              <dt className="sr-only">財源の内容</dt>
              <dd className="text-xs leading-relaxed text-on-surface-variant">{account.funding.combinedContentNote}</dd>
            </div>
          )}
          <div className="flex flex-wrap gap-x-2">
            <dt className="text-on-surface-variant">議案・議決</dt>
            <dd className="text-on-surface">
              <BillDecision billId={account.billId} billNumber={account.billNumber} submittedDate={account.submittedDate} />
              {bill?.session ? `（${bill.session}）` : ""}
            </dd>
          </div>
          <div>
            <dt className="text-on-surface-variant">議員ごとの賛否</dt>
            <dd className="text-xs leading-relaxed text-on-surface">{memberVoteText(bill)}</dd>
          </div>
        </dl>
      </div>

      {coverageNote}
      {collapsed ? (
        <details>
          <summary className={`inline-flex min-h-11 cursor-pointer items-center text-sm font-medium text-primary underline ${linkClass}`}>
            {revision.label}の主な事業（{revision.projects.length}件）を表示
          </summary>
          <div className="mt-2">{body}</div>
        </details>
      ) : (
        body
      )}

      <div className="mt-3 border-t border-outline-variant pt-2 text-xs text-on-surface-variant">
        <SourceLink source={revision.sources[0]} />
        <p className="mt-1">
          公表機関：延岡市
          {revision.sources[0].documentDate && `／資料の作成日：${formatJapaneseDate(revision.sources[0].documentDate)}`}
          ／当サイト確認日：{formatJapaneseDate(revision.sources[0].retrievedAt)}
          {revision.sources[0].lastCheckedAt && `／公式サイトでの閲覧確認日：${formatJapaneseDate(revision.sources[0].lastCheckedAt)}`}
          ／資料区分：延岡市公式（{TRUST_LEVEL_LABEL[revision.sources[0].trustLevel] ?? revision.sources[0].trustLevel}）
        </p>
      </div>
    </SectionCard>
  );
}

/**
 * Phase261・264：当初予算・補正予算の段階別データと、補正予算の事業を「予算→事業→議案→議決」の順で表示する。
 * 金額は資料どおり千円単位（財政ページの既存表記）。議決結果・議員別賛否は議案データから引く。
 * 事業を登録した段階ごとに別カードにし（新しい段階を先頭）、古い段階の事業一覧は折りたたむ。
 */
export function BudgetRevisionsSection({ fiscalYear }: { fiscalYear: number }) {
  const revisions = budgetRevisionsForYear(fiscalYear);
  if (revisions.length === 0) return null;
  const eraYear = toEraFiscalYearLabel(fiscalYear);
  const withProjects = revisions.filter((r) => r.projects.length > 0).reverse();
  // TASK-227：掲載ページが公式サイト上で閲覧できない場合はリンクにせず、文字で状態と確認日を示す（データ・URLは保持）。
  const listing = budgetListingDisplay(revisions[0].listingPageStatus, isKnownBrokenSourceLink(revisions[0].listingPageUrl));

  return (
    <>
      <SectionCard title={`${eraYear} 一般会計予算の変化（当初予算→補正予算）`}>
        <p className="mb-3 text-xs leading-relaxed text-on-surface-variant">
          単位：千円。「当初予算」「今回の補正額」「補正後の予算額」は別々の数値です。各段階の議案と議決結果は、延岡市議会の議案データにリンクしています。
          特別会計・企業会計の補正は一般会計に含めていません。
        </p>
        <RevisionTimeline revisions={revisions} />
        <p className="mt-2 text-xs leading-relaxed text-on-surface-variant">
          資料の掲載ページ：
          {listing.linkable ? (
            <a
              href={revisions[0].listingPageUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`延岡市「${eraYear}予算」（外部サイトが新しいタブで開きます）`}
              className={`inline-flex min-h-11 items-center text-primary underline ${linkClass}`}
            >
              延岡市「{eraYear}予算」
            </a>
          ) : (
            <span>延岡市「{eraYear}予算」</span>
          )}
          {listing.statusText && <span className="break-words">{listing.statusText}</span>}
        </p>
      </SectionCard>

      <ProposalsSection proposals={budgetProposalsForYear(fiscalYear)} eraYear={eraYear} />

      <OtherAccountsSection revisions={revisions} eraYear={eraYear} />

      {withProjects.map((r, i) => (
        <RevisionProjects key={r.id} revision={r} collapsed={i > 0} />
      ))}
    </>
  );
}
