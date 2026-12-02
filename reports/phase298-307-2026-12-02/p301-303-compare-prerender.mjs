// Phase301〜303：改善前distと改善後distのプリレンダリングHTMLを全件比較する。
// 比較前に正規化するもの（いずれも表示内容ではない）：
//   - アセットのハッシュ付きファイル名（/assets/xxx-HASH.js|css）
//   - <head> の Google Fonts 読込（Phase301で削除。<link>・切替用<script>・<noscript>）
//   - class属性中の "cv-auto"（Phase301で追加した content-visibility 用のクラス）
// 正規化後に差が残ったページは、本文テキスト（タグ除去）・<title>・meta・canonical・JSON-LD の
// どこが違うかを分類して出力する。
// 使い方: node p301-303-compare-prerender.mjs <beforeDist> <afterDist> <outJson>
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

const [, , beforeDir, afterDir, outJson] = process.argv;

function listHtml(dir, base = dir, out = []) {
  for (const e of readdirSync(dir)) {
    const p = path.join(dir, e);
    if (statSync(p).isDirectory()) {
      if (e === "assets") continue;
      listHtml(p, base, out);
    } else if (e.endsWith(".html")) out.push(path.relative(base, p).replace(/\\/g, "/"));
  }
  return out;
}

function normalize(html) {
  return html
    .replace(/\/assets\/([A-Za-z0-9_.-]+?)-[A-Za-z0-9_-]{8}\.(js|css)/g, "/assets/$1-HASH.$2")
    .replace(/\s*<link rel="preconnect" href="https:\/\/fonts[\s\S]*?<\/noscript>/, "")
    .replace(/class="([^"]*)"/g, (_, c) => `class="${c.split(/\s+/).filter((t) => t && t !== "cv-auto").join(" ")}"`);
}

const head = (html, re) => [...html.matchAll(re)].map((m) => m[0]).join("\n");
const bodyText = (html) => {
  const root = html.slice(html.indexOf('<div id="root">'));
  return root
    .replace(/<script[\s\S]*?<\/script>/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&[a-z#0-9]+;/g, (m) => m)
    .replace(/\s+/g, " ")
    .trim();
};

const beforeFiles = new Set(listHtml(beforeDir));
const afterFiles = new Set(listHtml(afterDir));
const onlyBefore = [...beforeFiles].filter((f) => !afterFiles.has(f));
const onlyAfter = [...afterFiles].filter((f) => !beforeFiles.has(f));
let identical = 0;
let identicalRaw = 0;
const differing = [];
for (const f of [...beforeFiles].filter((x) => afterFiles.has(x)).sort()) {
  const a = readFileSync(path.join(beforeDir, f), "utf8");
  const b = readFileSync(path.join(afterDir, f), "utf8");
  if (a === b) identicalRaw++;
  const na = normalize(a);
  const nb = normalize(b);
  if (na === nb) {
    identical++;
    continue;
  }
  const kinds = [];
  if (head(na, /<title>[\s\S]*?<\/title>/g) !== head(nb, /<title>[\s\S]*?<\/title>/g)) kinds.push("title");
  if (head(na, /<meta [^>]*>/g) !== head(nb, /<meta [^>]*>/g)) kinds.push("meta");
  if (head(na, /<link rel="canonical"[^>]*>/g) !== head(nb, /<link rel="canonical"[^>]*>/g)) kinds.push("canonical");
  if (head(na, /<script type="application\/ld\+json"[\s\S]*?<\/script>/g) !== head(nb, /<script type="application\/ld\+json"[\s\S]*?<\/script>/g)) kinds.push("jsonld");
  const ta = bodyText(na);
  const tb = bodyText(nb);
  if (ta !== tb) kinds.push("bodyText");
  if (kinds.length === 0) kinds.push("markupOnly");
  let firstDiff = null;
  if (ta !== tb) {
    let i = 0;
    while (i < ta.length && ta[i] === tb[i]) i++;
    firstDiff = { before: ta.slice(Math.max(0, i - 60), i + 120), after: tb.slice(Math.max(0, i - 60), i + 120) };
  } else {
    let i = 0;
    while (i < na.length && na[i] === nb[i]) i++;
    firstDiff = { before: na.slice(Math.max(0, i - 120), i + 160), after: nb.slice(Math.max(0, i - 120), i + 160) };
  }
  differing.push({ file: f, kinds, firstDiff });
}
const byKind = {};
for (const d of differing) for (const k of d.kinds) byKind[k] = (byKind[k] ?? 0) + 1;
const summary = {
  beforeCount: beforeFiles.size,
  afterCount: afterFiles.size,
  onlyBefore,
  onlyAfter,
  identicalRaw,
  identicalAfterNormalize: identical,
  differingCount: differing.length,
  differingByKind: byKind,
  differing,
};
writeFileSync(outJson, JSON.stringify(summary, null, 2));
console.log(JSON.stringify({ ...summary, differing: differing.slice(0, 40).map((d) => `${d.file} [${d.kinds.join(",")}]`) }, null, 1));
