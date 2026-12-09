/**
 * TASK-272：プロフィールページの政治資金セクション用に、政治家ごとのデータ（関連する政治団体・その報告書・調査状況）をビルド時に切り出す。
 * vite.config.ts の politicalFundProfilePlugin が、政治家ID → 本人分のデータの仮想モジュールを作る。
 * 切り出したデータに対しても politicalFundProfileCore.ts の判定（linkedOrganizationsFor など）が全件のときと同じ結果になるよう、
 * 本人に関係する団体・報告書・調査項目だけを残し、ほかの人の分は含めない。
 */
import { politicalFundDataset } from "./politicalFundProfile.ts";
import { linkedOrganizationsFor, recordedYears, type PoliticalFundDataset } from "./politicalFundProfileCore.ts";

/** 政治資金セクションを表示しうる政治家ID（団体の relatedMemberId・団体との紐付け・調査対象者）。 */
export function politicalFundProfileIds(): string[] {
  const ds = politicalFundDataset;
  const ids = new Set<string>();
  for (const o of ds.organizations) if (o.relatedMemberId) ids.add(o.relatedMemberId);
  for (const l of ds.survey.organizationLinks) ids.add(l.politicianId);
  for (const id of Object.keys(ds.survey.politicians)) ids.add(id);
  return [...ids].sort();
}

/** 本人分のデータ。該当がない政治家は空のデータ（判定は「関連団体未確認」等になり、全件のときと同じ）。 */
export function buildPoliticalFundProfileDataset(politicianId: string): PoliticalFundDataset {
  const ds = politicalFundDataset;
  const linked = linkedOrganizationsFor(ds, politicianId);
  const orgIds = new Set(linked.map((l) => l.organization.id));
  const survey = ds.survey;
  return {
    organizations: ds.organizations.filter((o) => orgIds.has(o.id)),
    reports: ds.reports.filter((r) => orgIds.has(r.organizationId)),
    allRecordedYears: recordedYears(ds),
    survey: {
      ...survey,
      organizationLinks: survey.organizationLinks.filter((l) => l.politicianId === politicianId),
      politicians: Object.prototype.hasOwnProperty.call(survey.politicians, politicianId)
        ? { [politicianId]: survey.politicians[politicianId] }
        : {},
      organizationFacts: Object.fromEntries(Object.entries(survey.organizationFacts).filter(([id]) => orgIds.has(id))),
    },
  };
}
