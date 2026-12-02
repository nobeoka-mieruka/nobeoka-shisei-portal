import { useEffect } from "react";
import { Link } from "react-router-dom";
import type { DataCorrection } from "../types/dataCorrection";
import { formatJapaneseDate } from "../config/site";
import {
  DATA_CORRECTION_KIND_DESCRIPTION,
  countDataCorrectionsByKind,
  dataCorrectionKindLabel,
} from "../lib/dataCorrections";

interface DataCorrectionLogProps {
  /** 訂正日の新しい順に並べ替え済みの訂正記録。 */
  entries: DataCorrection[];
}

/** 更新履歴ページに置く「データの訂正記録」。訂正前後の値・理由・一次資料・影響範囲を項目ごとに示す。 */
export function DataCorrectionLog({ entries }: DataCorrectionLogProps) {
  const counts = countDataCorrectionsByKind(entries);

  // 更新履歴の「訂正前と訂正後の値を見る」から #correction-… へ移動したとき、該当の記録を開いて表示する。
  useEffect(() => {
    const openFromHash = () => {
      const hash = window.location.hash;
      if (!hash.startsWith("#correction-")) return;
      const details = document.getElementById(hash.slice(1))?.querySelector("details");
      if (details) details.open = true;
    };
    openFromHash();
    window.addEventListener("hashchange", openFromHash);
    return () => window.removeEventListener("hashchange", openFromHash);
  }, []);
  return (
    <section
      id="corrections"
      aria-labelledby="corrections-heading"
      className="scroll-mt-4 rounded-xl bg-surface-container-low p-4 shadow-e1 sm:p-5"
    >
      <h2 id="corrections-heading" className="text-base font-semibold text-on-surface">
        データの訂正記録
      </h2>
      <p className="mt-2 text-sm leading-relaxed text-on-surface">
        掲載していた値や説明に誤りがあり訂正したものを、訂正前と訂正後の値、理由、確認した一次資料、影響したページとともに記録しています。誤りの所在は次の2つに分けて示します。
      </p>
      <dl className="mt-2 space-y-2 text-sm leading-relaxed">
        <div>
          <dt className="font-semibold text-on-surface">当サイトの誤り（{counts["当サイトの誤り"]}件）</dt>
          <dd className="text-on-surface-variant">{DATA_CORRECTION_KIND_DESCRIPTION["当サイトの誤り"]}</dd>
        </div>
        <div>
          <dt className="font-semibold text-on-surface">
            公式資料の訂正・差し替え（{counts["公式資料の訂正・差し替え"]}件）
          </dt>
          <dd className="text-on-surface-variant">
            {DATA_CORRECTION_KIND_DESCRIPTION["公式資料の訂正・差し替え"]}
            {counts["公式資料の訂正・差し替え"] === 0 && "現在、該当する記録はありません。"}
          </dd>
        </div>
      </dl>

      <ul className="mt-3 space-y-2">
        {entries.map((entry) => (
          <li key={entry.id} id={`correction-${entry.id}`} className="scroll-mt-4">
            <details className="rounded-lg bg-surface-container px-3 py-2">
              <summary className="flex min-h-11 cursor-pointer flex-col justify-center gap-1 rounded text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
                <span className="font-medium text-on-surface">{entry.target}</span>
                <span className="flex flex-wrap items-center gap-2 text-xs text-on-surface-variant">
                  <span>訂正日：{formatJapaneseDate(entry.correctedDate)}</span>
                  <span className="rounded-full bg-surface-container-high px-2.5 py-0.5 font-semibold text-on-surface">
                    {dataCorrectionKindLabel(entry)}
                  </span>
                </span>
              </summary>
              <div className="mt-2 space-y-3 pb-1 text-sm leading-relaxed text-on-surface">
                <div>
                  <h3 className="text-xs font-semibold text-on-surface-variant">訂正した内容</h3>
                  <ul className="mt-1 space-y-1.5">
                    {entry.changes.map((change) => (
                      <li key={change.item} className="break-words">
                        <span className="font-medium">{change.item}</span>
                        <span className="block text-on-surface-variant">
                          訂正前：{change.before}
                          <span aria-hidden="true"> → </span>
                          <span className="sr-only">、</span>
                          訂正後：<span className="font-semibold text-on-surface">{change.after}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
                {entry.officialRevision && (
                  <div>
                    <h3 className="text-xs font-semibold text-on-surface-variant">公式資料の訂正・差し替え</h3>
                    <p className="mt-1">
                      {entry.officialRevision.publisher}「{entry.officialRevision.revisedDocumentTitle}」
                      {entry.officialRevision.revisionDate &&
                        `（${formatJapaneseDate(entry.officialRevision.revisionDate)}）`}
                    </p>
                  </div>
                )}
                <div>
                  <h3 className="text-xs font-semibold text-on-surface-variant">訂正理由</h3>
                  <p className="mt-1">{entry.reason}</p>
                </div>
                <div>
                  <h3 className="text-xs font-semibold text-on-surface-variant">影響範囲</h3>
                  <p className="mt-1">{entry.impactScope}</p>
                </div>
                <div>
                  <h3 className="text-xs font-semibold text-on-surface-variant">確認した一次資料</h3>
                  <ul className="mt-1 space-y-1">
                    {entry.primarySources.map((source) => (
                      <li key={`${source.title}-${source.url ?? ""}`} className="break-words">
                        {source.url ? (
                          <a
                            href={source.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-primary underline underline-offset-2"
                          >
                            {source.title}
                            <span className="sr-only">（新しいタブで開きます）</span>
                          </a>
                        ) : (
                          <span>{source.title}</span>
                        )}
                        {source.location && <span className="text-on-surface-variant">（{source.location}）</span>}
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="flex flex-wrap gap-2">
                  {entry.affectedPages.map((page) => (
                    <Link
                      key={page.path}
                      to={page.path}
                      className="inline-flex min-h-11 items-center rounded-full bg-primary-container px-4 py-2 text-sm font-medium text-on-primary-container transition hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                    >
                      {page.label}を見る
                    </Link>
                  ))}
                </div>
              </div>
            </details>
          </li>
        ))}
      </ul>
    </section>
  );
}
