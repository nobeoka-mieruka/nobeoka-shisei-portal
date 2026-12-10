import { defineConfig, runnerImport, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { toPublicFile } from './src/lib/publicNote.ts'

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
        plugins: [publicDataNotesPlugin()],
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

/**
 * Phase302・303：ビルド時にNode上で関数を実行し、結果（JSON）だけを仮想モジュールとして埋め込む汎用プラグイン。
 * homeSummaryPlugin と同じ仕組み（runnerImport）を、複数の仮想モジュール・接頭辞付きIDへ広げたもの。
 *
 * - sourceFile のモジュールはビルド1回につき1度だけ読み込み、各仮想モジュールの生成に使い回す。
 * - クライアント用ビルドとプリレンダリング用SSRビルドの両方がこの設定を読むため、
 *   プリレンダリング済みHTMLとハイドレーション時のデータは一致する。
 * - 開発サーバーでは入力データ・関数の変更時に仮想モジュールを作り直してページを再読込みする。
 */
interface BuildTimeModuleOptions<M> {
  name: string
  /** projectRoot からの相対パス。 */
  sourceFile: string
  /** 仮想モジュールIDなら生成用のキー（任意の文字列）を、対象外なら undefined を返す。 */
  match(id: string): string | undefined
  /** 読み込んだ sourceFile のモジュールとキーから、仮想モジュールのソースコードを返す。 */
  render(module: M, key: string): string
}

export function buildTimeModulePlugin<M>(options: BuildTimeModuleOptions<M>): Plugin {
  const sourceFile = path.join(projectRoot, options.sourceFile)
  let loaded: Promise<{ module: M; dependencies: Set<string> }> | undefined
  const loadedIds = new Set<string>()
  const getModule = () => {
    // configFile:false … このvite.config.ts自身を再読込みしない（プラグインの再帰実行を防ぐ）。
    loaded ??= runnerImport<M>(sourceFile, { configFile: false, root: projectRoot, logLevel: 'error', plugins: [publicDataNotesPlugin()] }).then(
      ({ module, dependencies }) => ({
        module,
        dependencies: new Set(dependencies.map((d) => path.resolve(projectRoot, d))),
      }),
    )
    return loaded
  }
  return {
    name: options.name,
    resolveId(id) {
      return options.match(id) === undefined ? undefined : '\0' + id
    },
    async load(id) {
      if (!id.startsWith('\0')) return undefined
      const key = options.match(id.slice(1))
      if (key === undefined) return undefined
      const { module, dependencies } = await getModule()
      for (const dep of dependencies) this.addWatchFile(dep)
      loadedIds.add(id)
      return options.render(module, key)
    },
    // 開発サーバー：入力データ・関数が変わったら仮想モジュールを作り直してページを再読込みする。
    async hotUpdate({ file, server }) {
      if (!loaded) return
      const { dependencies } = await loaded
      if (!dependencies.has(path.resolve(file))) return
      loaded = undefined
      for (const id of loadedIds) {
        const mod = this.environment.moduleGraph.getModuleById(id)
        if (mod) this.environment.moduleGraph.invalidateModule(mod)
      }
      server.ws.send({ type: 'full-reload' })
    },
  }
}

/**
 * Phase302：/questions/ の確認済み一般質問アーカイブ（src/lib/questionsArchive.ts）。
 * councilSpeechSummaries.json（約4.7MB）をブラウザへ送らず、一覧・絞り込みに必要な値だけを埋め込む。
 * キーワード検索用の本文（質問項目の件名・要旨）は別の仮想モジュールにし、ページ側で遅延読み込みする。
 */
export function questionsArchivePlugin(): Plugin {
  type M = { computeQuestionsArchive(): unknown; computeQuestionsArchiveSearchTexts(): unknown }
  return buildTimeModulePlugin<M>({
    name: 'nobeoka-questions-archive',
    sourceFile: 'src/lib/questionsArchive.ts',
    match: (id) =>
      id === 'virtual:questions-archive' ? 'list' : id === 'virtual:questions-archive-search' ? 'search' : undefined,
    render: (m, key) =>
      `export default ${JSON.stringify(key === 'list' ? m.computeQuestionsArchive() : m.computeQuestionsArchiveSearchTexts())}`,
  })
}

/**
 * Phase303：/members/:id の議員詳細（src/lib/memberDetailData.ts）。
 * 議員ごとに表示に必要なデータだけを算出して `virtual:member-detail:<id>` に分け、
 * `virtual:member-detail-loaders` が id → 動的import の対応表を持つ（ページは開いた議員の分だけ読み込む）。
 */
/**
 * TASK-272：プロフィールページの政治資金セクション用の、政治家ID → 本人分の政治資金データ（src/lib/politicalFundProfileData.ts）。
 * 収支報告書の全件（約600KB）をプロフィールページへ送らない。
 */
export function politicalFundProfilePlugin(): Plugin {
  type M = { politicalFundProfileIds(): string[]; buildPoliticalFundProfileDataset(id: string): unknown }
  const prefix = 'virtual:political-fund-profile:'
  return buildTimeModulePlugin<M>({
    name: 'nobeoka-political-fund-profile',
    sourceFile: 'src/lib/politicalFundProfileData.ts',
    match: (id) =>
      id === 'virtual:political-fund-profile-loaders' ? '' : id.startsWith(prefix) ? id.slice(prefix.length) : undefined,
    render: (m, key) => {
      if (key === '') {
        const entries = m
          .politicalFundProfileIds()
          .map((pid) => `  ${JSON.stringify(pid)}: () => import(${JSON.stringify(prefix + pid)}),`)
        return `export default {\n${entries.join('\n')}\n}`
      }
      return `export default ${JSON.stringify(m.buildPoliticalFundProfileDataset(key))}`
    },
  })
}

/**
 * TASK-272：議会活動の一覧（/council-activity）の表示データ（src/lib/councilActivityPageData.ts）。
 * 会議録の要約・議案の賛否の全件（合わせて約8MB）を一覧ページへ送らない。比較用の活動記録は議員ごとに分ける。
 */
export function councilActivityPagePlugin(): Plugin {
  type M = { buildCouncilActivityPageData(): unknown; councilActivityRecordIds(): string[]; buildCouncilActivityRecord(id: string): unknown }
  const recordPrefix = 'virtual:council-activity-record:'
  return buildTimeModulePlugin<M>({
    name: 'nobeoka-council-activity-page',
    sourceFile: 'src/lib/councilActivityPageData.ts',
    match: (id) =>
      id === 'virtual:council-activity-page'
        ? 'page'
        : id === 'virtual:council-activity-record-loaders'
          ? 'loaders'
          : id.startsWith(recordPrefix)
            ? 'record:' + id.slice(recordPrefix.length)
            : undefined,
    render: (m, key) => {
      if (key === 'page') return `export default ${JSON.stringify(m.buildCouncilActivityPageData())}`
      if (key === 'loaders') {
        const entries = m
          .councilActivityRecordIds()
          .map((id) => `  ${JSON.stringify(id)}: () => import(${JSON.stringify(recordPrefix + id)}),`)
        return `export default {\n${entries.join('\n')}\n}`
      }
      return `export default ${JSON.stringify(m.buildCouncilActivityRecord(key.slice('record:'.length)))}`
    },
  })
}

/** TASK-272：市長のページの「市長提出議案」欄（src/lib/mayorSubmittedBillsSummary.ts）。議案の賛否の全件を送らない。 */
export function mayorSubmittedBillsPlugin(): Plugin {
  type M = { buildMayorSubmittedBillsSummary(): unknown }
  return buildTimeModulePlugin<M>({
    name: 'nobeoka-mayor-submitted-bills',
    sourceFile: 'src/lib/mayorSubmittedBillsSummary.ts',
    match: (id) => (id === 'virtual:mayor-submitted-bills' ? 'summary' : undefined),
    render: (m) => 'export default ' + JSON.stringify(m.buildMayorSubmittedBillsSummary()),
  })
}

export function memberDetailPlugin(): Plugin {
  type M = { memberDetailIds(): string[]; buildMemberDetailData(id: string): unknown }
  const prefix = 'virtual:member-detail:'
  return buildTimeModulePlugin<M>({
    name: 'nobeoka-member-detail',
    sourceFile: 'src/lib/memberDetailData.ts',
    match: (id) =>
      id === 'virtual:member-detail-loaders' ? '' : id.startsWith(prefix) ? id.slice(prefix.length) : undefined,
    render: (m, key) => {
      if (key === '') {
        const entries = m
          .memberDetailIds()
          .map((memberId) => `  ${JSON.stringify(memberId)}: () => import(${JSON.stringify(prefix + memberId)}),`)
        return `export default {\n${entries.join('\n')}\n}`
      }
      return `export default ${JSON.stringify(m.buildMemberDetailData(key))}`
    },
  })
}

/**
 * TASK-272：テーマ一覧（/themes）の集計（src/lib/themeAggregates.ts）。councilSpeechSummaries.json を一覧ページへ送らない。
 */
export function themeAggregatesPlugin(): Plugin {
  type M = { computeThemeAggregates(): unknown }
  return buildTimeModulePlugin<M>({
    name: 'nobeoka-theme-aggregates',
    sourceFile: 'src/lib/themeAggregates.ts',
    match: (id) => (id === 'virtual:theme-aggregates' ? 'all' : undefined),
    render: (m) => `export default ${JSON.stringify(m.computeThemeAggregates())}`,
  })
}

/**
 * TASK-272：元議員一覧（/members/former）の一般質問・発言の件数（src/lib/formerMemberSpeechCounts.ts）。
 */
export function formerMemberSpeechCountsPlugin(): Plugin {
  type M = { computeFormerMemberSpeechCounts(): unknown }
  return buildTimeModulePlugin<M>({
    name: 'nobeoka-former-member-speech-counts',
    sourceFile: 'src/lib/formerMemberSpeechCounts.ts',
    match: (id) => (id === 'virtual:former-member-speech-counts' ? '' : undefined),
    render: (m) => `export default ${JSON.stringify(m.computeFormerMemberSpeechCounts())}`,
  })
}

/**
 * TASK-272：執行部の答弁一覧（/executive-answers）の一覧データ（src/lib/executiveAnswersData.ts）。
 */
export function executiveAnswersPlugin(): Plugin {
  type M = { computeExecutiveAnswers(): unknown }
  return buildTimeModulePlugin<M>({
    name: 'nobeoka-executive-answers',
    sourceFile: 'src/lib/executiveAnswersData.ts',
    match: (id) => (id === 'virtual:executive-answers' ? '' : undefined),
    render: (m) => `export default ${JSON.stringify(m.computeExecutiveAnswers())}`,
  })
}

/**
 * TASK-272：データ収録状況（/data-status）の、大きなデータを使う集計（src/lib/dataStatusHeavy.ts）。
 */
export function dataStatusHeavyPlugin(): Plugin {
  type M = { computeDataStatusHeavy(): unknown }
  return buildTimeModulePlugin<M>({
    name: 'nobeoka-data-status-heavy',
    sourceFile: 'src/lib/dataStatusHeavy.ts',
    match: (id) => (id === 'virtual:data-status-heavy' ? '' : undefined),
    render: (m) => `export default ${JSON.stringify(m.computeDataStatusHeavy())}`,
  })
}

/**
 * TASK-272：テーマ詳細（/themes/:slug）の一般質問（src/lib/themeSpeeches.ts）。テーマごとに該当する発言だけを
 * `virtual:theme-speeches:<slug>` に分け、`virtual:theme-speeches-loaders` が slug → 動的import の対応表を持つ。
 */
export function themeSpeechesPlugin(): Plugin {
  type M = { themeSlugs(): string[]; themeSpeechMatches(slug: string): unknown }
  const prefix = 'virtual:theme-speeches:'
  return buildTimeModulePlugin<M>({
    name: 'nobeoka-theme-speeches',
    sourceFile: 'src/lib/themeSpeeches.ts',
    match: (id) => (id === 'virtual:theme-speeches-loaders' ? '' : id.startsWith(prefix) ? id.slice(prefix.length) : undefined),
    render: (m, key) => {
      if (key === '') {
        const entries = m.themeSlugs().map((slug) => `  ${JSON.stringify(slug)}: () => import(${JSON.stringify(prefix + slug)}),`)
        return `export default {\n${entries.join('\n')}\n}`
      }
      return `export default ${JSON.stringify(m.themeSpeechMatches(key))}`
    },
  })
}

/**
 * TASK-272：一般質問・質疑の詳細（/members/:memberId/questions/:speechId）の議員別データ（src/lib/memberSpeechDetailData.ts）。
 * 議員ごとに公開済みの質問・質疑だけを `virtual:member-speech-detail:<id>` に分け、
 * `virtual:member-speech-detail-loaders` が id → 動的import の対応表を持つ。
 */
export function memberSpeechDetailPlugin(): Plugin {
  type M = { memberSpeechDetailIds(): string[]; buildMemberSpeechDetail(id: string): unknown }
  const prefix = 'virtual:member-speech-detail:'
  return buildTimeModulePlugin<M>({
    name: 'nobeoka-member-speech-detail',
    sourceFile: 'src/lib/memberSpeechDetailData.ts',
    match: (id) =>
      id === 'virtual:member-speech-detail-loaders' ? '' : id.startsWith(prefix) ? id.slice(prefix.length) : undefined,
    render: (m, key) => {
      if (key === '') {
        const entries = m
          .memberSpeechDetailIds()
          .map((memberId) => `  ${JSON.stringify(memberId)}: () => import(${JSON.stringify(prefix + memberId)}),`)
        return `export default {\n${entries.join('\n')}\n}`
      }
      return `export default ${JSON.stringify(m.buildMemberSpeechDetail(key))}`
    },
  })
}

/**
 * TASK-272：議案詳細（/bills/votes/:id）の会期別データ（src/lib/billDetailData.ts）。
 * 会期ごとに、その会期の議案と関連情報だけを `virtual:bill-detail:<sessionId>` に分け、
 * `virtual:bill-detail-loaders` が会期ID → 動的import の対応表を持つ。議案データ全体をブラウザへ送らない。
 */
export function billDetailPlugin(): Plugin {
  type M = { billDetailSessionIds(): string[]; buildBillDetailSession(id: string): unknown }
  const prefix = 'virtual:bill-detail:'
  return buildTimeModulePlugin<M>({
    name: 'nobeoka-bill-detail',
    sourceFile: 'src/lib/billDetailData.ts',
    match: (id) => (id === 'virtual:bill-detail-loaders' ? '' : id.startsWith(prefix) ? id.slice(prefix.length) : undefined),
    render: (m, key) => {
      if (key === '') {
        const entries = m.billDetailSessionIds().map((sid) => `  ${JSON.stringify(sid)}: () => import(${JSON.stringify(prefix + sid)}),`)
        return `export default {\n${entries.join('\n')}\n}`
      }
      return `export default ${JSON.stringify(m.buildBillDetailSession(key))}`
    },
  })
}

/**
 * TASK-265・266：企業プロフィール（src/lib/companyProfileData.ts）。
 * 企業ごとの集計結果だけを `virtual:company-profile:<id>` に分け、`virtual:company-profile-loaders` が
 * id → 動的import の対応表を持つ。一覧（/companies）は `virtual:company-list`。明細JSON全体をブラウザへ送らない。
 */
export function companyProfilePlugin(): Plugin {
  type M = {
    companyIds(): string[]
    buildCompanyProfile(id: string): unknown
    buildCompanyList(): unknown
  }
  const prefix = 'virtual:company-profile:'
  return buildTimeModulePlugin<M>({
    name: 'nobeoka-company-profile',
    sourceFile: 'src/lib/companyProfileData.ts',
    match: (id) =>
      id === 'virtual:company-profile-loaders'
        ? ''
        : id === 'virtual:company-list'
          ? '#list'
          : id.startsWith(prefix)
            ? id.slice(prefix.length)
            : undefined,
    render: (m, key) => {
      if (key === '#list') return `export default ${JSON.stringify(m.buildCompanyList())}`
      if (key === '') {
        const entries = m
          .companyIds()
          .map((companyId) => `  ${JSON.stringify(companyId)}: () => import(${JSON.stringify(prefix + companyId)}),`)
        return `export default {\n${entries.join('\n')}\n}`
      }
      return `export default ${JSON.stringify(m.buildCompanyProfile(key))}`
    },
  })
}

/**
 * 入札結果（src/lib/bidResultsData.ts）。一覧の初回表示用の集計は `virtual:bid-results-summary`、
 * 年度ごとの全件は `virtual:bid-results-year:<年度>`（`virtual:bid-results-loaders` が年度 → 動的import の対応表）。
 */
export function bidResultsPlugin(): Plugin {
  type M = {
    bidResultYears(): number[]
    buildBidResultYear(fy: number): unknown
    buildBidResultsSummary(): unknown
  }
  const prefix = 'virtual:bid-results-year:'
  return buildTimeModulePlugin<M>({
    name: 'nobeoka-bid-results',
    sourceFile: 'src/lib/bidResultsData.ts',
    match: (id) =>
      id === 'virtual:bid-results-loaders'
        ? ''
        : id === 'virtual:bid-results-summary'
          ? '#summary'
          : id.startsWith(prefix)
            ? id.slice(prefix.length)
            : undefined,
    render: (m, key) => {
      if (key === '#summary') return `export default ${JSON.stringify(m.buildBidResultsSummary())}`
      if (key === '') {
        const entries = m.bidResultYears().map((fy) => `  ${JSON.stringify(String(fy))}: () => import(${JSON.stringify(prefix + fy)}),`)
        return `export default {\n${entries.join('\n')}\n}`
      }
      return `export default ${JSON.stringify(m.buildBidResultYear(Number(key)))}`
    },
  })
}

/** TASK-272：財政ページ（src/lib/financePageData.ts）。年度データのうち健全化判断比率の表示に使う項目だけ。 */
export function financePagePlugin(): Plugin {
  type M = { buildFinancePageYears(): unknown }
  return buildTimeModulePlugin<M>({
    name: 'nobeoka-finance-page',
    sourceFile: 'src/lib/financePageData.ts',
    match: (id) => (id === 'virtual:finance-page-years' ? '' : undefined),
    render: (m) => `export default ${JSON.stringify(m.buildFinancePageYears())}`,
  })
}

/** 監査結果（src/lib/auditReportsData.ts）。一覧ページ用に整理した結果を `virtual:audit-reports` に入れる。 */
export function auditReportsPlugin(): Plugin {
  type M = { buildAuditReports(): unknown }
  return buildTimeModulePlugin<M>({
    name: 'nobeoka-audit-reports',
    sourceFile: 'src/lib/auditReportsData.ts',
    match: (id) => (id === 'virtual:audit-reports' ? '' : undefined),
    render: (m) => `export default ${JSON.stringify(m.buildAuditReports())}`,
  })
}

/**
 * Phase108〜110：公開するJavaScriptに、src/data の内部調査記録（再確認ログ・BLOCKED・UNR・Phase・TASK、
 * 監査用の generatedFrom・reviewedBy・_comment）を含めない。
 * リポジトリの src/data は変更しない（調査記録として残す）。ビルド時に import された JSON にだけ
 * src/lib/publicNote.ts の toPublicData を適用する。クライアント用ビルドとSSRビルドの両方に効くため、
 * プリレンダリング済みHTMLとハイドレーション時の文字列は一致する。
 */
export function publicDataNotesPlugin(): Plugin {
  const dataDir = path.join(projectRoot, 'src', 'data') + path.sep
  return {
    name: 'nobeoka-public-data-notes',
    enforce: 'pre',
    transform(code, id) {
      const file = path.normalize(id.split('?')[0])
      if (!file.startsWith(dataDir) || !file.endsWith('.json')) return undefined
      return { code: JSON.stringify(toPublicFile(path.basename(file), JSON.parse(code))), map: null }
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    publicDataNotesPlugin(),
    react(),
    tailwindcss(),
    homeSummaryPlugin(),
    questionsArchivePlugin(),
    memberDetailPlugin(),
    politicalFundProfilePlugin(),
    councilActivityPagePlugin(),
    mayorSubmittedBillsPlugin(),
    companyProfilePlugin(),
    bidResultsPlugin(),
    auditReportsPlugin(),
    financePagePlugin(),
    themeAggregatesPlugin(),
    themeSpeechesPlugin(),
    dataStatusHeavyPlugin(),
    executiveAnswersPlugin(),
    formerMemberSpeechCountsPlugin(),
    memberSpeechDetailPlugin(),
    billDetailPlugin(),
  ],
  build: {
    rolldownOptions: {
      output: {
        /**
         * 2026-12-10：React・React Router（全ページ共通のライブラリ）を独立したチャンクへ分ける。
         *
         * vite 8.4（rolldown 1.4）からは、エントリが静的importする共通チャンクをエントリへ統合する
         * 最適化（experimental.chunkOptimization.mergeCommonChunks）が以前より広く効くようになり、
         * 従来は index・usePageTitle・react-router・jsx-runtime の4つに分かれていた初期ロードのJSが
         * 1つ（gzip 143KB）にまとまった。合計量は変わらないが、1ファイルが大きいと
         * scripts/check-bundle-size.mjs の「最大チャンク」基準を超え、アプリのコードを1行直すだけで
         * ライブラリ部分を含む全体を再ダウンロードさせることになる。
         * ライブラリはアプリのコードより更新頻度が低いため、明示的に分けてキャッシュを効かせる。
         * SSRビルド（scripts/prerender.mjs）ではnode_modulesが外部扱いのため、このグループは何も捕まえない。
         */
        codeSplitting: {
          groups: [
            {
              name: 'vendor-react',
              test: /[\\/]node_modules[\\/](react|react-dom|scheduler|react-router|react-router-dom|cookie|set-cookie-parser)[\\/]/,
            },
          ],
        },
      },
    },
  },
})
