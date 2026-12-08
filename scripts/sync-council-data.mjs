/**
 * 延岡市議会 公式資料 5日ごと自動巡回のメインスクリプト。
 *
 * 対象範囲（2026-08-04時点、公式サイトを実地調査して確認した内容）：
 *   - 会議日程                         : /site/gikai/6758.html  （PDFリンク一覧）
 *   - 意見書・決議                     : /site/gikai/19435.html （PDFリンク一覧、議決日付き）
 *   - 委員会活動報告書                 : /site/gikai/43039.html （PDFリンク一覧）
 *   - 一般質問 質問通告一覧            : /site/gikai/1416.html → 最新会期の通告一覧ページ
 *                                         （氏名・所属会派・質問方式・PDFの表）
 *   - 議員名簿                         : /site/gikai/1455.html （変更検知のみ。自動反映はしない）
 *
 * 公式サイトを実地調査した結果、次は「対象資料なし」または「未確認」として扱う
 * （推測でデータ構造を作らない）：
 *   - 質問主意書・答弁書 : 延岡市議会にはその名称の制度・公開資料が確認できなかった。
 *     一般質問は本会議での口頸質問（質問通告一覧・会議録）のみが公式資料として存在する。
 *   - 委員会会議録（本会議以外） : 会議録検索システム（kensakusystem.jp）で本会議コードは
 *     確認済みだが、委員会分のコードは未特定。誤ったコードで取得しないよう、今回は対象外。
 *   - 請願・陳情の個別一覧・審査結果 : /site/gikai/1429.html は制度説明・様式提供のみで、
 *     個別の請願・陳情一覧や審査結果の公開ページは確認できなかった（審議結果PDFに含まれる
 *     範囲のみ、既存のfetch-nobeoka-council-documents.mjsが扱う）。
 *
 * 差分取得・重複防止：
 *   資料の同一性は「種別＋原文URL」を基本キーとし、ファイルはSHA-256ハッシュで内容比較する。
 *   URLだけでの重複判定はしない（同一ファイルの再ダウンロードは行わず、ハッシュが変わった
 *   場合のみ「更新」として扱う）。
 *
 * 削除検知：
 *   一覧から見つからなくなった資料は、連続2回以上見つからない場合のみ
 *   「公式サイトから削除された可能性」とする。1回目は「要確認」に留め、データは削除しない。
 *
 * 使い方：
 *   node scripts/sync-council-data.mjs --dry-run           既存データを変更せず確認のみ
 *   node scripts/sync-council-data.mjs --force              120時間ゲートを無視して実行
 *   node scripts/sync-council-data.mjs --last-success=<ISO> 外部（GitHub Actions実行履歴等）
 *                                                            から前回正常実行日時を渡す
 *   node scripts/sync-council-data.mjs --mark-success        取得後にvalidate:data・typecheck・
 *                                                            lint・buildがすべて成功した場合のみ、
 *                                                            呼び出し側（GitHub Actions）から実行し、
 *                                                            ローカル状態ファイルのlastSuccessfulRunAt
 *                                                            を更新する（このスクリプト自身は
 *                                                            成功したかどうかを判断しない）。
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ALLOWED_HOSTS, fetchCitySiteText, fetchCitySiteWithMeta, resolveUrl, sha256OfBuffer, stats as fetchStats } from "./lib/city-site-fetch.mjs";
import { extractPdfText } from "./lib/pdf-text.mjs";
import { matchSpeakerToMember } from "./lib/minutes-source.mjs";
import { appendHistory, loadLocalState, saveLocalState, shouldRun } from "./lib/sync-state.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, "..");

const args = process.argv.slice(2);
const isDryRun = args.includes("--dry-run");
const isForce = args.includes("--force");
const lastSuccessArg = args.find((a) => a.startsWith("--last-success="))?.split("=")[1];

const watchedPath = join(root, "src", "data", "councilWatchedDocuments.json");
const membersPath = join(root, "src", "data", "members.json");
const reportsDir = join(root, "reports");
const reportPath = join(reportsDir, "sync-council-data-report.json");

/** 一覧ページから <a href="*.pdf|*.docx"> を汎用抽出する（見出し構造の有無に依存しない）。 */
function parseGenericPdfListing(html) {
  const entries = [];
  const re = /<a\s+href="([^"]+\.(?:pdf|docx?))"[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html))) {
    const [, href, rawText] = m;
    const linkText = rawText.replace(/<[^>]+>/g, "").replace(/[​-‍﻿]/g, "").trim();
    if (!linkText) continue;
    // 直前100文字以内に「令和N年M月D日」があれば議決日等として拾う（ベストエフォート、無くても可）。
    const precedingWindow = html.slice(Math.max(0, m.index - 120), m.index);
    const dateMatch = precedingWindow.match(/令和(?:元|\d+)年\d{1,2}月\d{1,2}日(?![^<]*<\/a>)/g);
    // 会議日程ページ（/site/gikai/6758.html）のように、日付を「（更新日：令和N年M月D日）」の形で
    // リンクの直後に置く一覧がある。この場合、直前ウィンドウには「1つ前の資料の日付」しか無く、
    // そのまま採用すると別資料の日付を取り違える（2026-09-12に実データで確認）。
    // リンク直後に更新日表記がある場合は、そちらを優先する（「更新日：」という語を伴う場合に限定するため、
    // 議決日を直前に置く意見書・決議ページ等の既存の拾い方には影響しない）。
    const followingWindow = html.slice(m.index + m[0].length, m.index + m[0].length + 120);
    const followingDate = followingWindow.match(/更新日\s*[：:]\s*(令和(?:元|\d+)年\d{1,2}月\d{1,2}日)/);
    // 意見書・決議ページ（/site/gikai/19435.html）は「資料名｜議決日」の表で、議決日はリンクと同じ行の
    // 次のセルにある。この場合も直前ウィンドウには「1つ前の行の議決日」しか無く、1行ずれて取り違える
    // （2026-10-09に実データで確認：非核三原則の意見書（7月3日議決）に9月18日が入っていた）。
    // 同じ行の次のセルに日付だけが入っている場合は、そちらを優先する。
    const sameRowCellDate = followingWindow.match(/^\s*<\/td>\s*<td[^>]*>\s*(令和(?:元|\d+)年\d{1,2}月\d{1,2}日)\s*<\/td>/);
    const decidedDate = followingDate
      ? followingDate[1]
      : sameRowCellDate
        ? sameRowCellDate[1]
        : dateMatch
          ? dateMatch[dateMatch.length - 1]
          : null;
    entries.push({ href, linkText, decidedDate });
  }
  return entries;
}

function extractMainBody(html) {
  const start = html.indexOf('id="main_body"');
  const end = html.indexOf('id="section_footer"');
  if (start === -1 || end === -1 || end <= start) return html;
  return html.slice(start, end);
}

/**
 * 表のセル（HTML断片）を平文にする。タグを除き、HTML文字参照を戻す。
 * 2026-12-02：第28回の質問通告一覧（/site/gikai/1402.html）で氏名セルが「猪之鼻&nbsp;&nbsp;哲」と
 * 書かれており、&nbsp; が文字列のまま残って名簿と照合できず memberId=null になった（Phase282 W01）。
 */
export function htmlCellToText(cellHtml) {
  return String(cellHtml ?? "")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;|&#160;|&#x0*a0;/gi, " ")
    .replace(/&#(\d+);/g, (m, d) => {
      const code = Number(d);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    })
    .replace(/&#x([0-9a-f]+);/gi, (m, h) => {
      const code = Number.parseInt(h, 16);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    })
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/ /g, " ")
    .trim();
}

/** 質問通告一覧の氏名セルを、名簿照合用に空白（全角・半角・&nbsp;由来）を除いた形にする。 */
export function normalizeNoticeMemberName(rawName) {
  return htmlCellToText(rawName).replace(/[\s　]+/g, "");
}

function readJson(path, fallback) {
  if (!existsSync(path)) return fallback;
  return JSON.parse(readFileSync(path, "utf8"));
}

/**
 * Phase306：JSONを原子的に書き込む（一時ファイルへ書いてから rename する）。
 * 書き込み途中でプロセスが落ちても、src/data の既存JSONが途中まで書かれた壊れた状態にならない。
 */
function writeJson(path, data) {
  const tmpPath = `${path}.tmp-${process.pid}`;
  writeFileSync(tmpPath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
  renameSync(tmpPath, path);
}

/**
 * Phase306：取得した資料が、URLから期待される形式かを確認する（不正な外部データの混入防止）。
 * PDFのURLなのにHTML（エラーページ・メンテナンス画面等）が返ってきた場合に、それを「資料の更新」として
 * ハッシュを書き換えてしまうことを防ぐ。scripts/fetch-nobeoka-council-documents.mjs の downloadPdf と同じ基準。
 * @returns {string|null} 問題があれば理由、無ければ null
 */
export function assessDownloadedContent(sourceUrl, buffer, contentType) {
  if (!buffer || buffer.length === 0) return "取得した資料が0バイトです";
  if (/\.pdf(?:$|[?#])/i.test(sourceUrl)) {
    if (contentType && !/pdf|octet-stream/i.test(contentType)) return `Content-TypeがPDFではありません: ${contentType}`;
    if (buffer.subarray(0, 5).toString("latin1") !== "%PDF-") return "PDFの先頭が正常なPDF形式ではありません";
  }
  return null;
}

/**
 * Phase306：一覧ページの解析結果が「異常に少ない」場合に、削除検知（missingStreak加算）を止める。
 * 公式サイトの構造変更・メンテナンス画面・一時的な空ページで0件と解析されると、既存資料が一斉に
 * 「URL変更の可能性／削除の可能性」と記録されてしまうため（データ破損防止）。
 * @returns {string|null} 削除検知を止める理由、問題が無ければ null
 */
export function listingAnomalyReason({ detected, existingCount, missingCount }) {
  if (existingCount > 0 && detected === 0) {
    return `一覧から資料を1件も検出できませんでした（既存${existingCount}件）。ページ構造の変更または一時的な障害の可能性があるため、削除検知を行いません。`;
  }
  if (existingCount >= 4 && missingCount / existingCount > 0.5) {
    return `既存${existingCount}件のうち${missingCount}件が一度に見つかりませんでした。一斉削除より構造変更の可能性が高いため、削除検知を行いません（要人手確認）。`;
  }
  return null;
}

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

/** "第26回延岡市議会(令和8年6月定例会)" + 月日 → "2026-06-23"（令和年が読み取れない場合はnull）。 */
function deriveQuestionDate(sessionTitle, month, day) {
  const m = sessionTitle?.match(/令和(\d+)年/);
  if (!m) return null;
  const year = Number(m[1]) + 2018;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

const MAX_STORED_TEXT_CHARS = 6000;

/**
 * @param {string} sourceUrl
 * @param {{includeText?: boolean}} [options] includeText: 質問通告書PDF等、本文プレビューを
 *   保存したいカテゴリでのみtrueにする（他カテゴリでのJSON肥大化を避けるため既定false）。
 */
async function downloadAndAssess(sourceUrl, options = {}) {
  const meta = await fetchCitySiteWithMeta(sourceUrl);
  const { buffer } = meta;
  const contentProblem = assessDownloadedContent(sourceUrl, buffer, meta.contentType);
  if (contentProblem) {
    // 呼び出し側の try/catch でエラー件数に数え、既存レコードのハッシュは書き換えない。
    throw new Error(`取得内容の検証に失敗（取り込みません）: ${contentProblem}`);
  }
  const fileHash = sha256OfBuffer(buffer);
  let ocrRequired = null;
  let totalChars = null;
  let extractedText = null;
  if (/\.pdf$/i.test(sourceUrl)) {
    const tmpPath = join(root, "scripts", ".cache", "sync-pdf-check.pdf");
    mkdirSync(dirname(tmpPath), { recursive: true });
    writeFileSync(tmpPath, buffer);
    try {
      const extracted = await extractPdfText(tmpPath);
      ocrRequired = extracted.ocrRequired;
      totalChars = extracted.totalChars;
      if (options.includeText && !ocrRequired) {
        extractedText = extracted.pages
          .map((p) => p.rawText)
          .join("\n")
          .trim()
          .slice(0, MAX_STORED_TEXT_CHARS);
      }
    } catch (e) {
      console.warn(`[sync-council-data] PDFテキスト抽出に失敗（OCR要否を判定できず）: ${sourceUrl} - ${e.message}`);
    }
  }
  return {
    buffer,
    fileHash,
    ocrRequired,
    totalChars,
    extractedText,
    etag: meta.etag,
    lastModified: meta.lastModified,
    contentLength: meta.contentLength,
  };
}

/** 種別＋原文URLを基本キーに、既存レコードを探す。 */
function findRecord(records, category, sourceUrl) {
  return records.find((r) => r.category === category && r.sourceUrl === sourceUrl);
}

async function syncGenericListing({ category, categoryLabel, pageUrl, records, report }) {
  console.log(`[sync-council-data] ${categoryLabel} を確認します: ${pageUrl}`);
  let html;
  try {
    html = await fetchCitySiteText(pageUrl);
  } catch (e) {
    console.error(`[sync-council-data] ${categoryLabel} の一覧ページ取得に失敗しました: ${e.message}`);
    report.categories.push({ category, categoryLabel, pageUrl, status: "fetch-error", error: e.message });
    return;
  }
  const body = extractMainBody(html);
  const entries = parseGenericPdfListing(body);
  const seenUrls = new Set();
  let newCount = 0;
  let updatedCount = 0;
  let unchangedCount = 0;
  let errorCount = 0;

  for (const entry of entries) {
    const sourceUrl = resolveUrl(entry.href);
    seenUrls.add(sourceUrl);
    const existing = findRecord(records, category, sourceUrl);

    // 2026-12-08：一覧に再び載った資料は、自動で付けた「消失の疑い」の状態を解除する。従来は存在しない状態名
    // （removed-suspected）だけを見ていたため、url-change-suspected・removed-confirmed-suspected から戻らなかった。
    // 人が確定した removed-confirmed は自動では戻さない。
    if (existing && ["removed-suspected", "url-change-suspected", "removed-confirmed-suspected"].includes(existing.status)) {
      existing.status = "published";
    }

    try {
      if (existing) {
        existing.missingStreak = 0;
        existing.lastCheckedAt = todayIso();
        existing.title = entry.linkText;
        if (entry.decidedDate) existing.decidedDate = entry.decidedDate;
        if (isDryRun) {
          unchangedCount++;
          continue;
        }
        const { fileHash, ocrRequired } = await downloadAndAssess(sourceUrl);
        if (fileHash !== existing.fileHash) {
          existing.fileHash = fileHash;
          existing.ocrStatus = ocrRequired ? "OCR確認待ち" : "text-extracted";
          existing.updatedAt = todayIso();
          updatedCount++;
        } else {
          unchangedCount++;
        }
      } else {
        newCount++;
        if (isDryRun) continue;
        const { fileHash, ocrRequired } = await downloadAndAssess(sourceUrl);
        records.push({
          id: `${category}-${sha256OfBuffer(Buffer.from(sourceUrl)).slice(0, 12)}`,
          category,
          title: entry.linkText,
          decidedDate: entry.decidedDate ?? null,
          sourceUrl,
          sourcePageUrl: pageUrl,
          fileHash,
          ocrStatus: ocrRequired ? "OCR確認待ち" : "text-extracted",
          status: "published",
          isOfficial: true,
          firstDetectedAt: todayIso(),
          lastCheckedAt: todayIso(),
          updatedAt: null,
          missingStreak: 0,
        });
      }
    } catch (e) {
      errorCount++;
      console.error(`[sync-council-data] ${categoryLabel} の資料取得に失敗（スキップ）: ${sourceUrl} - ${e.message}`);
    }
  }

  // 削除検知（一覧に見つからなかった既存資料）。連続2回以上見つからない場合のみ「削除された可能性」。
  let removedSuspectedCount = 0;
  let urlChangeSuspectedCount = 0;
  const removalCandidates = records.filter(
    (r) =>
      r.category === category &&
      !seenUrls.has(r.sourceUrl) &&
      r.status !== "removed-confirmed-suspected" &&
      r.status !== "removed-confirmed",
  );
  const anomaly = listingAnomalyReason({
    detected: entries.length,
    existingCount: records.filter((r) => r.category === category).length,
    missingCount: removalCandidates.length,
  });
  if (anomaly) {
    console.warn(`[sync-council-data] ${categoryLabel}: ${anomaly}`);
  }
  if (!isDryRun && !anomaly) {
    for (const r of records) {
      if (r.category !== category) continue;
      if (seenUrls.has(r.sourceUrl)) continue;
      // 人手で「取得不能として確定」（removed-confirmed）済みの資料を、確認待ちの状態へ戻さない。
      if (r.status === "removed-confirmed-suspected" || r.status === "removed-confirmed") continue;
      r.missingStreak = (r.missingStreak ?? 0) + 1;
      r.lastCheckedAt = todayIso();
      if (r.missingStreak >= 2) {
        r.status = "removed-confirmed-suspected";
        removedSuspectedCount++;
      } else {
        r.status = "url-change-suspected";
        urlChangeSuspectedCount++;
      }
    }
  }

  report.categories.push({
    category,
    categoryLabel,
    pageUrl,
    status: "ok",
    detected: entries.length,
    new: newCount,
    updated: updatedCount,
    unchanged: unchangedCount,
    removedSuspected: removedSuspectedCount,
    urlChangeSuspected: urlChangeSuspectedCount,
    errors: errorCount,
    ...(anomaly ? { needsReview: removalCandidates.length, anomaly } : {}),
  });
  console.log(
    `[sync-council-data] ${categoryLabel}: 検出=${entries.length} 新規=${newCount} 更新=${updatedCount} 変更なし=${unchangedCount} 削除疑い=${removedSuspectedCount} エラー=${errorCount}`
  );
}

/**
 * 一般質問 質問通告一覧（1416.html → 最新会期の通告一覧ページ）を確認する。
 *
 * 1416.htmlは同一URLのまま内容（対象会期・PDFリンク等）が入れ替わるページのため、
 * URLの一致だけで「取得済み」と判定しない。ページタイトル・更新日・対象会期・本文
 * ハッシュ・PDFのETag/Last-Modified/Content-Length/SHA-256のいずれかが変化した場合を
 * 「更新」として検出する。新しい会期を検出した場合は、既存の会期の記録を上書きせず、
 * 新しい会期のレコード（sourceUrlが異なるため自然に別レコードとなる）として追加する。
 */
async function syncQuestionNotices({ records, report, members }) {
  const indexUrl = "https://www.city.nobeoka.miyazaki.jp/site/gikai/1416.html";
  console.log(`[sync-council-data] 一般質問 質問通告一覧 を確認します: ${indexUrl}`);
  let indexHtml;
  try {
    indexHtml = await fetchCitySiteText(indexUrl);
  } catch (e) {
    console.error(`[sync-council-data] 質問通告一覧の入口ページ取得に失敗しました: ${e.message}`);
    report.categories.push({ category: "question-notice", categoryLabel: "一般質問 質問通告一覧", pageUrl: indexUrl, status: "fetch-error", error: e.message });
    return;
  }
  const body = extractMainBody(indexHtml);
  const indexTitleMatch = indexHtml.match(/<h1>([^<]*)<\/h1>/);
  const indexTitle = indexTitleMatch ? indexTitleMatch[1].trim() : null;
  const indexUpdateDateMatch = indexHtml.match(/更新日：([^<]*)更新/);
  const indexUpdateDate = indexUpdateDateMatch ? indexUpdateDateMatch[1].trim() : null;
  const indexBodyHash = sha256OfBuffer(Buffer.from(body, "utf8"));

  const linkMatch = body.match(/<li><a href="([^"]+)">([^<]*)<\/a><\/li>/);
  if (!linkMatch) {
    console.warn("[sync-council-data] 質問通告一覧: 入口ページの構造が想定と異なるため、検出0件として記録します。");
    report.categories.push({ category: "question-notice", categoryLabel: "一般質問 質問通告一覧", pageUrl: indexUrl, status: "structure-mismatch", detected: 0 });
    return;
  }
  const detailUrl = resolveUrl(linkMatch[1]);
  let detailError = "";
  const detailHtml = await fetchCitySiteText(detailUrl).catch((e) => {
    console.error(`[sync-council-data] 質問通告一覧の詳細ページ取得に失敗しました: ${e.message}`);
    // 重要度判定（classify-sync-health.mjs）が通信エラーか否かを区別できるよう、エラー文言を残す。
    detailError = e.message;
    return null;
  });
  if (!detailHtml) {
    report.categories.push({ category: "question-notice", categoryLabel: "一般質問 質問通告一覧", pageUrl: indexUrl, detailUrl, status: "fetch-error", error: detailError || "詳細ページの本文が空でした" });
    return;
  }
  const detailBody = extractMainBody(detailHtml);
  const sessionTitleMatch = detailBody.match(/<h2><strong>([^<]*)<\/strong><\/h2>/);
  const sessionTitle = sessionTitleMatch ? sessionTitleMatch[1].trim() : null;
  const detailBodyHash = sha256OfBuffer(Buffer.from(detailBody, "utf8"));

  // ページタイトル・更新日・対象会期・詳細ページ本文ハッシュのいずれも変化していない場合は、
  // 個々のPDFの再ダウンロード・再解析を行わない（公式サーバー負荷対策）。
  const indexStateId = "question-notice-index-state";
  const previousState = records.find((r) => r.id === indexStateId);
  const unchangedSinceLastCheck =
    previousState &&
    previousState.indexTitle === indexTitle &&
    previousState.indexUpdateDate === indexUpdateDate &&
    previousState.sessionTitle === sessionTitle &&
    previousState.detailBodyHash === detailBodyHash;

  if (!isDryRun) {
    if (previousState) {
      previousState.indexTitle = indexTitle;
      previousState.indexUpdateDate = indexUpdateDate;
      previousState.sessionTitle = sessionTitle;
      previousState.indexBodyHash = indexBodyHash;
      previousState.detailUrl = detailUrl;
      previousState.detailBodyHash = detailBodyHash;
      previousState.lastCheckedAt = todayIso();
    } else {
      records.push({
        id: indexStateId,
        category: "question-notice-index-state",
        title: "質問通告一覧ページの状態（変更検知用）",
        sourceUrl: indexUrl,
        indexTitle,
        indexUpdateDate,
        sessionTitle,
        indexBodyHash,
        detailUrl,
        detailBodyHash,
        status: "baseline",
        isOfficial: true,
        firstDetectedAt: todayIso(),
        lastCheckedAt: todayIso(),
      });
    }
  }

  if (unchangedSinceLastCheck) {
    const existingMemberRecords = records.filter((r) => r.category === "question-notice");
    for (const r of existingMemberRecords) r.lastCheckedAt = todayIso();
    report.categories.push({
      category: "question-notice",
      categoryLabel: "一般質問 質問通告一覧",
      pageUrl: indexUrl,
      detailUrl,
      sessionTitle,
      status: "ok",
      detected: existingMemberRecords.length,
      new: 0,
      updated: 0,
      unchanged: existingMemberRecords.length,
      removedSuspected: 0,
      urlChangeSuspected: 0,
      needsReview: existingMemberRecords.filter((r) => r.speakerIdentificationStatus === "要確認").length,
      errors: 0,
      note: "一覧ページのタイトル・更新日・対象会期・本文ハッシュが前回確認時と一致したため、PDFの再取得・再解析をスキップしました。",
    });
    console.log("[sync-council-data] 質問通告一覧: 前回確認時から変更なし（タイトル・更新日・会期・本文ハッシュ一致）。PDFの再解析をスキップしました。");
    return;
  }

  const dayBlockRe = /<h3>【(\d{1,2})月(\d{1,2})日[^】]*】[^<]*<\/h3>([\s\S]*?)(?=<h3>|$)/g;
  let dayMatch;
  let newCount = 0;
  let updatedCount = 0;
  let unchangedCount = 0;
  let errorCount = 0;
  let needsReviewCount = 0;
  const seenUrls = new Set();

  while ((dayMatch = dayBlockRe.exec(detailBody))) {
    const [, monthStr, dayStr, tableHtml] = dayMatch;
    const rowRe = /<tr>([\s\S]*?)<\/tr>/g;
    let rowMatch;
    while ((rowMatch = rowRe.exec(tableHtml))) {
      const rowHtml = rowMatch[1];
      if (/<th/.test(rowHtml)) continue; // ヘッダー行
      const cells = [...rowHtml.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((c) => htmlCellToText(c[1]));
      if (cells.length < 5) continue;
      const [, , rawName, faction, format] = cells;
      const name = normalizeNoticeMemberName(rawName);
      const pdfLinkMatch = rowHtml.match(/<a href="([^"]+\.pdf)"/i);
      if (!pdfLinkMatch) continue;
      const sourceUrl = resolveUrl(pdfLinkMatch[1]);
      seenUrls.add(sourceUrl);

      const matched = matchSpeakerToMember(name, members);
      if (!matched) needsReviewCount++;

      const existing = findRecord(records, "question-notice", sourceUrl);
      try {
        if (existing) {
          existing.missingStreak = 0;
          existing.lastCheckedAt = todayIso();
          if (isDryRun) {
            unchangedCount++;
            continue;
          }
          const { fileHash, ocrRequired, extractedText, etag, lastModified, contentLength } = await downloadAndAssess(sourceUrl, {
            includeText: true,
          });
          const metaChanged = existing.etag !== etag || existing.lastModified !== lastModified || existing.contentLength !== contentLength;
          if (fileHash !== existing.fileHash || metaChanged) {
            existing.fileHash = fileHash;
            existing.ocrStatus = ocrRequired ? "OCR確認待ち" : "text-extracted";
            existing.extractedTextPreview = extractedText;
            existing.etag = etag;
            existing.lastModified = lastModified;
            existing.contentLength = contentLength;
            existing.fetchedAt = new Date().toISOString();
            existing.updatedAt = todayIso();
            updatedCount++;
          } else {
            unchangedCount++;
          }
        } else {
          newCount++;
          if (isDryRun) continue;
          const { fileHash, ocrRequired, extractedText, etag, lastModified, contentLength } = await downloadAndAssess(sourceUrl, {
            includeText: true,
          });
          records.push({
            id: `question-notice-${sha256OfBuffer(Buffer.from(sourceUrl)).slice(0, 12)}`,
            category: "question-notice",
            title: `${sessionTitle ?? "会期未特定"}（${monthStr}月${dayStr}日 個人質問）`,
            sessionTitle: sessionTitle ?? null,
            questionDate: deriveQuestionDate(sessionTitle, Number(monthStr), Number(dayStr)),
            memberName: name,
            memberId: matched?.memberId ?? null,
            speakerIdentificationStatus: matched ? "confirmed" : "要確認",
            faction: faction || null,
            questionFormat: format || null,
            sourceUrl,
            sourcePageUrl: detailUrl,
            fileHash,
            ocrStatus: ocrRequired ? "OCR確認待ち" : "text-extracted",
            extractedTextPreview: extractedText,
            etag,
            lastModified,
            contentLength,
            status: "published",
            isOfficial: true,
            firstDetectedAt: todayIso(),
            lastCheckedAt: todayIso(),
            fetchedAt: new Date().toISOString(),
            updatedAt: null,
            missingStreak: 0,
          });
        }
      } catch (e) {
        errorCount++;
        console.error(`[sync-council-data] 質問通告書の取得に失敗（スキップ）: ${sourceUrl} - ${e.message}`);
      }
    }
  }

  let removedSuspectedCount = 0;
  let urlChangeSuspectedCount = 0;
  // Phase306：通告一覧は会期ごとに内容が入れ替わるため「一斉に見つからない」こと自体は正常だが、
  // 0件しか解析できなかった場合（構造変更・障害）は削除検知を行わない。
  const existingNoticeCount = records.filter((r) => r.category === "question-notice").length;
  const noticeAnomaly = listingAnomalyReason({ detected: seenUrls.size, existingCount: existingNoticeCount, missingCount: 0 });
  if (noticeAnomaly) console.warn(`[sync-council-data] 質問通告一覧: ${noticeAnomaly}`);
  if (!isDryRun && !noticeAnomaly) {
    for (const r of records) {
      if (r.category !== "question-notice") continue;
      if (seenUrls.has(r.sourceUrl)) continue;
      // 人手で「取得不能として確定」（removed-confirmed）済みの資料を、確認待ちの状態へ戻さない。
      if (r.status === "removed-confirmed-suspected" || r.status === "removed-confirmed") continue;
      r.missingStreak = (r.missingStreak ?? 0) + 1;
      r.lastCheckedAt = todayIso();
      if (r.missingStreak >= 2) {
        r.status = "removed-confirmed-suspected";
        removedSuspectedCount++;
      } else {
        r.status = "url-change-suspected";
        urlChangeSuspectedCount++;
      }
    }
  }

  report.categories.push({
    category: "question-notice",
    categoryLabel: "一般質問 質問通告一覧",
    pageUrl: indexUrl,
    detailUrl,
    sessionTitle,
    status: "ok",
    detected: seenUrls.size,
    new: newCount,
    updated: updatedCount,
    unchanged: unchangedCount,
    removedSuspected: removedSuspectedCount,
    urlChangeSuspected: urlChangeSuspectedCount,
    needsReview: needsReviewCount,
    errors: errorCount,
    ...(noticeAnomaly ? { anomaly: noticeAnomaly } : {}),
  });
  console.log(
    `[sync-council-data] 質問通告一覧: 検出=${seenUrls.size} 新規=${newCount} 更新=${updatedCount} 変更なし=${unchangedCount} 要確認（議員特定不可）=${needsReviewCount} エラー=${errorCount}`
  );
}

/** 議員名簿ページの変更検知のみ行う（自動反映はしない）。 */
async function syncMemberRosterWatch({ records, report }) {
  const pageUrl = "https://www.city.nobeoka.miyazaki.jp/site/gikai/1455.html";
  console.log(`[sync-council-data] 議員名簿ページの変更検知を行います: ${pageUrl}`);
  let html;
  try {
    html = await fetchCitySiteText(pageUrl);
  } catch (e) {
    console.error(`[sync-council-data] 議員名簿ページの取得に失敗しました: ${e.message}`);
    report.categories.push({ category: "member-roster-watch", categoryLabel: "議員名簿（変更検知）", pageUrl, status: "fetch-error", error: e.message });
    return;
  }
  const body = extractMainBody(html).replace(/<script[\s\S]*?<\/script>/gi, "");
  const contentHash = sha256OfBuffer(Buffer.from(body, "utf8"));
  const existing = findRecord(records, "member-roster-watch", pageUrl);
  const changed = existing ? existing.fileHash !== contentHash : true;

  if (isDryRun) {
    report.categories.push({ category: "member-roster-watch", categoryLabel: "議員名簿（変更検知）", pageUrl, status: "ok", changed, note: "dry-run: 未保存" });
    return;
  }
  if (existing) {
    if (changed) {
      existing.fileHash = contentHash;
      existing.status = "要確認（変更検知）";
      existing.updatedAt = todayIso();
    }
    existing.lastCheckedAt = todayIso();
  } else {
    records.push({
      id: "member-roster-watch",
      category: "member-roster-watch",
      title: "議員名簿ページ（変更検知用ハッシュ）",
      sourceUrl: pageUrl,
      sourcePageUrl: pageUrl,
      fileHash: contentHash,
      status: "baseline",
      isOfficial: true,
      firstDetectedAt: todayIso(),
      lastCheckedAt: todayIso(),
      updatedAt: null,
      missingStreak: 0,
    });
  }
  report.categories.push({ category: "member-roster-watch", categoryLabel: "議員名簿（変更検知）", pageUrl, status: "ok", changed });
  console.log(`[sync-council-data] 議員名簿ページ: 変更検知=${changed ? "あり（要確認）" : "なし"}`);
}

function recordUnavailableCategories(report) {
  const notes = [
    {
      category: "question-memorandum",
      categoryLabel: "質問主意書・答弁書",
      status: "対象資料なし",
      note: "延岡市議会の公式サイトを実地調査したが、「質問主意書」という名称の制度・公開資料は確認できなかった。一般質問は本会議での口頭質問（質問通告一覧・会議録）のみが公式資料として存在する。",
    },
    {
      category: "committee-minutes",
      categoryLabel: "常任委員会・特別委員会の会議録",
      status: "未確認",
      note: "会議録検索システム（kensakusystem.jp）で本会議のCodeは確認済みだが、委員会分のCodeは未特定。誤ったCodeでの取得を避けるため、今回は対象外とした。",
    },
    {
      category: "petition-register",
      categoryLabel: "請願・陳情の個別一覧・審査結果",
      status: "対象資料なし",
      note: "/site/gikai/1429.html は制度説明・様式提供のみで、個別の請願・陳情一覧や審査結果を掲載する公開ページは確認できなかった。審査結果は審議結果PDF（既存のfetch-nobeoka-council-documents.mjsが扱う範囲）に含まれる場合がある。",
    },
  ];
  report.unavailableCategories = notes;
}

function markSuccess() {
  const localState = loadLocalState();
  const now = new Date().toISOString();
  localState.lastSuccessfulRunAt = now;
  saveLocalState(localState);
  console.log(`[sync-council-data] lastSuccessfulRunAtを更新しました: ${now}`);
}

async function main() {
  if (args.includes("--mark-success")) {
    markSuccess();
    return;
  }

  const localState = loadLocalState();
  const lastSuccessfulRunAt = lastSuccessArg ?? localState.lastSuccessfulRunAt;
  const gate = shouldRun({ force: isForce, lastSuccessfulRunAt });

  const report = {
    runAt: new Date().toISOString(),
    dryRun: isDryRun,
    forced: isForce,
    lastSuccessfulRunAt,
    hoursSinceLast: gate.hoursSinceLast,
    gateReason: gate.reason,
    ran: gate.run,
    allowedHosts: [...ALLOWED_HOSTS],
    categories: [],
    unavailableCategories: [],
  };

  if (!gate.run) {
    console.log(
      `[sync-council-data] 前回正常実行から${gate.hoursSinceLast?.toFixed(1)}時間しか経過していないため、対象外として終了します（120時間未満）。`
    );
    mkdirSync(reportsDir, { recursive: true });
    writeJson(reportPath, report);
    console.log("SYNC_RAN=false");
    return;
  }

  console.log(`[sync-council-data] 実行理由: ${gate.reason}（前回正常実行から${gate.hoursSinceLast === null ? "記録なし" : gate.hoursSinceLast.toFixed(1) + "時間"}）`);

  const records = readJson(watchedPath, []);
  const members = readJson(membersPath, []);

  await syncGenericListing({
    category: "session-schedule",
    categoryLabel: "会議日程",
    pageUrl: "https://www.city.nobeoka.miyazaki.jp/site/gikai/6758.html",
    records,
    report,
  });
  await syncGenericListing({
    category: "statement-resolution",
    categoryLabel: "意見書・決議",
    pageUrl: "https://www.city.nobeoka.miyazaki.jp/site/gikai/19435.html",
    records,
    report,
  });
  await syncGenericListing({
    category: "committee-activity-report",
    categoryLabel: "委員会活動報告書",
    pageUrl: "https://www.city.nobeoka.miyazaki.jp/site/gikai/43039.html",
    records,
    report,
  });
  await syncQuestionNotices({ records, report, members });
  await syncMemberRosterWatch({ records, report });
  recordUnavailableCategories(report);

  report.fetchStats = { ...fetchStats };

  if (!isDryRun) {
    writeJson(watchedPath, records);
  }

  mkdirSync(reportsDir, { recursive: true });
  writeJson(reportPath, report);

  // ローカル状態ファイルの更新（GitHub Actions実行履歴を主とするが、ローカル実行時の補助として保持する）。
  localState.lastAttemptAt = report.runAt;
  appendHistory(localState, {
    runAt: report.runAt,
    dryRun: isDryRun,
    forced: isForce,
    categories: report.categories.map((c) => ({ category: c.category, status: c.status, new: c.new, updated: c.updated, errors: c.errors })),
    fetchStats: report.fetchStats,
  });
  if (!isDryRun) saveLocalState(localState);

  const totalErrors = report.categories.reduce((sum, c) => sum + (c.errors ?? 0), 0);
  console.log(
    `[sync-council-data] 完了: カテゴリ数=${report.categories.length} 合計エラー=${totalErrors} 429=${fetchStats.count429} 403=${fetchStats.count403} 5xx=${fetchStats.count5xx}`
  );
  console.log("SYNC_RAN=true");

  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (summaryPath) {
    const lines = [
      "## 延岡市議会 自動巡回レポート",
      "",
      `- 実行日時: ${report.runAt}`,
      `- 実行理由: ${gate.reason}`,
      `- 前回正常実行からの経過: ${gate.hoursSinceLast === null ? "記録なし" : gate.hoursSinceLast.toFixed(1) + "時間"}`,
      "",
      "| カテゴリ | 検出 | 新規 | 更新 | 変更なし | 削除疑い | 要確認 | エラー |",
      "|---|---|---|---|---|---|---|---|",
      ...report.categories
        .filter((c) => c.status === "ok")
        .map(
          (c) =>
            `| ${c.categoryLabel} | ${c.detected ?? "-"} | ${c.new ?? "-"} | ${c.updated ?? "-"} | ${c.unchanged ?? "-"} | ${(c.removedSuspected ?? 0) + (c.urlChangeSuspected ?? 0)} | ${c.needsReview ?? 0} | ${c.errors ?? 0} |`
        ),
      "",
      `- 429/403/5xx: ${fetchStats.count429}/${fetchStats.count403}/${fetchStats.count5xx}`,
      "",
      "### 対象外・未確認のカテゴリ",
      ...report.unavailableCategories.map((c) => `- **${c.categoryLabel}**（${c.status}）: ${c.note}`),
      "",
    ];
    try {
      writeFileSync(summaryPath, `${lines.join("\n")}\n`, { flag: "a" });
    } catch {
      // Step Summaryへの書き込み失敗は致命的ではないため無視する。
    }
  }
}

// テストから htmlCellToText 等だけを読み込めるよう、直接実行されたときだけ main() を呼ぶ。
const samePath = (a, b) => (process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b);
if (process.argv[1] && samePath(resolve(process.argv[1]), fileURLToPath(import.meta.url))) {
  main().catch((e) => {
    console.error(`[sync-council-data] 予期しないエラーで中止しました: ${e.stack ?? e.message}`);
    console.log("SYNC_RAN=error");
    process.exitCode = 1;
  });
}
