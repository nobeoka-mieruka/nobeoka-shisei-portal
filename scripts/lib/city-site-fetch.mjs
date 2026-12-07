/**
 * 延岡市公式サイト（www.city.nobeoka.miyazaki.jp）等、本プロジェクトが定期巡回の対象とする
 * 公的機関サイト向けの低レベルfetchヘルパー。scripts/lib/minutes-source.mjsの適応型並列制御とは
 * 別に、こちらは単純な直列実行・固定間隔（DISPATCH_INTERVAL_MS）を基本とする
 * （公式サイトの通常ページ向けであり、会議録検索システムほど大量アクセスしないため）。
 *
 * 安全方針：
 * - 許可ドメイン外へは一切アクセスしない（リダイレクト先も検査する）。ALLOWED_HOSTSは
 *   実際に巡回する必要が生じた対象（src/data/archiveCrawlerTargets.jsonのurl）のホストのみを
 *   個別に追加すること。ワイルドカードや広いドメイン許可はしない。
 * - 429はRetry-Afterを尊重し、指数バックオフで再試行する。
 * - 403は連続再試行しない（1回失敗したら即座に諦める）。
 * - 5xxは最大2回まで再試行する。
 * - 通信エラー（タイムアウト・接続切断・名前解決失敗）は1回だけ再試行する。ただし通信エラーが
 *   続けて CIRCUIT_BREAKER_LIMIT 回起きた後は、サイト全体の障害とみなして再試行しない
 *   （障害時に巡回全体の実行時間が膨らみ、ジョブのタイムアウトで結果が残らなくなるのを防ぐ）。
 * - 直近の巡回設定は初期並列数2〜3（本モジュールは直列前提のため、呼び出し側で
 *   Promise.allを使わず順次awaitすることで実質的に並列数1として扱う）。
 */
import { createHash } from "node:crypto";

export const ALLOWED_HOSTS = new Set([
  "www.city.nobeoka.miyazaki.jp",
  "city.nobeoka.miyazaki.jp",
  // 2026-08-10追加：宮崎県公式サイト（延岡市選出の政治団体の政治資金収支報告書公表ページ、
  // TASK-016B pf-org-001の令和7年分公表待ちを自動検知するために追加）。
  "www.pref.miyazaki.lg.jp",
  // 2026-08-10追加：全国市議会議長会公式サイト（TASK-011「市議会議員報酬に関する調査結果」の
  // 最新年度版公表を自動検知するために追加。公的な業界団体の調査ページであり、市区町村サイトでは
  // ないが、TASK-011の再開条件として既に特定・利用しているURLのドメインのみを許可する）。
  "www.si-gichokai.jp",
]);
export const BASE_URL = "https://www.city.nobeoka.miyazaki.jp";
const USER_AGENT =
  "Nobeoka-Shisei-Portal/1.0 (Council data sync; +https://nobeoka-shisei-portal.pages.dev/about)";
const DISPATCH_INTERVAL_MS = 500;
const TIMEOUT_MS = 15000;
const BACKOFF_DELAYS_MS = [2000, 5000];
const NETWORK_RETRY_DELAY_MS = 3000;
export const CIRCUIT_BREAKER_LIMIT = 3;
/**
 * Phase306：1レスポンスあたりの上限サイズ。延岡市議会・市の公開PDFは大きいものでも数十MB未満のため、
 * これを超える応答は「想定外の内容（誤ったURL・巨大ファイルへの差し替え等）」として取り込まない。
 * Content-Lengthで事前に、読み込み後の実サイズで事後に、二重に確認する。
 */
export const MAX_RESPONSE_BYTES = 80 * 1024 * 1024;

export const stats = { checked: 0, count429: 0, count403: 0, count5xx: 0, errors: 0, networkRetries: 0 };

/** 続けて起きた通信エラーの回数（成功した応答で0に戻る）。 */
let consecutiveNetworkFailures = 0;

/** テスト用：通信エラーの連続回数を0に戻す。 */
export function resetNetworkFailureState() {
  consecutiveNetworkFailures = 0;
}

/**
 * 2026-12-07：ホストごとの下限（既定値より緩めることはない）。
 * 宮崎県サイト（政治資金収支報告書の公表ページ）は、1件ずつ・2秒以上の間隔で取得し、
 * 429 のときは Retry-After が短くても60秒以上待つ。
 */
export const HOST_POLICIES = {
  "www.pref.miyazaki.lg.jp": { minIntervalMs: 2000, min429BackoffMs: 60000 },
};

/** URLのホストに適用する下限（該当なしは既定値のまま）。 */
export function hostPolicy(url) {
  let host = "";
  try {
    host = new URL(url).hostname;
  } catch {
    // 不正なURLは isAllowedUrl で拒否されるため、ここでは既定値を返すだけ。
  }
  const p = HOST_POLICIES[host] ?? {};
  return {
    minIntervalMs: Math.max(DISPATCH_INTERVAL_MS, p.minIntervalMs ?? 0),
    min429BackoffMs: p.min429BackoffMs ?? 0,
  };
}

let lastDispatchAt = 0;

async function throttle(url) {
  // 直列実行が前提のため、直前の要求（ホストを問わない）からの経過時間で待つ（より安全側）。
  const wait = hostPolicy(url).minIntervalMs - (Date.now() - lastDispatchAt);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastDispatchAt = Date.now();
}

export function isAllowedUrl(url) {
  try {
    return ALLOWED_HOSTS.has(new URL(url).hostname);
  } catch {
    return false;
  }
}

export function resolveUrl(href, base = BASE_URL) {
  return new URL(href, base).toString();
}

export function sha256OfBuffer(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

/**
 * 変更検知（差分判定）用のハッシュ。単純にsha256OfBuffer(buffer)するだけでは、
 * Cloudflareのメールアドレス難読化機能（cdn-cgi/l/email-protection・data-cfemail属性）が
 * リクエストのたびにランダムな鍵で再エンコードするHTMLページで、ページの実際の表示内容が
 * 一切変わっていなくても毎回異なるハッシュになってしまう（誤検知の原因）ことが判明したため、
 * このランダム部分を固定のプレースホルダーへ正規化してからハッシュ化する。
 * バイナリ（PDF等）やこの機能を使っていないページには影響しない
 * （該当パターンが含まれない場合は元のバッファをそのままハッシュ化する）。
 */
export function sha256OfBufferForDiff(buffer) {
  let text;
  try {
    text = buffer.toString("utf8");
  } catch {
    return sha256OfBuffer(buffer);
  }
  if (!text.includes("cdn-cgi/l/email-protection") && !text.includes("data-cfemail=")) {
    return sha256OfBuffer(buffer);
  }
  const normalized = text
    .replace(/cdn-cgi\/l\/email-protection#[0-9a-f]+/gi, "cdn-cgi/l/email-protection#NORMALIZED")
    .replace(/data-cfemail="[0-9a-f]+"/gi, 'data-cfemail="NORMALIZED"');
  return createHash("sha256").update(normalized, "utf8").digest("hex");
}

/**
 * 許可ドメイン・タイムアウト・429/403/5xx処理付きのfetch。
 * @param {string} url
 * @param {{maxRetries5xx?: number, maxRetriesNetwork?: number, networkRetryDelayMs?: number}} [options]
 */
export async function fetchCitySite(url, options = {}) {
  const maxRetries5xx = options.maxRetries5xx ?? 2;
  const maxRetriesNetwork = options.maxRetriesNetwork ?? 1;
  const networkRetryDelayMs = options.networkRetryDelayMs ?? NETWORK_RETRY_DELAY_MS;
  let attemptNetwork = 0;
  if (!isAllowedUrl(url)) {
    throw new Error(`許可されていないドメインです（取得を中止しました）: ${url}`);
  }
  let attempt5xx = 0;
  for (;;) {
    await throttle(url);
    stats.checked++;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    let res;
    try {
      res = await fetch(url, {
        redirect: "follow",
        signal: controller.signal,
        headers: { "User-Agent": USER_AGENT },
      });
    } catch (e) {
      clearTimeout(timer);
      consecutiveNetworkFailures++;
      if (attemptNetwork < maxRetriesNetwork && consecutiveNetworkFailures < CIRCUIT_BREAKER_LIMIT) {
        attemptNetwork++;
        stats.networkRetries++;
        await new Promise((r) => setTimeout(r, networkRetryDelayMs));
        continue;
      }
      stats.errors++;
      throw new Error(`ネットワークエラー: ${e.message}`);
    }
    clearTimeout(timer);
    consecutiveNetworkFailures = 0;

    if (!isAllowedUrl(res.url || url)) {
      stats.errors++;
      throw new Error(`許可されていないドメインへリダイレクトされました: ${res.url}`);
    }

    if (res.status === 429) {
      stats.count429++;
      const retryAfterSec = Number(res.headers.get("retry-after"));
      const backoff = Math.max(
        Number.isFinite(retryAfterSec) && retryAfterSec > 0 ? retryAfterSec * 1000 : BACKOFF_DELAYS_MS[0],
        hostPolicy(url).min429BackoffMs,
      );
      await new Promise((r) => setTimeout(r, backoff));
      // 429は1回だけ待って再試行し、それでも429ならエラーとして呼び出し側に委ねる（連続再試行しない）。
      await throttle(url);
      // Phase306：再試行にも初回と同じタイムアウトとリダイレクト先ドメイン検査を適用する
      // （以前は再試行だけタイムアウト無し・リダイレクト先未検査だった）。
      const retryController = new AbortController();
      const retryTimer = setTimeout(() => retryController.abort(), TIMEOUT_MS);
      let retryRes;
      try {
        retryRes = await fetch(url, { redirect: "follow", signal: retryController.signal, headers: { "User-Agent": USER_AGENT } });
      } catch (e) {
        stats.errors++;
        throw new Error(`ネットワークエラー（429後の再試行）: ${e.message}`);
      } finally {
        clearTimeout(retryTimer);
      }
      if (!isAllowedUrl(retryRes.url || url)) {
        stats.errors++;
        throw new Error(`許可されていないドメインへリダイレクトされました: ${retryRes.url}`);
      }
      if (retryRes.status === 429) {
        stats.errors++;
        throw new Error("HTTP 429（再試行後も継続）");
      }
      res = retryRes;
    }

    if (res.status === 403) {
      stats.count403++;
      stats.errors++;
      throw new Error("HTTP 403（連続再試行はしません）");
    }

    if (res.status >= 500) {
      stats.count5xx++;
      if (attempt5xx < maxRetries5xx) {
        attempt5xx++;
        await new Promise((r) => setTimeout(r, BACKOFF_DELAYS_MS[Math.min(attempt5xx - 1, BACKOFF_DELAYS_MS.length - 1)]));
        continue;
      }
      stats.errors++;
      throw new Error(`HTTP ${res.status}（再試行上限に達しました）`);
    }

    if (!res.ok) {
      stats.errors++;
      throw new Error(`HTTP ${res.status} ${res.statusText}`);
    }

    const declaredLength = Number(res.headers.get("content-length"));
    if (Number.isFinite(declaredLength) && declaredLength > MAX_RESPONSE_BYTES) {
      stats.errors++;
      throw new Error(`応答サイズが上限を超えています（${declaredLength} bytes > ${MAX_RESPONSE_BYTES}）`);
    }

    return res;
  }
}

/** Phase306：Content-Lengthが無い・実際と異なる応答に備え、読み込み後の実サイズでも上限を確認する。 */
async function readBodyWithLimit(res) {
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > MAX_RESPONSE_BYTES) {
    stats.errors++;
    throw new Error(`応答サイズが上限を超えています（${buf.length} bytes > ${MAX_RESPONSE_BYTES}）`);
  }
  return buf;
}

export async function fetchCitySiteText(url) {
  const res = await fetchCitySite(url);
  const buf = await readBodyWithLimit(res);
  // 延岡市公式サイトの通常ページはUTF-8。
  return buf.toString("utf8");
}

export async function fetchCitySiteBuffer(url) {
  const res = await fetchCitySite(url);
  return readBodyWithLimit(res);
}

/** 本文に加え、変更検知に使う条件付きリクエスト用ヘッダー（ETag等）も返す。 */
export async function fetchCitySiteWithMeta(url) {
  const res = await fetchCitySite(url);
  const buffer = await readBodyWithLimit(res);
  return {
    buffer,
    // Phase306：呼び出し側が内容の形式（PDFか等）を検証できるよう、Content-Typeも返す。
    contentType: res.headers.get("content-type"),
    etag: res.headers.get("etag"),
    lastModified: res.headers.get("last-modified"),
    contentLength: res.headers.get("content-length"),
    // Phase249：301/302でURLが移動した場合に呼び出し側が検出できるよう、最終URLとリダイレクト有無を返す。
    // （ホストが許可ドメイン外へ移った場合は fetchCitySite 内で既に遮断済み。）
    finalUrl: res.url || url,
    redirected: Boolean(res.redirected),
  };
}
