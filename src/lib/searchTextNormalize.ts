/**
 * 公開資料の文字起こし検索（広報のべおか検索 /koho-search、公開資料検索 /documents/search）で
 * 共通に使う表記ゆれ正規化。もとは src/lib/kohoSearch.ts 内にあったものを、索引JSONを
 * 静的importしない独立モジュールへ切り出した（Node直接実行のテストや、索引を遅延読み込み
 * するページから、巨大なJSONを巻き込まずに使えるようにするため）。
 */

/**
 * 異体字の表記ゆれを吸収するための正規化マップ。旧字体・異体字を新字体（常用漢字）側へ
 * 寄せる。検索時に両方の表記でヒットするよう、クエリ・索引側の双方をこの関数で
 * 正規化してから比較する（異体字が一致するだけで別人と自動確定はしない。検索の
 * ヒット精度向上のみに使う）。
 */
const ITAIJI_MAP: Record<string, string> = {
  髙: "高",
  﨑: "崎",
  濵: "浜",
  澤: "沢",
  邉: "辺",
  邊: "辺",
  瀨: "瀬", // 早瀨（議員名の正式表記）／早瀬
  "\u{20BB7}": "吉", // 𠮷（つちよし）
};

export function normalizeItaiji(text: string): string {
  let result = text;
  for (const [from, to] of Object.entries(ITAIJI_MAP)) {
    result = result.split(from).join(to);
  }
  return result;
}

/** 全角数字を半角数字へ、全角英字を半角へ正規化する（検索の表記ゆれ吸収用）。 */
export function normalizeWidth(text: string): string {
  return text.replace(/[０-９Ａ-Ｚａ-ｚ]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0));
}

/** 半角カタカナを全角へ（濁点・半濁点の合成を含む）。検索語の「ﾃﾞｼﾞﾀﾙ」を「デジタル」として扱う。 */
export function normalizeHalfwidthKana(text: string): string {
  return text.replace(/[｡-ﾟ]+/g, (s) => s.normalize("NFKC"));
}

/**
 * 検索用の正規化。空白（半角・全角・改行）は取り除く。PDFの表から取り出した文字列は
 * 「1 2 月」「令和 8 年」のように字間に空白が入ることがあるため、空白の有無で検索漏れが
 * 起きないようにする（複数語のAND検索は、正規化の前に空白で語を分けてから行う）。
 */
export function normalizeForSearch(text: string): string {
  return normalizeWidth(normalizeItaiji(normalizeHalfwidthKana(text))).replace(/[\s　]+/g, "");
}

/** 元号年→西暦年（開始年）。changeYear=改元年（この年の1月1日は西暦=changeYear、そこから起算）。 */
const ERA_START_YEAR: Record<string, number> = {
  令和: 2018, // 令和1年=2019年 → 令和N年=2018+N
  平成: 1988, // 平成1年=1989年 → 平成N年=1988+N
  昭和: 1925, // 昭和1年=1926年 → 昭和N年=1925+N
};

/**
 * クエリ文字列に「令和6年」のような元号表記が含まれる場合、対応する西暦年
 * （例："2024年"）も含む検索語のリストを返す。西暦表記が含まれる場合は
 * 対応する元号表記も返す。一致する変換が無ければ元のクエリのみを返す。
 */
export function expandEraYearQuery(query: string): string[] {
  const results = new Set<string>([query]);
  const eraMatch = query.match(/(令和|平成|昭和)(\d{1,2})年/);
  if (eraMatch) {
    const [, era, numStr] = eraMatch;
    const western = ERA_START_YEAR[era] + Number(numStr);
    results.add(query.replace(eraMatch[0], `${western}年`));
  }
  const westernMatch = query.match(/(19|20)(\d{2})年/);
  if (westernMatch) {
    const westernYear = Number(westernMatch[0].replace("年", ""));
    for (const [era, startYear] of Object.entries(ERA_START_YEAR)) {
      const eraNum = westernYear - startYear;
      if (eraNum >= 1 && eraNum <= 64) {
        results.add(query.replace(westernMatch[0], `${era}${eraNum}年`));
      }
    }
  }
  return [...results];
}

/**
 * normalizeForSearchと同じ正規化を、正規化後の各文字が元の文字列のどこから来たかの
 * 対応表付きで行う。検索語のハイライト位置を元の文字列へ戻すために使う
 * （「𠮷」のようなサロゲートペアは正規化で1コード単位になるため、単純な添字の流用はできない）。
 */
export function normalizeForSearchWithMap(text: string): { normalized: string; originIndex: number[] } {
  let normalized = "";
  const originIndex: number[] = [];
  let i = 0;
  for (const ch of text) {
    const out = normalizeForSearch(ch);
    for (let k = 0; k < out.length; k++) originIndex.push(i);
    normalized += out;
    i += ch.length;
  }
  originIndex.push(text.length);
  return { normalized, originIndex };
}
