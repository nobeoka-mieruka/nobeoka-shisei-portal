/**
 * データ訂正記録（src/data/dataCorrections.json）の型。
 *
 * 更新履歴（updateHistory.json）は「何をしたか」を文章で残す記録であり、訂正前後の値・一次資料・
 * 影響範囲を項目として持たない。そのため、訂正に限って構造化した記録をこのデータで管理し、
 * 更新履歴の該当エントリとは updateHistoryId で結び付ける。
 *
 * 誤りの所在の区別（correctionKind）：
 *   - 「当サイトの誤り」：当サイトの転記・読み取り・集計・説明文などの誤り。公式資料や
 *     政治団体・議員・行政の誤りではないことを画面上でも明示する。
 *   - 「公式資料の訂正・差し替え」：行政・議会・政治団体が公式資料そのものを訂正・差し替え
 *     （訂正報告書の提出、資料の差し替え公表など）し、当サイトの掲載値をそれに合わせたもの。
 *     この場合は officialRevision に、誰がどの資料をいつ訂正したかを公式資料で確認できた範囲で記録する。
 */

export type DataCorrectionKind = "当サイトの誤り" | "公式資料の訂正・差し替え";

/** 当サイトの誤りの種類（correctionKind が「当サイトの誤り」の場合のみ）。 */
export type DataCorrectionSiteErrorType = "転記・読み取り" | "集計・算定" | "説明文・表示" | "出典情報";

export interface DataCorrectionChange {
  /** 訂正した項目名（例：「前年繰越額」）。 */
  item: string;
  /** 訂正前の値。未登録だった場合は「未登録」と書く（空にしない）。 */
  before: string;
  /** 訂正後の値。 */
  after: string;
}

export interface DataCorrectionSource {
  /** 一次資料の名称。 */
  title: string;
  /** 一次資料のURL。URLの無い資料（紙の原本等）は省略する。 */
  url?: string;
  /** 確認した箇所（ページ・表名など）。 */
  location?: string;
}

export interface DataCorrectionPageLink {
  label: string;
  /** サイト内パス（"/" で始まる）。 */
  path: string;
}

export interface DataCorrectionOfficialRevision {
  /** 公式資料を訂正・差し替えた機関・団体の名称。 */
  publisher: string;
  /** 訂正後（差し替え後）の資料の名称。 */
  revisedDocumentTitle: string;
  /** 公式資料の訂正日・差し替え日（YYYY-MM-DD）。確認できない場合は省略する。 */
  revisionDate?: string;
}

export interface DataCorrection {
  /** "corr-001" 形式。 */
  id: string;
  /** 当サイトで訂正した日（YYYY-MM-DD）。 */
  correctedDate: string;
  correctionKind: DataCorrectionKind;
  /** correctionKind が「当サイトの誤り」の場合に必須。 */
  siteErrorType?: DataCorrectionSiteErrorType;
  /** 訂正対象（資料名・ページ名・記録名）。 */
  target: string;
  /** 訂正したデータの内部ID（照合用。画面には表示しない）。 */
  targetRecordIds: string[];
  changes: DataCorrectionChange[];
  /** 訂正理由（誤りの原因と、どう確認して直したか）。 */
  reason: string;
  primarySources: DataCorrectionSource[];
  /** 影響範囲（どのページ・どの表示に誤った値が出ていたか）。 */
  impactScope: string;
  affectedPages: DataCorrectionPageLink[];
  /** 対応する更新履歴（updateHistory.json）のID。 */
  updateHistoryId: string;
  /** correctionKind が「公式資料の訂正・差し替え」の場合に必須。 */
  officialRevision?: DataCorrectionOfficialRevision;
}
