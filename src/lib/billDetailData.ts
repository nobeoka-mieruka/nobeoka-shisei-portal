/**
 * TASK-272：議案詳細（/bills/votes/:id）の会期別データ。ビルド時に `virtual:bill-detail:<sessionId>` として出力する。
 *
 * 以前は議案詳細ページが議案データ全体（billVotes.json 約3.3MB）・会期（約0.3MB）・一般質問（約0.2MB）・
 * 市長公約（約0.08MB）をすべて読み込んでいた。ページに必要なのは「同じ会期の議案」と、その議案の関連情報だけなので、
 * 会期ごとに必要な分を前もって計算して分ける（44会期、1会期あたり最大約0.13MB）。表示する値は分割前と同じ導出。
 *
 * このファイルはビルド時（vite.config.ts の buildTimeModulePlugin）だけで実行し、ブラウザ向けのJSには入らない。
 */
import billVotesData from "../data/billVotes.json";
import generalQuestionsData from "../data/generalQuestions.json";
import mayorPromisesData from "../data/mayorPromises.json";
import councilSessionsData from "../data/councilSessions.json";
import type { BillVoteItem, CouncilSession, GeneralQuestionItem, MayorPromisesData } from "../types";
import type { RelatedRecordLink } from "../components/RelatedRecords";
import { publicBills } from "./billVotes";
import { relatedLinksForBill } from "./relatedRecords";
import { getSeoForPath } from "./seoDetail";
import type { SeoResult } from "./seo";

export interface CouncilDocumentLink {
  /** PDFを開くURL。sourcePageが分かる場合は #page=N を付与する（対応ブラウザでは該当ページへ直接移動する）。 */
  url: string;
  /** 延岡市議会公式サイト上のURL（storageTypeがlocalの場合のみ、urlとは別に案内する）。 */
  officialUrl?: string;
  title: string;
  sessionId: string;
  sessionTitle: string;
  sourcePage?: number;
}

export interface BillDetailExtras {
  councilDocumentLink: CouncilDocumentLink | null;
  relatedQuestions: Pick<GeneralQuestionItem, "id" | "title" | "memberName">[];
  relatedPromises: { id: string; promiseText: string }[];
  relatedBills: Pick<BillVoteItem, "id" | "billNumber" | "billTitle" | "session">[];
  relatedLinks: RelatedRecordLink[];
  /** seoDetail の getSeoForPath(`/bills/votes/${id}`) の結果（プリレンダリングと同じ導出） */
  seo: SeoResult;
}

export interface BillDetailSession {
  /** この会期の公開議案（billVotes.json の並び順） */
  bills: BillVoteItem[];
  extras: Record<string, BillDetailExtras>;
}

const billVotes = publicBills(billVotesData as BillVoteItem[]);
const generalQuestions = generalQuestionsData as GeneralQuestionItem[];
const councilSessions = councilSessionsData as CouncilSession[];
const mayorPromises = (mayorPromisesData as MayorPromisesData).promises;

/** 議案IDから会期IDを求める（例：2023-03-gian-108 → 2023-03）。ページ側にも同じ式がある（データを読み込まないため）。 */
export function sessionKeyOfBill(id: string): string {
  return id.replace(/-(gian|ketsugi|ikensho|seigan|chinjo)-\d+$/, "");
}

export function billDetailSessionIds(): string[] {
  return [...new Set(billVotes.map((b) => sessionKeyOfBill(b.id)))];
}

/** 議案データのsessionId/sourceDocumentIdから、対応する定例会資料PDFへのリンクを解決する（確認できた場合のみ）。 */
function resolveCouncilDocumentLink(bill: BillVoteItem): CouncilDocumentLink | null {
  if (!bill.sessionId) return null;
  const session = councilSessions.find((s) => s.id === bill.sessionId);
  if (!session) return null;
  const doc = bill.sourceDocumentId
    ? session.documents.find((d) => d.id === bill.sourceDocumentId)
    : session.documents.find((d) => d.category === "results");
  const isLocal = doc?.storageType === "local";
  const baseUrl = (isLocal ? doc.filePath : doc?.sourceUrl) ?? bill.sourceFilePath;
  if (!baseUrl) return null;
  const sourcePage = bill.sourcePage;
  // ブラウザによってはPDFの#page=フラグメントに対応していないため、画面上にも該当ページ数を文字で併記する。
  const url = sourcePage != null ? `${baseUrl}#page=${sourcePage}` : baseUrl;
  const out: CouncilDocumentLink = { url, title: doc?.title ?? "議案等審議結果", sessionId: session.id, sessionTitle: session.title };
  if (isLocal && doc?.sourceUrl) out.officialUrl = doc.sourceUrl;
  if (sourcePage != null) out.sourcePage = sourcePage;
  return out;
}

function promiseLabel(pid: string): string {
  const p = mayorPromises.find((x) => x.id === pid);
  return p ? `公約${p.id}「${p.promiseText.length > 30 ? `${p.promiseText.slice(0, 30)}…` : p.promiseText}」` : `公約${pid}`;
}

export function buildBillDetailSession(sessionKey: string): BillDetailSession {
  const bills = billVotes.filter((b) => sessionKeyOfBill(b.id) === sessionKey);
  const extras: Record<string, BillDetailExtras> = {};
  for (const bill of bills) {
    extras[bill.id] = {
      councilDocumentLink: resolveCouncilDocumentLink(bill),
      relatedQuestions: (bill.relatedQuestionIds ?? [])
        .map((qId) => generalQuestions.find((q) => q.id === qId))
        .filter((q): q is GeneralQuestionItem => !!q)
        .map((q) => ({ id: q.id, title: q.title, memberName: q.memberName })),
      relatedPromises: (bill.relatedMayorPromiseIds ?? [])
        .map((pId) => mayorPromises.find((p) => p.id === pId))
        .filter((p): p is (typeof mayorPromises)[number] => !!p)
        .map((p) => ({ id: p.id, promiseText: p.promiseText })),
      relatedBills: (bill.relatedBillIds ?? [])
        .map((id) => billVotes.find((b) => b.id === id))
        .filter((b): b is BillVoteItem => !!b)
        .map((b) => ({ id: b.id, billNumber: b.billNumber, billTitle: b.billTitle, session: b.session })),
      relatedLinks: relatedLinksForBill(bill.id, promiseLabel),
      seo: getSeoForPath(`/bills/votes/${bill.id}`),
    };
  }
  return { bills, extras };
}
