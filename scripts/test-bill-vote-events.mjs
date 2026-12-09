// billVoteEvents.json（再議を含む採決の経過）の整合性テスト。
// - 議案ID・議員IDが存在する
// - 議員別の賛否は記名投票の採決だけが持つ（起立・異議の有無からは作らない）
// - 票数（投票総数・賛成・反対）と議員別の賛否の件数が一致し、同じ議員が重複しない
// - 既存の議案レコードに登録済みの記名投票とは、議員ごとに完全一致する
// - 確認の段階は「複数AI独立照合済み」で、照合方法を記録し、人による確認日を持たない（AIの照合を人の確認と表示しない）
import fs from 'node:fs';
const read = (p) => JSON.parse(fs.readFileSync(new URL(`../src/data/${p}`, import.meta.url), 'utf8'));
const data = read('billVoteEvents.json');
const bills = new Map(read('billVotes.json').map((b) => [b.id, b]));
const people = new Set([...read('members.json'), ...read('formerMembers.json')].map((p) => p.id));
let failures = 0;
const fail = (m) => { failures++; console.error('NG:', m); };

const ids = new Set();
for (const e of data.events) {
  if (ids.has(e.id)) fail(`イベントIDの重複 ${e.id}`);
  ids.add(e.id);
  const bill = bills.get(e.billId);
  if (!bill) { fail(`${e.id}: 議案ID ${e.billId} がありません`); continue; }
  if (e.billNumber !== bill.billNumber || e.billTitle !== bill.billTitle) fail(`${e.id}: 議案番号・件名が議案データと一致しません`);
  if (e.relatedBillId && !bills.has(e.relatedBillId)) fail(`${e.id}: 関連議案ID ${e.relatedBillId} がありません`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date)) fail(`${e.id}: 日付の形式`);
  if (!/^https:\/\/www\.kensakusystem\.jp\/nobeoka\//.test(e.sourceUrl)) fail(`${e.id}: 出典が公式の会議録検索システムではありません`);
  if (e.verificationStage !== 'multi-ai-collated' || e.collatedBy !== 'ai' || e.humanVerifiedAt !== null || !e.verificationMethod) fail(`${e.id}: 確認の段階（複数AIによる独立照合・人による確認なし）と照合方法の記録`);
  if (e.individualVotes) {
    if (e.method !== '記名投票') fail(`${e.id}: 記名投票以外の採決が議員別の賛否を持っています`);
    const t = e.tally;
    const yes = e.individualVotes.filter((v) => v.vote === 'approve').length;
    const no = e.individualVotes.filter((v) => v.vote === 'oppose').length;
    if (!t || t.yes !== yes || t.no !== no || t.totalVotes !== yes + no || t.present !== t.totalVotes) fail(`${e.id}: 票数と議員別の賛否が一致しません`);
    if (t && t.required !== Math.ceil((t.present * 2) / 3)) fail(`${e.id}: 3分の2の人数`);
    if (new Set(e.individualVotes.map((v) => v.memberId)).size !== e.individualVotes.length) fail(`${e.id}: 議員の重複`);
    for (const v of e.individualVotes) if (!people.has(v.memberId)) fail(`${e.id}: 議員ID ${v.memberId} がありません`);
    if (e.individualVotesInBillRecord) {
      const m = new Map(bill.memberVotes.map((v) => [v.memberId, v.vote]));
      if (m.size !== e.individualVotes.length || e.individualVotes.some((v) => m.get(v.memberId) !== v.vote)) fail(`${e.id}: 議案レコードの記名投票と一致しません`);
    }
  } else if (e.tally) fail(`${e.id}: 議員別の賛否がないのに票数があります`);
}
for (const id of Object.keys(data.outcomes)) {
  if (!bills.has(id)) fail(`最終結果: 議案ID ${id} がありません`);
  if (!data.events.some((e) => e.billId === id || e.relatedBillId === id)) fail(`最終結果: ${id} の採決の記録がありません`);
}
// 議案と会議録の採決箇所の対応付け（billMinutesVoteLinks.json）
const mv = read('billMinutesVoteLinks.json');
const MET = { 簡易採決: ['異議の有無（異議なし）'], 起立多数: ['起立（多数）'], 起立少数: ['起立（少数）'], 記名投票: ['記名投票'], 全会一致: ['異議の有無（異議なし）', '起立（全員）'], 採決なし: ['採決なし（みなし採択）'] };
for (const [id, v] of Object.entries(mv.links)) {
  const b = bills.get(id);
  if (!b) { fail(`採決箇所: 議案ID ${id} がありません`); continue; }
  const [meetingId, pos, mi, basis] = v;
  if (!/^[HR]\d{6}[A-Z]$/.test(meetingId) || !Number.isInteger(pos) || ![0, 1].includes(basis)) fail(`採決箇所: ${id} の形式`);
  const method = mv.methods[mi];
  if (!(MET[b.voteMethod] ?? []).includes(method)) fail(`採決箇所: ${id} の採決方法（${method}）が議案データ（${b.voteMethod}）と一致しません`);
}
// 討論の議案対応付け（議題が1件の議案だけの討論に限る）
for (const d of read('councilDebateSpeeches.json').speeches) {
  if (d.agendaBillId && !bills.has(d.agendaBillId)) fail(`討論 ${d.id}: 議案ID ${d.agendaBillId} がありません`);
  if (d.agendaBillId && d.agendaIsGroup) fail(`討論 ${d.id}: 一括議題の討論を1件の議案へ対応付けています`);
}
console.log(`採決箇所の対応付け ${Object.keys(mv.links).length}件`);
const rc = data.events.filter((e) => e.individualVotes);
console.log(`採決の記録 ${data.events.length}件（記名投票 ${rc.length}回・${rc.reduce((a, e) => a + e.individualVotes.length, 0)}票）`);
if (failures) { console.error(`${failures}件の不整合`); process.exit(1); }
console.log('OK: billVoteEvents');
