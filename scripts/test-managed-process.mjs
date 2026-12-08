/**
 * scripts/lib/managed-process.mjs のテスト。
 * 「起動した子プロセスが、孫プロセスを含めて残らない」ことを、正常終了・例外・時間切れ・明示停止の各場合で確かめる。
 * 対象は、このテストが起動したプロセスだけ（PIDで確認する。名前で探したり止めたりしない）。
 * Windows・Linux の両方で動く。
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { killTree, spawnTracked } from "./lib/managed-process.mjs";

const libUrl = pathToFileURL(join(import.meta.dirname, "lib", "managed-process.mjs")).href;
const work = mkdtempSync(join(tmpdir(), "managed-process-test-"));
let passed = 0;

function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === "EPERM";
  }
}

async function waitUntil(fn, ms = 5000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (fn()) return true;
    await new Promise((r) => setTimeout(r, 100));
  }
  return fn();
}

/** 子（node）が孫（node、長時間待機）を起動し、孫のPIDをファイルへ書く。 */
function writeParentScript(name) {
  const pidFile = join(work, `${name}.pid`);
  const grandchild = "setTimeout(() => {}, 600000);";
  const child = `
    const { spawn } = require("node:child_process");
    const fs = require("node:fs");
    const g = spawn(process.execPath, ["-e", ${JSON.stringify(grandchild)}], { stdio: "ignore" });
    fs.writeFileSync(${JSON.stringify(pidFile)}, String(g.pid));
    setTimeout(() => {}, 600000);
  `;
  return { pidFile, child };
}

async function readPid(pidFile) {
  assert.ok(await waitUntil(() => {
    try {
      return Number(readFileSync(pidFile, "utf8")) > 0;
    } catch {
      return false;
    }
  }), `孫プロセスのPIDが書かれませんでした: ${pidFile}`);
  return Number(readFileSync(pidFile, "utf8"));
}

/** 別プロセスの「監査スクリプト役」を動かし、終わった後に子・孫が残っていないか調べる。 */
async function runScenario(name, ending) {
  const { pidFile, child } = writeParentScript(name);
  const childPidFile = join(work, `${name}.child.pid`);
  const script = join(work, `${name}.mjs`);
  writeFileSync(
    script,
    `
    import { writeFileSync } from "node:fs";
    import { spawnTracked, installWatchdog } from ${JSON.stringify(libUrl)};
    const c = spawnTracked(process.execPath, ["-e", ${JSON.stringify(child)}]);
    writeFileSync(${JSON.stringify(childPidFile)}, String(c.pid));
    await new Promise((r) => setTimeout(r, 1500));
    ${ending}
    `,
  );
  const res = spawnSync(process.execPath, [script], { encoding: "utf8", timeout: 30000 });
  const childPid = Number(readFileSync(childPidFile, "utf8"));
  const grandPid = await readPid(pidFile);
  assert.ok(await waitUntil(() => !isAlive(childPid)), `${name}: 子プロセス ${childPid} が残っています`);
  assert.ok(await waitUntil(() => !isAlive(grandPid)), `${name}: 孫プロセス ${grandPid} が残っています`);
  passed += 1;
  return res.status;
}

try {
  // 1. 明示的に killTree：子と孫の両方が止まる。
  {
    const { pidFile, child } = writeParentScript("direct");
    const c = spawnTracked(process.execPath, ["-e", child]);
    const grandPid = await readPid(pidFile);
    assert.ok(isAlive(c.pid) && isAlive(grandPid));
    killTree(c);
    assert.ok(await waitUntil(() => !isAlive(c.pid)), "direct: 子プロセスが残っています");
    assert.ok(await waitUntil(() => !isAlive(grandPid)), "direct: 孫プロセスが残っています");
    passed += 1;
  }
  // 2. 正常終了（後片付けを書き忘れても exit 時に止まる）。
  assert.equal(await runScenario("normal-exit", "process.exit(0);"), 0);
  // 3. 例外（uncaughtException）。終了コードは1。
  assert.equal(await runScenario("exception", "throw new Error('test');"), 1);
  // 4. Promise の拒否（unhandledRejection）。終了コードは1。
  assert.equal(await runScenario("rejection", "Promise.reject(new Error('test')); await new Promise((r) => setTimeout(r, 2000));"), 1);
  // 5. 時間切れ（watchdog）。終了コードは124。
  assert.equal(await runScenario("timeout", "installWatchdog(500, 'test'); await new Promise((r) => setTimeout(r, 10000));"), 124);
  console.log(`[test-managed-process] ${passed} tests passed`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
