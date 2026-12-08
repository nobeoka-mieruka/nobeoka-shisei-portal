/**
 * 自動更新で src/data の既存レコードが消えていないかを調べる（2026-12-08、自動更新の安全性強化）。
 *
 * 取得失敗・HTML構造の変化・解析の不具合などで、確認済みの既存データが消える（空配列で上書きされる、
 * レコードが抜け落ちる）ことを、PRを作る前に検出する。1件でも見つかれば RED とし、PRを作らない。
 * 公式サイトから資料が消えた場合も、既存の確認済みデータを自動で削除してはいけない（状態を変えるだけにする）。
 *
 * 判定（純粋関数。GitHub・gitには触れない）：
 *  - src/data 配下の JSON ファイルそのものの削除
 *  - JSON として読めなくなった
 *  - 配列の要素が id（無ければ sourceUrl）で照合できる場合：base にあった id が current に無い
 *  - 照合できない配列：要素数が減った
 *  - オブジェクトから、中身のある配列・オブジェクトの項目が消えた
 * 照合できた要素は、入れ子の配列（例：会期の documents・meetingDays）まで同じ規則で調べる。
 */

const MAX_FINDINGS = 50;

function keyOf(el) {
  if (el && typeof el === "object" && !Array.isArray(el)) {
    if (typeof el.id === "string" || typeof el.id === "number") return `id:${el.id}`;
    if (typeof el.sourceUrl === "string") return `url:${el.sourceUrl}`;
  }
  return null;
}

function hasContent(v) {
  if (Array.isArray(v)) return v.length > 0;
  if (v && typeof v === "object") return Object.keys(v).length > 0;
  return false;
}

function walk(base, current, path, out) {
  if (out.length >= MAX_FINDINGS) return;
  if (Array.isArray(base)) {
    if (!Array.isArray(current)) {
      if (base.length > 0) out.push({ path, kind: "array-replaced", detail: `配列（${base.length}件）が配列でなくなった` });
      return;
    }
    const keyed = base.length > 0 && base.every((el) => keyOf(el) !== null);
    if (keyed) {
      const cur = new Map();
      for (const el of current) {
        const k = keyOf(el);
        if (k !== null) cur.set(k, el);
      }
      for (const el of base) {
        const k = keyOf(el);
        if (!cur.has(k)) {
          out.push({ path, kind: "record-removed", detail: `${k.replace(/^(id|url):/, "")} が消えた` });
          if (out.length >= MAX_FINDINGS) return;
        } else {
          walk(el, cur.get(k), `${path}[${k}]`, out);
        }
      }
    } else if (current.length < base.length) {
      out.push({ path, kind: "array-shrunk", detail: `要素数が ${base.length} → ${current.length} に減った` });
    }
    return;
  }
  if (base && typeof base === "object") {
    if (!current || typeof current !== "object" || Array.isArray(current)) {
      if (hasContent(base)) out.push({ path, kind: "object-replaced", detail: "オブジェクトが別の型になった" });
      return;
    }
    for (const [k, v] of Object.entries(base)) {
      if (!(k in current) || current[k] === null || current[k] === undefined) {
        if (hasContent(v)) out.push({ path: `${path}.${k}`, kind: "field-removed", detail: "中身のある項目が消えた" });
        continue;
      }
      if (v && typeof v === "object") walk(v, current[k], `${path}.${k}`, out);
    }
  }
}

/**
 * 一次データから毎回作り直す派生ファイル（検索インデックス・集計）。元データの状態変更（公開→非表示等）に応じて
 * 項目が減るのは正常なため対象外とする（元データ側の消失はそちらで検出する）。
 */
const DERIVED_FILES = /(?:Index|IndexMeta)\.json$|\/(?:siteUpdate|dataQualitySummary|adminReviewQueue|photoDimensions)\.json$/;

/** 対象：src/data 配下の一次データの JSON だけ（reports/ の自動生成レポート・派生ファイルは対象外）。 */
export function isGuardedPath(path) {
  const p = path.replaceAll("\\", "/");
  return /^src\/data\/.+\.json$/.test(p) && !DERIVED_FILES.test(p);
}

/**
 * @param {{path: string, base: Buffer|string|null, current: Buffer|string|null}[]} changes
 * @returns {{path: string, kind: string, detail: string}[]}
 */
export function findRecordRemovals(changes) {
  const out = [];
  for (const c of changes) {
    if (!isGuardedPath(c.path) || c.base === null || c.base === undefined) continue;
    if (c.current === null || c.current === undefined) {
      out.push({ path: c.path, kind: "file-removed", detail: "データファイルが削除された" });
      continue;
    }
    let base;
    let current;
    try {
      base = JSON.parse(c.base.toString());
    } catch {
      continue; // 元が読めないファイルは判定しない
    }
    try {
      current = JSON.parse(c.current.toString());
    } catch {
      out.push({ path: c.path, kind: "invalid-json", detail: "JSONとして読めなくなった" });
      continue;
    }
    const before = out.length;
    walk(base, current, "", out);
    for (let i = before; i < out.length; i += 1) out[i] = { ...out[i], path: `${c.path}${out[i].path}` };
    if (out.length >= MAX_FINDINGS) break;
  }
  return out.slice(0, MAX_FINDINGS);
}
