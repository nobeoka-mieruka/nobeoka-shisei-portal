/**
 * src/lib/publicNote.ts（公開用の注記への変換、Phase108〜110）のテスト。
 * 実データにある書き方を使い、内部調査記録だけが外れ、「未確認」という事実の文言は残ることを確かめる。
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { toPublicData, toPublicFile, toPublicNote } from "../src/lib/publicNote.ts";

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  void name;
}

test("再確認ログを外し、最終確認日だけを残す", () => {
  const src =
    "団体区分・提出先はいずれも確認中。令和7年分が公表され次第、内容を確認して更新する。 （2026-08-08再確認）公表ページを確認したところ未公表。BLOCKEDは解消していない。 （2026-08-15再確認）変化なし。";
  assert.equal(
    toPublicNote(src),
    "団体区分・提出先はいずれも確認中。令和7年分が公表され次第、内容を確認して更新する。（最終確認：2026年8月15日）",
  );
});
test("最新の区切りが「確認」（新しい事実）の場合は、その内容を日付つきで残す", () => {
  const src =
    "令和7年分は未公表のため、団体区分はいずれも確認中。 （2026-08-08再確認）変化なし。 （2026-10-01再確認）変化なし。 （2026-12-02確認）令和7年分が公表され、団体区分は資金管理団体と確認した。";
  assert.equal(
    toPublicNote(src),
    "令和7年分は未公表のため、団体区分はいずれも確認中。 （2026年12月2日確認）令和7年分が公表され、団体区分は資金管理団体と確認した。",
  );
});
test("「再確認」の区切りが無い注記（日付つきの確認だけ）は変えない", () => {
  const s = "開閉会日を登録した（2026-08-31確認）。";
  assert.equal(toPublicNote(s), s);
});
test("再確認ログしか無い注記は、最新の確認内容を残す", () => {
  assert.equal(toPublicNote("（2026-08-01再確認）古い。（2026-09-05再確認）公表は確認できなかった。"), "公表は確認できなかった。（最終確認：2026年9月5日）");
});
test("【YYYY-MM-DD再確認】の補足説明は本文を残し、見出しを日付に直す", () => {
  assert.equal(
    toPublicNote("登録している。 【2026-09-05再確認】公式名簿は前任期のもので、選任同意の構成は反映されていない。"),
    "登録している。 （2026年9月5日確認）公式名簿は前任期のもので、選任同意の構成は反映されていない。",
  );
});
test("区切りの前が作業番号だけなら、最新の確認内容を残す", () => {
  assert.equal(toPublicNote("TASK-12（2026-08-15再確認）：第108号の公開を確認した。"), "第108号の公開を確認した。（最終確認：2026年8月15日）");
});
test("UNRの参照を外し、未確認の文言は残す", () => {
  assert.equal(
    toPublicNote("環境委員会は統合過程が未確認のため今回は未登録（未確認項目UNR-050参照）。"),
    "環境委員会は統合過程が未確認のため今回は未登録。",
  );
  assert.equal(
    toPublicNote("議長は現時点で未収録・調査中（推測で埋めていない。当サイトの調査記録の未確認項目UNR-032参照）。"),
    "議長は現時点で未収録・調査中（推測で埋めていない）。",
  );
  assert.equal(toPublicNote("今回は未登録＝未確認項目UNR-050参照）。").includes("UNR"), false);
  assert.equal(toPublicNote("任期はUNR-012のとおり未確定。"), "任期は一次資料で確認できていない事項のとおり未確定。");
  assert.equal(
    toPublicNote("関連を確定できないため、2026-12-04までUNR（UNR-PF-20261204-01）としていたが、公式資料をあわせて登録した。"),
    "関連を確定できないため、2026-12-04まで未確認としていたが、公式資料をあわせて登録した。",
  );
  assert.equal(toPublicNote("候補一覧.md（UNR-PF-299-01）"), "候補一覧.md（一次資料で確認できていない事項）");
  assert.equal(toPublicNote("UNRECORDED は変えない"), "UNRECORDED は変えない");
});
test("BLOCKED を市民向けの言葉にする（BLOCKED_TECHNICAL 等の値は変えない）", () => {
  assert.equal(toPublicNote("BLOCKEDのまま。"), "資料取得待ちのまま。");
  assert.equal(toPublicNote("区分はBLOCKED_TECHNICAL。"), "区分はBLOCKED_TECHNICAL。");
});
test("Phase・TASK の番号を外す", () => {
  assert.equal(toPublicNote("開閉会日を登録した（Phase138、2026-08-31確認）。"), "開閉会日を登録した（これまでの確認作業、2026-08-31確認）。");
  assert.equal(toPublicNote("確認した（Phase138）。"), "確認した。");
  assert.equal(toPublicNote("TASK-174で確認。"), "当サイトの調査作業で確認。");
});
test("内部用語の無い文章は変えない", () => {
  const s = "延岡市の年度末基金残高（一般会計）を、決算書に基づいて掲載しています。";
  assert.equal(toPublicNote(s), s);
});
test("何度適用しても同じ結果（冪等）", () => {
  const s = "未登録（未確認項目UNR-050参照）。BLOCKED。（Phase12）（2026-08-15再確認）ログ";
  assert.equal(toPublicNote(toPublicNote(s)), toPublicNote(s));
});
test("toPublicData：注記のキーだけ変換し、監査用キーを外す", () => {
  const out = toPublicData({ id: "UNR-001", status: "BLOCKED", notes: "（未確認項目UNR-1参照）確認中", generatedFrom: "x", items: [{ note: "TASK-1", reviewedBy: "y" }] });
  assert.deepEqual(out, { id: "UNR-001", status: "BLOCKED", notes: "確認中", items: [{ note: "当サイトの調査作業" }] });
});

test("toPublicFile：集計にしか使わない内部台帳は、許可したキーだけを残す", () => {
  const raw = JSON.parse(readFileSync("src/data/blockedTaskClassification.json", "utf8"));
  const out = toPublicFile("blockedTaskClassification.json", raw);
  assert.equal(out.length, raw.length);
  assert.ok(out.every((e) => Object.keys(e).join() === "status"));
  assert.deepEqual(out.map((e) => e.status), raw.map((e) => e.status));
  // 対象外のファイルは toPublicData と同じ
  assert.deepEqual(toPublicFile("other.json", { notes: "TASK-1" }), { notes: "当サイトの調査作業" });
});

// 実データ全体：変換後の注記に内部用語が残らない
test("src/data の全注記で、変換後に BLOCKED・UNR・再確認ログ・Phase・TASK が残らない", () => {
  const dir = "src/data";
  const bad = [];
  for (const f of readdirSync(dir)) {
    if (!f.endsWith(".json")) continue;
    const data = toPublicData(JSON.parse(readFileSync(join(dir, f), "utf8")));
    const walk = (o, key) => {
      if (Array.isArray(o)) return o.forEach((v) => walk(v, key));
      if (o && typeof o === "object") return Object.entries(o).forEach(([k, v]) => walk(v, k));
      if (typeof o === "string" && ["notes", "note", "termNote", "verificationNote", "sourceNote", "description"].includes(key)) {
        if (/\bBLOCKED\b|UNR-\d|\d{4}-\d{2}-\d{2}再確認|\bTASK-\d|Phase ?\d/.test(o)) bad.push(`${f}:${key}: ${o.slice(0, 80)}`);
      }
    };
    walk(data);
  }
  assert.deepEqual(bad, []);
});

console.log(`[test-public-note] ${passed} tests passed`);
