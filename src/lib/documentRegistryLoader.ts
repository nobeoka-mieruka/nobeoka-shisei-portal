import type { PoliticalFundOrganization, PoliticalFundReport } from "../types";
import type { DocumentPageTextExtraction } from "../types/documentRegistry";
import type { KohoNobeokaIssue } from "../types/kohoNobeoka";
import type { KohoOcrSearchEntry } from "../types/kohoSearch";
import { buildDocumentRegistry, type DocumentRegistry, type DocumentSearchPerson, type WatchedDocumentInput } from "./documentRegistry";

export interface LoadedDocumentRegistry {
  registry: DocumentRegistry;
  people: DocumentSearchPerson[];
  organizations: { id: string; name: string }[];
}

let cache: Promise<LoadedDocumentRegistry> | null = null;

/**
 * 公開資料検索（/documents/search）で使う索引一式を遅延読み込みする。
 * 各JSONは動的importのため、ページを開いたときだけ別チャンクとして取得され、
 * サイト全体の初期表示のJavaScriptには含まれない。
 */
export function loadDocumentRegistry(): Promise<LoadedDocumentRegistry> {
  if (!cache) {
    cache = Promise.all([
      import("../data/councilWatchedDocuments.json"),
      import("../data/kohoNobeokaIssues.json"),
      import("../data/kohoOcrSearchIndex.json"),
      import("../data/politicalFundReports.json"),
      import("../data/politicalFundOrganizations.json"),
      import("../data/documentPageTexts.json"),
      import("../data/members.json"),
      import("../data/formerMembers.json"),
    ]).then(([watched, kohoIssues, kohoOcr, pfReports, pfOrgs, pageTexts, members, formerMembers]) => {
      const organizations = pfOrgs.default as PoliticalFundOrganization[];
      const registry = buildDocumentRegistry({
        watchedDocuments: watched.default as WatchedDocumentInput[],
        kohoIssues: kohoIssues.default as KohoNobeokaIssue[],
        kohoOcrEntries: kohoOcr.default as KohoOcrSearchEntry[],
        politicalFundReports: pfReports.default as PoliticalFundReport[],
        politicalFundOrganizations: organizations,
        pageTextExtractions: pageTexts.default as DocumentPageTextExtraction[],
      });
      const people = [
        ...(members.default as { id: string; name: string; nameKana?: string | null }[]),
        ...(formerMembers.default as { id: string; name: string; nameKana?: string | null }[]),
      ].map((m) => ({ id: m.id, name: m.name, nameKana: m.nameKana ?? null }));
      return {
        registry,
        people,
        organizations: organizations
          .map((o) => ({ id: o.id, name: o.name }))
          .sort((a, b) => a.name.localeCompare(b.name, "ja")),
      };
    });
    cache.catch(() => {
      cache = null;
    });
  }
  return cache;
}
