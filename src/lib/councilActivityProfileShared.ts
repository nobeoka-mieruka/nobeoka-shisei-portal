/**
 * 議会活動プロフィール（councilActivityProfile.ts）のうち、データを読み込まない型・表示用定数・判定関数。
 *
 * Phase303（議員詳細ページ高速化）：図の描画コンポーネント（CouncilActivityProfileChart）が
 * councilActivityProfile.ts を直接importすると、算定にだけ使う memberSpeechAnalysis.json 等の
 * データまでブラウザへ送られるため、表示に必要な部分だけをこのファイルへ分けた。
 * 内容は councilActivityProfile.ts から移しただけで変更していない（同ファイルから従来どおり再exportする）。
 */

/**
 * 軸の状態。既存の語彙（evidenceAvailability / councilActivityRecord）と
 * 同じ意味の区分を使い、新しい同義コードを増やさない。
 */
export type AxisStatus =
  /** 一次資料から個人単位で算定できた。 */
  | "CONFIRMED"
  /** 算定できるが、対象が一部の議員に限られる等の条件付き。指標としては数値を出さない。 */
  | "CONDITIONAL"
  /** 記録は公開されているが、誰の行為かが分かる形で記載されていない。 */
  | "NOT_INDIVIDUALLY_ATTRIBUTABLE"
  /** 資料は公開されているが、当サイトがまだ取り込んでいない。 */
  | "NOT_ACQUIRED"
  /** 公式資料そのものがまだ公表されていない。 */
  | "SOURCE_NOT_PUBLISHED"
  /** 複数の公開資料の経路を調べたが確認できなかった。存在しないと断定しない。 */
  | "RESEARCH_EXHAUSTED"
  /** 制度上その議員に当てはまらない。 */
  | "NOT_APPLICABLE";

/** 市民向けの短い状態ラベル。内部コードと表示文言は分離する。 */
export const AXIS_STATUS_LABELS_JA: Record<AxisStatus, string> = {
  CONFIRMED: "算定済み",
  CONDITIONAL: "割合にしていません（記録は一覧で表示）",
  NOT_INDIVIDUALLY_ATTRIBUTABLE: "個人単位で確認不可",
  NOT_ACQUIRED: "未確認（一次資料を取り込めていません）",
  SOURCE_NOT_PUBLISHED: "未公開（公式資料が公表されていません）",
  RESEARCH_EXHAUSTED: "未確認（調べましたが確認できていません）",
  NOT_APPLICABLE: "対象外",
};

/**
 * 図と凡例に使う記号。色だけで状態を区別しないよう、状態ごとに別の記号にする。
 * 0（確認した結果0件）と、数値を出せない5つの状態は、それぞれ別の記号で示す。
 */
export const AXIS_STATUS_SYMBOLS: Record<AxisStatus, string> = {
  CONFIRMED: "●",
  CONDITIONAL: "◇",
  NOT_INDIVIDUALLY_ATTRIBUTABLE: "―",
  NOT_ACQUIRED: "△",
  SOURCE_NOT_PUBLISHED: "□",
  RESEARCH_EXHAUSTED: "△",
  NOT_APPLICABLE: "▽",
};

/** 確認した結果0件だった軸の記号。 */
export const AXIS_ZERO_SYMBOL = "○";

export interface AxisSourceRef {
  label: string;
  url?: string;
}

/** 数値を出せる軸が持つ、再計算のための内訳。 */
export interface AxisMeasurement {
  numeratorLabel: string;
  numerator: number;
  denominatorLabel: string;
  denominator: number;
  rateLabel: string;
  /** 0〜100の割合。点数ではない。 */
  rate: number;
  /** 図の半径に使う0〜1。利用者へ数値としては見せない。 */
  ratio: number;
}

export interface CouncilActivityAxis {
  key: string;
  /** 条例に沿った並び順（1〜7）。 */
  order: number;
  /**
   * 画面に出す軸名。条例上の役割そのものではなく、実際に観測している活動に近い名前にする。
   * 「市政運営の監視・評価」のような大きな概念を軸名にすると、
   * その役割全体を数値化しているように誤解されるため。
   */
  label: string;
  /** 図の頂点に置く短い名前（スマホで切れないように）。 */
  shortLabel: string;
  /** 条例が定めている役割。 */
  roleInOrdinance: string;
  /** 今回その役割に関連して観測している活動。 */
  observedActivity: string;
  /** 割合の上限（100%）の意味。満点・優秀という意味ではない。 */
  upperBoundMeaning: string;
  status: AxisStatus;
  /** なぜその状態なのか。活動が無いという意味ではないことを含めて書く。 */
  reason: string;
  measurement: AxisMeasurement | null;
  ordinanceBasis: string;
  /** 何を測っているか。 */
  measures: string;
  /** 何を測っていないか。 */
  doesNotMeasure: string;
  dataUsed: string;
  targetPeriodLabel: string;
  /** 欠損条件。 */
  missingRule: string;
  /** 対象外条件。 */
  notApplicableRule: string;
  sourceRefs: AxisSourceRef[];
  /** 個人帰属可能性。 */
  individualAttribution: string;
  /** 更新方法。 */
  updateRule: string;
  /** 分子として何を数えるか（数値を出さない軸は、その理由）。 */
  numeratorRule: string;
  /** 分母として何を数えるか（数値を出さない軸は、その理由）。 */
  denominatorRule: string;
  /**
   * 最終確認日。この軸に使う一次資料を取り込み、または原文と照合した日（データファイルの記録日）。
   * 記録が無ければ null（日付を作らない）。
   */
  lastCheckedAt: string | null;
}

/** 数値を出せる軸の数。ポリゴン表示へ切り替えるかの判断に使う。 */
export function measurableAxisCount(axes: CouncilActivityAxis[]): number {
  return axes.filter((a) => a.measurement !== null).length;
}

/**
 * ポリゴン（レーダー）として描いてよいか。
 *
 * 数値のある軸が少ないまま多角形を描くと、資料が無いことが
 * 活動の少なさとして見えてしまう。3軸以上そろうまでは状態図で示す。
 */
export const POLYGON_MIN_AXES = 3;

export function canRenderPolygon(axes: CouncilActivityAxis[]): boolean {
  return measurableAxisCount(axes) >= POLYGON_MIN_AXES;
}
