#!/usr/bin/env node
/**
 * 指定管理者の指定議案（src/data/billVotes.json の「指定管理者の指定（…）」）を施設ごとにまとめ、
 * src/data/designatedManagers.json を作る。
 *
 *   node scripts/build-designated-managers.mjs <会議録からの対応付けJSON>
 *
 * - 施設名・議案番号・議決日・議決結果は、議案審議結果（公式PDF）から収録済みの billVotes.json による。
 * - 指定管理者（団体名）は、会議録の市長の提案理由説明に「〇〇の指定管理者に、△△を指定」と明記されているものだけ
 *   （会議録の本文は掲載しない。団体名と会議日・会議録へのリンクのみ）。議案書は市のサイトで公開されておらず、
 *   会議録で確認できない議案は「未確認」とする。
 * - 指定期間・指定管理料は公開資料で確認できないため収録しない（null）。議決日は指定の開始日ではない。
 * - 監査結果（src/data/auditReports.json）の財政援助団体等監査で、同じ施設の指定管理者として監査を受けた団体を
 *   独立した公式資料として併記する（監査の対象年度の管理者であり、議決の時期とは一致しない場合がある）。
 */
import { readFileSync, writeFileSync } from "node:fs";

const src = process.argv[2];
if (!src) { console.error("会議録からの対応付けJSONを指定してください"); process.exit(2); }
const minutes = new Map(JSON.parse(readFileSync(src, "utf8")).rows.map((r) => [r.billId, r]));
const bills = JSON.parse(readFileSync("src/data/billVotes.json", "utf8")).filter((b) => /^指定管理者の指定/.test(b.billTitle ?? ""));
const audits = JSON.parse(readFileSync("src/data/auditReports.json", "utf8")).documents;
const n = (s) => (s ?? "").normalize("NFKC").replace(/[\s　「」]/g, "").replace(/^延岡市/, "");

const auditMentions = audits
  .filter((d) => d.kind === "財政援助団体等監査報告書")
  .flatMap((d) => (d.targets ?? []).filter((t) => t.category === "指定管理者").map((t) => ({ facility: t.unit, organization: t.department, result: t.result, auditDocumentId: d.id, auditTitle: d.title, pdfUrl: d.pdfUrl })));

const designations = bills.map((b) => {
  const facility = b.billTitle.match(/^指定管理者の指定（(.+)）$/)?.[1] ?? b.billTitle;
  const m = minutes.get(b.id);
  const minutesUrl = (b.relatedDocumentUrls ?? []).find((u) => u.sourceType === "会議録")?.url ?? null;
  return {
    billId: b.id,
    billNumber: b.billNumber,
    session: b.session,
    facility,
    votingDate: b.votingDate,
    result: b.result,
    committee: b.committee ?? null,
    designee: m?.designee ?? null,
    designeeSource: m?.designee ? { kind: "会議録（市長の提案理由説明）", meetingDates: m.designeeSource.meetingDates, url: minutesUrl } : null,
    resultDocumentUrl: b.resultDocumentUrl ?? null,
    designationPeriod: null,
  };
});
designations.sort((a, b) => (b.votingDate ?? "").localeCompare(a.votingDate ?? "") || a.billId.localeCompare(b.billId));

// 施設ごとにまとめる（施設名の表記が同じもの）
const byFacility = new Map();
for (const d of designations) {
  const k = n(d.facility);
  if (!byFacility.has(k)) byFacility.set(k, { facility: d.facility, designations: [] });
  byFacility.get(k).designations.push(d);
}
const facilities = [...byFacility.values()].map((f) => {
  const k = n(f.facility);
  const mentions = auditMentions.filter((a) => n(a.facility).includes(k) || k.includes(n(a.facility)));
  return {
    id: `dm-${f.designations.at(-1).billId}`,
    facility: f.facility,
    latestDesignation: f.designations[0].billId,
    designations: f.designations,
    auditMentions: mentions,
  };
});
facilities.sort((a, b) => a.facility.localeCompare(b.facility, "ja"));

const data = {
  schemaVersion: 1,
  description:
    "延岡市議会で議決された「指定管理者の指定」の議案を施設ごとに整理したもの。指定管理者の団体名は、会議録の市長の提案理由説明に明記されたものだけを収録（議案書は市のサイトで公開されていない）。指定期間・指定管理料は公開資料で確認できないため未収録。議決日は指定の開始日ではない。",
  checkedAt: new Date().toISOString().slice(0, 10),
  totals: {
    bills: designations.length,
    withDesignee: designations.filter((d) => d.designee).length,
    facilities: facilities.length,
    auditCrossChecked: facilities.filter((f) => f.auditMentions.length > 0).length,
  },
  facilities,
};
writeFileSync("src/data/designatedManagers.json", JSON.stringify(data, null, 1) + "\n");
console.log(data.totals);
