/**
 * Dataset 構造化データ（JSON-LD）の検証。scripts/validate-seo.mjs（ビルド）と
 * scripts/test-dataset-jsonld-check.mjs（境界値テスト）から使う。
 *
 * 2026-12-08、Search Console「項目 description の文字列長が無効です」への対応で追加。
 * 違反は2種類に分けて返す（どちらもビルドを失敗させる）：
 * - google：Google の Dataset の要件（https://developers.google.com/search/docs/appearance/structured-data/dataset）
 *   name・description は必須、description は50〜5,000文字。
 * - portal：当サイト独自の品質基準（前後の空白、HTMLタグ、未展開の値、同じページ内の name 重複、
 *   ページ間の説明文の使い回し、url が当サイトの絶対URLであること）。
 * 短い説明文を機械的に水増しする処理は持たない（検出して止めるだけ）。
 */

export const DATASET_DESCRIPTION_MIN = 50;
export const DATASET_DESCRIPTION_MAX = 5000;

/** JSON-LD オブジェクトの @type を配列で返す（文字列・配列どちらにも対応）。 */
export function typesOf(data) {
  if (!data || typeof data !== "object") return [];
  const t = data["@type"];
  if (!t) return [];
  return Array.isArray(t) ? t : [t];
}

/** @graph・hasPart など、入れ子になった Dataset もすべて集める。 */
export function collectDatasets(obj, path, out = [], seen = new Set()) {
  if (!obj || typeof obj !== "object" || seen.has(obj)) return out;
  seen.add(obj);
  if (Array.isArray(obj)) {
    obj.forEach((v, i) => collectDatasets(v, `${path}[${i}]`, out, seen));
    return out;
  }
  if (typesOf(obj).includes("Dataset")) out.push({ path, data: obj });
  for (const [k, v] of Object.entries(obj)) {
    if (v && typeof v === "object") collectDatasets(v, `${path}.${k}`, out, seen);
  }
  return out;
}

/**
 * 複数ページにまたがる検証の状態（説明文の使い回しの検出用）。
 * @param {{ siteUrl: string }} options
 */
export function createDatasetChecker({ siteUrl }) {
  const descriptionPages = new Map();
  let count = 0;

  /**
   * 1ページ分の JSON-LD（{ id, data } の配列）を検証し、違反の配列を返す。
   * @returns {{ level: "google" | "portal", message: string }[]}
   */
  function checkPage(entries, label) {
    const problems = [];
    const google = (message) => problems.push({ level: "google", message });
    const portal = (message) => problems.push({ level: "portal", message });
    const namesOnPage = new Set();
    for (const entry of entries) {
      for (const { path, data } of collectDatasets(entry.data, entry.id ?? "(no id)")) {
        count += 1;
        const where = `[${label}] Dataset（${path}）`;
        const name = data.name;
        if (typeof name !== "string" || name.trim() === "") {
          google(`${where}のnameがありません（必須）`);
        } else if (namesOnPage.has(name)) {
          portal(`${where}：同じname「${name}」のDatasetが同じページに重複しています`);
        } else {
          namesOnPage.add(name);
        }
        const desc = data.description;
        if (typeof desc !== "string" || desc.trim() === "") {
          google(`${where}のdescriptionがありません（必須）`);
        } else {
          const len = [...desc.trim()].length;
          if (len < DATASET_DESCRIPTION_MIN || len > DATASET_DESCRIPTION_MAX) {
            google(
              `${where}のdescriptionが${len}文字です（Googleの要件：${DATASET_DESCRIPTION_MIN}〜${DATASET_DESCRIPTION_MAX}文字）。データの内容・範囲・出典に即した説明文に直してください（意味のない文字の追加は不可）`,
            );
          }
          if (desc !== desc.trim()) portal(`${where}のdescriptionの前後に空白があります`);
          if (/<[a-z/!][^>]*>/i.test(desc)) portal(`${where}のdescriptionにHTMLタグが含まれています`);
          if (/undefined|null|NaN|\$\{/.test(desc)) portal(`${where}のdescriptionに未展開の値（undefined・null・NaN・\${）が含まれています`);
          const firstPage = descriptionPages.get(desc);
          if (firstPage && firstPage !== label) {
            portal(`${where}のdescriptionが ${firstPage} と同じ文章です（データセットごとに個別の説明文にしてください）`);
          } else {
            descriptionPages.set(desc, label);
          }
        }
        if (data.url !== undefined && (typeof data.url !== "string" || !data.url.startsWith(`${siteUrl}/`))) {
          portal(`${where}のurlが当サイトの絶対URLではありません（${String(data.url)}）`);
        }
      }
    }
    return problems;
  }

  return { checkPage, count: () => count };
}

/** HTML から JSON-LD を取り出す。不正な JSON は invalid に入れる。 */
export function extractJsonLdBlocks(html) {
  const entries = [];
  const invalid = [];
  for (const m of html.matchAll(/<script type="application\/ld\+json"(?:\s+id="([^"]*)")?[^>]*>([\s\S]*?)<\/script>/g)) {
    const [, id, raw] = m;
    try {
      entries.push({ id, data: JSON.parse(raw) });
    } catch {
      invalid.push(id ?? null);
    }
  }
  return { entries, invalid };
}
