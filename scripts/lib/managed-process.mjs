/**
 * 監査スクリプトが起動した子プロセス（vite preview 等）を、確実に後片付けするための共通部品。
 *
 * 背景（2026-12-08 計測）：Windows で `spawn("npx", [...], { shell: true })` の戻り値に
 * `server.kill()` を送ると、止まるのは cmd.exe だけで、その下の npx と vite 本体（node、計 約160MB）が
 * 残り続けていた。長時間の運用で積み上がり、メモリ不足の一因になっていた。
 *
 * 方針：
 * - vite は `node <vite>/bin/vite.js` として直接起動する（shell・npx を挟まない）。保持する PID が vite 本体になる。
 * - 止めるときは、そのPIDを根とするプロセスツリーだけを終了する
 *   （Windows：taskkill /PID <pid> /T /F、Linux/macOS：detached で作ったプロセスグループへ SIGTERM→SIGKILL）。
 * - このモジュールで起動したプロセスだけを対象にする。名前やポートで他のプロセスを探して止めることはしない。
 * - 正常終了・例外・未処理の Promise 拒否・Ctrl+C（SIGINT）・SIGTERM・SIGHUP・時間切れのすべてで止める。
 */
import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { dirname, join } from "node:path";

const isWindows = process.platform === "win32";

/** 起動中の子プロセス（このモジュールで起動したものだけ）。 */
const tracked = new Set();
let handlersInstalled = false;

/** プロセスツリーを同期的に終了する（exit ハンドラからも呼べるよう同期）。 */
export function killTree(child) {
  if (!child || child.pid == null) return;
  if (child.exitCode !== null || child.signalCode !== null) {
    tracked.delete(child);
    return;
  }
  try {
    if (isWindows) {
      spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
    } else {
      try {
        process.kill(-child.pid, "SIGTERM");
      } catch {
        child.kill("SIGTERM");
      }
    }
  } catch {
    try {
      child.kill();
    } catch {
      /* すでに終了している */
    }
  }
  tracked.delete(child);
}

/** 追跡中の子プロセスをすべて終了する。 */
export function killAllTracked() {
  for (const child of [...tracked]) killTree(child);
}

function installHandlers() {
  if (handlersInstalled) return;
  handlersInstalled = true;
  // 正常終了・process.exit()：同期処理しかできないため killTree は同期で書いている。
  process.on("exit", killAllTracked);
  for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) {
    process.once(sig, () => {
      killAllTracked();
      process.exit(sig === "SIGINT" ? 130 : 143);
    });
  }
  // 例外で落ちる場合も、子プロセスを止めてから終了コード1で終わる。
  process.once("uncaughtException", (err) => {
    console.error(err);
    killAllTracked();
    process.exit(1);
  });
  process.once("unhandledRejection", (err) => {
    console.error(err);
    killAllTracked();
    process.exit(1);
  });
}

/**
 * 子プロセスを起動し、終了時の後片付けの対象に登録する。
 * Linux/macOS では detached にしてプロセスグループを作り、グループごと止められるようにする。
 */
export function spawnTracked(command, args, options = {}) {
  installHandlers();
  const child = spawn(command, args, {
    stdio: "ignore",
    windowsHide: true,
    ...options,
    shell: false,
    detached: !isWindows,
  });
  tracked.add(child);
  child.once("exit", () => tracked.delete(child));
  return child;
}

/** プロジェクトの node_modules から vite の起動スクリプトの場所を求める。 */
export function resolveViteBin(root) {
  const require = createRequire(join(root, "package.json"));
  return join(dirname(require.resolve("vite/package.json")), "bin", "vite.js");
}

export function isPortFree(port, host = "localhost") {
  return new Promise((resolve) => {
    const srv = createServer();
    srv.once("error", () => resolve(false));
    srv.once("listening", () => srv.close(() => resolve(true)));
    srv.listen(port, host);
  });
}

async function waitForHttp(url, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(3000) });
      if (res.ok || res.status === 404) return true;
    } catch {
      /* 起動待ち */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

/**
 * dist/ を配信する vite preview を起動する。
 * 戻り値の stop() で止め、ポートが空いたことまで確認する（空かなければ警告だけ出す）。
 */
export async function startPreviewServer({ root, port, label = "preview", timeoutMs = 90000 }) {
  if (!(await isPortFree(port))) {
    throw new Error(
      `[${label}] ポート ${port} は使用中です。前回の監査の vite preview が残っていないか確認してください（自動では止めません）。`,
    );
  }
  const baseUrl = `http://localhost:${port}`;
  const child = spawnTracked(process.execPath, [resolveViteBin(root), "preview", "--port", String(port), "--strictPort"], {
    cwd: root,
  });
  let exited = false;
  child.once("exit", () => {
    exited = true;
  });
  const ok = await waitForHttp(`${baseUrl}/`, timeoutMs);
  if (!ok || exited) {
    killTree(child);
    throw new Error(`[${label}] vite preview が起動しませんでした（${baseUrl}）`);
  }
  const stop = async () => {
    killTree(child);
    for (let i = 0; i < 20; i += 1) {
      if (await isPortFree(port)) return true;
      await new Promise((r) => setTimeout(r, 250));
    }
    console.warn(`[${label}] 停止後もポート ${port} が解放されていません`);
    return false;
  };
  // kill() は同期（シグナル処理や exit 時に使う）。stop() はポートの解放まで待つ。
  return { baseUrl, pid: child.pid, stop, kill: () => killTree(child) };
}

/**
 * 処理全体の時間切れ。時間を過ぎたら子プロセスを止めて終了コード124で終わる。
 * 返り値の関数を呼ぶと解除する。タイマーはプロセスの終了を妨げない（unref）。
 */
export function installWatchdog(ms, label = "watchdog") {
  installHandlers();
  const t = setTimeout(() => {
    console.error(`[${label}] ${Math.round(ms / 1000)}秒を超えたため中断します`);
    killAllTracked();
    process.exit(124);
  }, ms);
  t.unref();
  return () => clearTimeout(t);
}
