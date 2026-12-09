/**
 * 委員会名から委員会を引く軽いモジュール（committees.json だけを読み込む）。
 * src/lib/committees.ts は議案データ等の大きなJSONも読み込むため、名前の照合だけが必要なページ
 * （議案詳細・審査の流れ）はこちらを使う（TASK-272）。
 */
import committeesData from "../data/committees.json";
import type { Committee } from "../types";

const committees = committeesData as Committee[];

export function getCommitteeByName(name: string): Committee | undefined {
  // 議員の所属欄は「厚生教育委員会（委員長）」のように役職を括弧書きで添えているため、括弧書きを除いて照合する。
  const bare = name.replace(/（[^）]*）$/, "").trim();
  return committees.find((c) => c.name === name || c.name === bare);
}
