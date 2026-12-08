/**
 * 自動更新の「既存データ消失」検出（scripts/auto-update/bot-pr/shrink-guard.mjs）のテスト。
 * - レコードの消失（id・sourceUrl）、照合できない配列の縮小、中身のある項目の消失、ファイル削除、JSON破損 → 検出
 * - 状態の変更（公開→非表示）、要約の書き換え、レコードの追加、派生ファイル（検索インデックス）・レポート → 検出しない
 * - 実データ：現在の councilSessions.json を基準に、会期1件・会議日1件を消すと検出する
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { findRecordRemovals, isGuardedPath } from "./auto-update/bot-pr/shrink-guard.mjs";

let n = 0;
const ok = (c, m) => {
  n += 1;
  assert.ok(c, m);
};
const J = (v) => Buffer.from(JSON.stringify(v));
const find = (path, base, current) => findRecordRemovals([{ path, base: base === null ? null : J(base), current: current === null ? null : J(current) }]);

const P = "src/data/councilSessions.json";
const base = [
  { id: "s1", title: "A", documents: [{ id: "d1", status: "published" }, { id: "d2", status: "published" }], meetingDays: [{ id: "md1" }], tags: ["x", "y"] },
  { id: "s2", title: "B", documents: [] },
];

ok(find(P, base, base).length === 0, "変更なし → 検出しない");
ok(find(P, base, [{ ...base[0], title: "A2", summary: "新しい要約" }, base[1]]).length === 0, "内容の書き換え → 検出しない");
ok(find(P, base, [{ ...base[0], documents: [{ id: "d1", status: "removedPendingReview" }, base[0].documents[1]] }, base[1]]).length === 0, "状態の変更（公開→非表示）→ 検出しない");
ok(find(P, base, [...base, { id: "s3" }]).length === 0, "追加 → 検出しない");

const r1 = find(P, base, [base[0]]);
ok(r1.length === 1 && r1[0].kind === "record-removed" && r1[0].detail.includes("s2"), "会期の消失（id）→ 検出");
const r2 = find(P, base, [{ ...base[0], documents: [base[0].documents[0]] }, base[1]]);
ok(r2.length === 1 && r2[0].detail.includes("d2"), "入れ子の資料の消失 → 検出");
ok(find(P, base, [{ ...base[0], meetingDays: [] }, base[1]]).some((r) => r.detail.includes("md1")), "会議日の空配列での上書き → 検出");
ok(find(P, base, [{ ...base[0], tags: ["x"] }, base[1]]).some((r) => r.kind === "array-shrunk"), "照合できない配列の縮小 → 検出");
const { meetingDays: _m, ...noDays } = base[0];
void _m;
ok(find(P, base, [noDays, base[1]]).some((r) => r.kind === "field-removed"), "中身のある項目の消失 → 検出");
ok(find(P, base, []).length === 2, "空配列での全体上書き → すべて検出");
ok(find(P, base, null)[0]?.kind === "file-removed", "データファイルの削除 → 検出");
ok(findRecordRemovals([{ path: P, base: J(base), current: Buffer.from("{broken") }])[0]?.kind === "invalid-json", "JSONの破損 → 検出");
ok(find("src/data/x.json", [{ sourceUrl: "https://a" }, { sourceUrl: "https://b" }], [{ sourceUrl: "https://a" }])[0]?.detail.includes("https://b"), "sourceUrl で照合");

ok(!isGuardedPath("src/data/searchIndex.json") && !isGuardedPath("src/data/billVotesIndex.json"), "検索インデックス等の派生ファイルは対象外");
ok(!isGuardedPath("reports/question-transcript-publication.json"), "reports/ の自動生成レポートは対象外");
ok(isGuardedPath("src/data/councilSessions.json") && isGuardedPath("src/data/billVotes.json"), "一次データは対象");

// 実データでの確認
const real = JSON.parse(readFileSync(P, "utf8"));
ok(find(P, real, real).length === 0, "実データ：変更なしなら検出しない");
ok(find(P, real, real.slice(1)).length === 1, "実データ：会期1件の消失を検出");
const withDay = real.findIndex((s) => (s.meetingDays ?? []).length > 0);
const cut = real.map((s, i) => (i === withDay ? { ...s, meetingDays: s.meetingDays.slice(1) } : s));
ok(find(P, real, cut).length === 1, "実データ：会議日1件の消失を検出");

console.log(`[test-shrink-guard] ${n} checks passed`);
