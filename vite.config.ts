import { defineConfig, runnerImport, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const projectRoot = path.dirname(fileURLToPath(import.meta.url))

/**
 * Phase294（TASK-216）：トップページの集計値（src/lib/homeSummary.ts の computeHomeSummary()）を
 * ビルド時にNode上で実行し、結果だけを仮想モジュール `virtual:home-summary` として埋め込む。
 *
 * トップページはエントリチャンクに含まれるため、集計のためだけに議案・一般質問・発言インデックス・
 * 更新履歴・財政アーカイブ等のJSON（合計約1.2MB）をブラウザへ送っていた。関数と入力データは
 * 同一のまま実行場所だけをビルド時へ移すため、表示値は変わらない。クライアント用ビルドと
 * プリレンダリング用のSSRビルド（vite build --ssr）の両方がこの設定を読むため、
 * プリレンダリング済みHTMLとハイドレーション時の値も一致する。
 */
export function homeSummaryPlugin(): Plugin {
  const virtualId = 'virtual:home-summary'
  const resolvedId = '\0' + virtualId
  const sourceFile = path.join(projectRoot, 'src/lib/homeSummary.ts')
  let dependencies = new Set<string>()
  return {
    name: 'nobeoka-home-summary',
    resolveId(id) {
      return id === virtualId ? resolvedId : undefined
    },
    async load(id) {
      if (id !== resolvedId) return undefined
      // configFile:false … このvite.config.ts自身を再読込みしない（プラグインの再帰実行を防ぐ）。
      const { module, dependencies: deps } = await runnerImport<{ computeHomeSummary(): unknown }>(sourceFile, {
        configFile: false,
        root: projectRoot,
        logLevel: 'error',
      })
      dependencies = new Set(deps.map((d) => path.resolve(projectRoot, d)))
      for (const dep of dependencies) this.addWatchFile(dep)
      return `export default ${JSON.stringify(module.computeHomeSummary())}`
    },
    // 開発サーバー：集計の入力データ・関数が変わったら仮想モジュールを作り直してページを再読込みする。
    hotUpdate({ file, server }) {
      if (!dependencies.has(path.resolve(file))) return
      const mod = this.environment.moduleGraph.getModuleById(resolvedId)
      if (mod) this.environment.moduleGraph.invalidateModule(mod)
      server.ws.send({ type: 'full-reload' })
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), homeSummaryPlugin()],
})
