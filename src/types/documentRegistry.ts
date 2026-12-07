/**
 * 公開資料レジストリ（延岡市政に関する公式PDF等の目録と、ページ単位の検索用テキスト）の型。
 *
 * 【位置づけ】
 * 既存の資料データ（広報のべおか: kohoNobeokaIssues.json・kohoOcrSearchIndex.json、
 * 議会の監視対象資料: councilWatchedDocuments.json、政治資金: politicalFundReports.json 等）を
 * 置き換えるものではない。各データをアダプタ（src/lib/documentRegistry.ts）で共通の形へ写像し、
 * 「どの資料の何ページに何が書かれているか」を横断して検索できるようにするための共通スキーマ。
 * アダプタは実行時に元データから組み立てるため、元データを更新すればレジストリにも自動で反映される
 * （生成物の二重管理・更新漏れを避ける）。
 *
 * 【方針】
 * ・推測値を入れない。分からない値はnull。
 * ・PDF内蔵テキストの抽出（text）と、画像からの文字認識（ocr）を区別する。
 * ・政治資金収支報告書は、寄附者の氏名・住所等の個人情報を含むページがあるため、
 *   PDF本文を索引しない（indexScope は "structured-items" または "metadata-only" のみ）。
 */

/** 資料の種類。今後対象にする公開資料を含めて列挙する。 */
export type DocumentCategory =
  /** 一般質問通告書（総括質疑及び一般質問通告書） */
  | "general-question-notice"
  /** 会議録 */
  | "council-minutes"
  /** 議案書 */
  | "bill-document"
  /** 予算書 */
  | "budget-document"
  /** 決算書 */
  | "settlement-document"
  /** 市長記者会見資料 */
  | "mayor-press-conference"
  /** 市長公約 */
  | "mayor-manifesto"
  /** 広報のべおか */
  | "koho-nobeoka"
  /** 市議会だより */
  | "council-newsletter"
  /** 行政計画 */
  | "administrative-plan"
  /** パブリックコメント */
  | "public-comment"
  /** 政治資金収支報告書 */
  | "political-fund-report"
  /** 議会の決議・意見書（councilWatchedDocuments の statement-resolution） */
  | "council-resolution"
  /** 議会の会議日程・委員会開催予定（councilWatchedDocuments の session-schedule） */
  | "council-schedule"
  /** 委員会の活動報告（councilWatchedDocuments の committee-activity-report） */
  | "committee-report";

/**
 * 本文テキストの取得状況。
 * text … PDF内蔵のテキストレイヤーから抽出した（文字認識ではない）
 * ocr … 画像から文字認識（OCR）した。誤認識を含む可能性がある
 * pending … 未実施
 * failed … 取得・抽出を試みたが失敗した（原資料の破損等）
 */
export type DocumentExtractionStatus = "text" | "ocr" | "pending" | "failed";

/**
 * 内容の照合状況。
 * unverified … 機械的な抽出結果のまま（未照合）
 * spot-checked … 一部（抜き取り）を原資料と照合した
 * verified … 掲載している範囲を原資料と照合した
 */
export type DocumentVerificationStatus = "unverified" | "spot-checked" | "verified";

/**
 * このサイトの検索対象に、資料のどの範囲を含めているか。
 * page-text … ページ単位の本文テキスト
 * keyword-snippets … あらかじめ定めたキーワード周辺の抜粋のみ（広報のべおか）
 * structured-items … 照合済みの構造化データ（費目名・金額等）のみ。本文は含めない（政治資金）
 * metadata-only … 題名等の目録情報のみ
 */
export type DocumentIndexScope = "page-text" | "keyword-snippets" | "structured-items" | "metadata-only";

/** 原資料URLの掲載状況。 */
export type DocumentSourceAvailability = "available" | "removed" | "unknown";

/** 資料1件分の目録情報。 */
export interface DocumentRecord {
  /** レジストリ内で一意のid（英小文字・数字・ハイフン）。元データのidに接頭辞を付けて作る。 */
  documentId: string;
  title: string;
  category: DocumentCategory;
  /** 年度（4月〜翌3月）の開始年（西暦）。資料から確認できない場合はnull。 */
  fiscalYear: number | null;
  /** 暦年で区切る資料（政治資金収支報告書の「令和6年分」等）の対象年（西暦）。該当しなければnull。 */
  calendarYear: number | null;
  /** 公表日（YYYY、YYYY-MM、YYYY-MM-DDのいずれか）。確認できない場合はnull。 */
  publishedAt: string | null;
  /** 原資料（PDF等）のURL。 */
  sourceUrl: string;
  /** 原資料を掲載している一覧ページのURL（任意）。 */
  sourcePageUrl: string | null;
  /** このサイトが原資料を取得した日時（ISO 8601、UTC）。未取得・不明はnull。 */
  fetchedAt: string | null;
  /** ページ数。未確認はnull。 */
  pageCount: number | null;
  /** 取得したファイルのSHA-256（16進小文字64桁）。未取得はnull。 */
  contentHash: string | null;
  extractionStatus: DocumentExtractionStatus;
  verificationStatus: DocumentVerificationStatus;
  indexScope: DocumentIndexScope;
  sourceAvailability: DocumentSourceAvailability;
  /** 政治資金の団体id（politicalFundOrganizations.json）。該当しなければnull。 */
  organizationId: string | null;
  /** 関連する人物のid（members.json／formerMembers.json）。名前の文字列ではなくidで持つ。 */
  personIds: string[];
  /** どの元データから作ったか（例: "kohoNobeokaIssues.json"）。 */
  derivedFrom: string;
}

/**
 * 検索対象の1単位（ページ本文、キーワード抜粋、または構造化データの1項目）。
 * page がある場合、検索結果から原資料の該当ページ（#page=N）へリンクする。
 */
export interface DocumentPageEntry {
  documentId: string;
  /** PDF内の1始まりのページ番号。構造化データで掲載ページが未登録の場合はnull。 */
  page: number | null;
  kind: "page-text" | "keyword-snippet" | "structured-item";
  /** 検索対象のテキスト。 */
  text: string;
  /** テキストの取得方法。structured は照合済みの構造化データ由来。 */
  extractionMethod: "text" | "ocr" | "structured";
  verificationStatus: DocumentVerificationStatus;
  /** 構造化データの項目名（費目名等）。 */
  itemLabel?: string;
  /** 金額（円）。structured-itemのみ。 */
  amountYen?: number | null;
  /**
   * 金額の確認状況。confirmed は原資料と照合済みの構造化データ由来のもののみ。
   * OCRで読み取った金額は必ず unconfirmed-ocr とし、確定値として表示しない。
   */
  amountStatus?: "confirmed" | "unconfirmed" | "unconfirmed-ocr";
}

/** ページ本文の抽出結果（src/data/documentPageTexts.json の1資料分）。 */
export interface DocumentPageTextExtraction {
  documentId: string;
  sourceUrl: string;
  /** 取得日時（ISO 8601、UTC）。 */
  fetchedAt: string;
  /** 取得したファイルのSHA-256。 */
  contentHash: string;
  pageCount: number;
  /** text = pdfjs-dist によるテキストレイヤー抽出、ocr = 文字認識。 */
  method: "text" | "ocr";
  /** 抽出に使った道具（例: "pdfjs-dist"）。 */
  tool: string;
  verificationStatus: DocumentVerificationStatus;
  pages: { page: number; text: string }[];
}
