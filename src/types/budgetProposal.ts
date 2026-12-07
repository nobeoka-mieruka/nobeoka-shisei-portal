import type { BudgetAccountCategory, BudgetSource } from "./budgetRevision";

/**
 * 議会に提出されたが、まだ議決されていない予算案（2026-12-07新設、src/data/budgetProposals.json）。
 *
 * budgetRevisions.json（議決済みの予算の段階）とは別ファイルで持ち、当初予算→補正の連鎖・グラフ・
 * 財政ダッシュボードの数値には含めない。議決結果が公式資料（議案等審議結果）で確認できたら、
 * 議決済みの段階として budgetRevisions.json へ登録し、このファイルからは取り除く（TASK-217）。
 * 状態（管理者判断 2026-12-07 で TASK-227 の方針を見直し）：
 * - `planned`: 提出予定（公式資料で提出予定が示されたもの）
 * - `submitted`: 提出済み（議案として提出された。未議決）
 * - `underDeliberation`: 審議中（委員会付託・継続審査中等。未議決）
 * - `enacted`: 議決済み（原案可決。budgetRevisions.json に議決済みの段階として登録した後だけ使う）
 * - `amendedEnacted`: 修正可決（同上）
 * - `rejected`: 否決
 * - `withdrawn`: 撤回
 * 未議決（planned/submitted/underDeliberation）の案は、財政ダッシュボードの確定予算額・年度別推移・財政指標に含めない。
 */
export type BudgetProposalStatus =
  | "planned"
  | "submitted"
  | "underDeliberation"
  | "enacted"
  | "amendedEnacted"
  | "rejected"
  | "withdrawn";

/** 状態の表示名。 */
export const BUDGET_PROPOSAL_STATUS_LABELS_JA: Record<BudgetProposalStatus, string> = {
  planned: "提出予定",
  submitted: "提出済み・未議決",
  underDeliberation: "審議中・未議決",
  enacted: "議決済み（原案可決）",
  amendedEnacted: "修正可決",
  rejected: "否決",
  withdrawn: "撤回",
};

/** 未議決（財政の確定値に含めない）状態。 */
export const UNDECIDED_BUDGET_PROPOSAL_STATUSES: readonly BudgetProposalStatus[] = ["planned", "submitted", "underDeliberation"];

/** 会計ごとの補正予算案（金額は資料どおり千円単位）。 */
export interface BudgetProposalAccount {
  /** 会計名（budgetRevisions.json と同じ表記。例：国民健康保険特別会計）。 */
  accountName: string;
  accountCategory: BudgetAccountCategory;
  /** 資料に明記された議案番号（例：議案第56号）。 */
  billNumber: string;
  /** 補正前の額（千円）。資料の「補正前」欄どおり。 */
  beforeThousandYen: number;
  /** 補正額（千円）。資料の「△」（減額）は負の整数。 */
  supplementaryThousandYen: number;
  /** 補正後の額（千円）。資料の「補正後」欄どおり。 */
  afterThousandYen: number;
  /** 議案の提出日（予算書の議案本文末尾「令和○年○月○日提出」、ISO形式）。予算書が未掲載などで確認できなければnull。 */
  submittedDate: string | null;
  /** submittedDate の根拠（sources の添字）。submittedDate が null なら null。 */
  submittedDateSourceIndex: number | null;
  /** 金額の出典（sources の添字）。 */
  sourceIndex: number;
}

export interface BudgetProposal {
  /** `fy{年度}-{段階キー}-proposal`（例：fy2026-dec-1-proposal）。 */
  id: string;
  fiscalYear: number;
  /** councilSessions.json の id（提出された定例会）。 */
  sessionId: string;
  /** 資料の表記どおりの段階名（例：「12月補正」「12月補正（2次分）」）。 */
  label: string;
  /** 同じ定例会での提出順（1次＝1、2次分＝2）。 */
  round: number;
  status: BudgetProposalStatus;
  /** 未議決であることを最後に確認した日（議案等審議結果ページの確認日、ISO形式）。 */
  statusCheckedAt: string;
  /** 未議決であることの確認方法（確認したページと、その時点の掲載状況）。 */
  statusNote: string;
  accounts: BudgetProposalAccount[];
  /** 資料の「補正額合計」欄（全会計、千円）。 */
  totalSupplementaryThousandYen: number;
  sources: BudgetSource[];
  /** 資料の注記・前提（例：2次分の補正前の額は1次分の可決を前提にしている）。 */
  notes: string | null;
}
