import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { getSeoForPath, type SeoResult } from "../lib/seo";
import { SITE_NAME } from "../config/site";

function upsertMeta(attr: "name" | "property", key: string, content: string): void {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute("content", content);
}

function upsertLink(rel: string, href: string): void {
  let el = document.head.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
  if (!el) {
    el = document.createElement("link");
    el.setAttribute("rel", rel);
    document.head.appendChild(el);
  }
  el.setAttribute("href", href);
}

/**
 * 現在のURL（location.pathname）に対応するSEO情報（title・meta description・canonical・OGP・
 * Twitter Card・robots）をまとめて設定する。ページ固有の値は各ページ側ではなく
 * src/lib/seo.ts・src/lib/seoDetail.ts の getSeoForPath 側で一元管理し、
 * ビルド時のプリレンダリングと同じ情報源を使う。
 *
 * Phase294（TASK-216）：各ページは描画時に既に getSeoForPath(location.pathname) を計算しているため、
 * その結果を引数で受け取る。このフックが詳細ページ用の導出（src/lib/seoDetail.ts。議案・発言・
 * 選挙等のデータを含む）を自前でimportすると、全ページ共通の初期ロードへそのデータが入るため。
 * 引数を省略した場合（404ページ・検索ページ）は静的ページ用の導出（src/lib/seo.ts）を使う。
 */
export function usePageTitle(seoForPage?: SeoResult): void {
  const location = useLocation();
  const seo = seoForPage ?? getSeoForPath(location.pathname);
  const { fullTitle, description, robots, canonical, image, ogType } = seo;

  useEffect(() => {
    document.title = fullTitle;

    upsertMeta("name", "description", description);
    upsertMeta("name", "robots", robots);
    upsertLink("canonical", canonical);

    upsertMeta("property", "og:title", fullTitle);
    upsertMeta("property", "og:description", description);
    upsertMeta("property", "og:url", canonical);
    upsertMeta("property", "og:image", image);
    upsertMeta("property", "og:type", ogType);
    upsertMeta("property", "og:site_name", SITE_NAME);
    upsertMeta("property", "og:locale", "ja_JP");

    upsertMeta("name", "twitter:card", "summary_large_image");
    upsertMeta("name", "twitter:title", fullTitle);
    upsertMeta("name", "twitter:description", description);
    upsertMeta("name", "twitter:image", image);
  }, [location.pathname, fullTitle, description, robots, canonical, image, ogType]);
}
