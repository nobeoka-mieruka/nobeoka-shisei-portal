// 出典付き回答の根拠の指紋（SHA-256 の先頭16文字）を public/data/answer-evidence.json に書く。
// サーバー（functions/api/answer.ts）は、ブラウザが送った根拠がこの指紋と一致するときだけ生成AIへ渡す。
// 対象はサイト内検索の公開データだけ（会議録の本文など非公開のデータは含まない）。
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { evidenceCanonical } from "../src/lib/answerCore.ts";

const ROOT = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const entries = JSON.parse(readFileSync(join(ROOT, "src/data/searchIndex.json"), "utf8"));
const hashes = {};
for (const e of entries) {
  const canon = evidenceCanonical({ id: e.id, title: e.title ?? "", description: e.description ?? "", date: e.date ?? "", body: e.content ?? "", url: e.url ?? "" });
  hashes[e.id] = createHash("sha256").update(canon, "utf8").digest("hex").slice(0, 16);
}
mkdirSync(join(ROOT, "public/data"), { recursive: true });
writeFileSync(join(ROOT, "public/data/answer-evidence.json"), JSON.stringify({ v: 1, count: entries.length, hashes }) + "\n");
console.log(`[answer-evidence] ${entries.length}件の指紋を書き出しました`);
