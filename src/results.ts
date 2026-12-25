// テストランナーの結果ファイルを、照合に使う共通の形に読み替える。
// 形式は中身から見分ける: Vitest の JSON reporter、Playwright の JSON reporter、e2e（e2e.com）の report.json、
// cargo test の出力（テキスト）

import { existsSync, readFileSync, realpathSync } from 'node:fs'
import path from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { loadCrate, locateTest, splitTestName } from './rust.ts'

export type Runner = 'vitest' | 'playwright' | 'e2e' | 'cargo'

export type TestResult = {
  /** テストファイルの実体の絶対パス */
  file: string
  /** describe の入れ子とテストのタイトル（外側から順に） */
  names: string[]
  status: 'passed' | 'failed' | 'skipped'
}

export type ResultSet = {
  runner: Runner
  source: string
  tests: TestResult[]
  /** テストがすべて結果に出ているはずのファイル。ここのテストが見つからなければ unknown、ほかは not-run */
  files: Set<string>
  /** 結果を読み切れなかったファイル。cfg で外れることのあるテストも、見つからなければ unknown にする */
  unread: Set<string>
  /** どのファイルのテストか分からない結果の名前。これかもしれないテストも、見つからなければ unknown にする */
  unlocated: string[][]
  warnings: string[]
}

const realPath = (p: string) => {
  const abs = path.resolve(p)
  return existsSync(abs) ? realpathSync(abs) : abs
}

/** 相対パスを、候補のディレクトリのうち実在するものから解決する */
const resolveFrom = (file: string, bases: string[]) => {
  if (path.isAbsolute(file)) return realPath(file)
  const hit = bases.map((b) => path.resolve(b, file)).find((p) => existsSync(p))
  return realPath(hit ?? path.resolve(bases[0], file))
}

type VitestJson = {
  testResults: {
    name: string
    assertionResults: {
      ancestorTitles: string[]
      title: string
      status: string
    }[]
  }[]
}

type PlaywrightSuite = {
  title: string
  file?: string
  specs?: {
    title: string
    file: string
    tests: { status: string }[]
  }[]
  suites?: PlaywrightSuite[]
}
type PlaywrightJson = {
  config: { rootDir?: string }
  suites: PlaywrightSuite[]
}

type E2eJson = {
  schemaVersion: string
  run: { results: { titlePath: string[]; file: string; status: string }[] }
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null

const fromVitest = (json: VitestJson): TestResult[] =>
  json.testResults.flatMap((r) =>
    r.assertionResults.map((a) => ({
      file: realPath(r.name),
      names: [...a.ancestorTitles, a.title],
      // pending / todo / skipped
      status:
        a.status === 'passed' || a.status === 'failed' ? a.status : 'skipped',
    })),
  )

// expected（test.fail の期待どおりの失敗を含む）と flaky は成功、unexpected は失敗とみなす
const PLAYWRIGHT_STATUS: Record<string, TestResult['status']> = {
  expected: 'passed',
  flaky: 'passed',
  unexpected: 'failed',
  skipped: 'skipped',
}

const fromPlaywright = (
  json: PlaywrightJson,
  bases: string[],
): TestResult[] => {
  const rootDirs = json.config.rootDir ? [json.config.rootDir, ...bases] : bases
  const out: TestResult[] = []
  // 一番外のスイートはファイルなので、タイトルに含めない
  const walk = (suite: PlaywrightSuite, titles: string[]) => {
    for (const spec of suite.specs ?? []) {
      for (const t of spec.tests) {
        out.push({
          file: resolveFrom(spec.file, rootDirs),
          names: [...titles, spec.title],
          status: PLAYWRIGHT_STATUS[t.status] ?? 'failed',
        })
      }
    }
    for (const child of suite.suites ?? [])
      walk(child, [...titles, child.title])
  }
  for (const fileSuite of json.suites) walk(fileSuite, [])
  return out
}

// timed-out・interrupted などは失敗とみなす
const fromE2e = (json: E2eJson, bases: string[]): TestResult[] =>
  json.run.results.map((r) => ({
    file: resolveFrom(r.file, bases),
    names: r.titlePath,
    status:
      r.status === 'passed' || r.status === 'skipped' ? r.status : 'failed',
  }))

export const detectRunner = (json: unknown): Runner | undefined => {
  if (!isObject(json)) return undefined
  if (Array.isArray(json.testResults)) return 'vitest'
  if (isObject(json.config) && Array.isArray(json.suites)) return 'playwright'
  if (
    typeof json.schemaVersion === 'string' &&
    json.schemaVersion.startsWith('report-') &&
    isObject(json.run) &&
    Array.isArray(json.run.results)
  )
    return 'e2e'
  return undefined
}

const CARGO_OUTPUT =
  /^(?: {5}Running| {3}Doc-tests| {3}Compiling| {4}Finished) |^running \d+ tests?$|^error: /m

// 前の出力が改行で終わっていないと、cargo の行が同じ行の後ろにつながる（テストがプロセスを終わらせたときなど）
const GLUED_HEADER =
  /(?= {5}Running (?:unittests )?\S.*? \(.+-[0-9a-f]{16}(?:\.\w+)?\)$| {3}Doc-tests \S+$)(?<=\S.*)/gm

type Counts = Record<TestResult['status'], number>
type CargoSummary = Counts & { measured: number; filtered: number }

/** 結果の行（`test a::b ... ok`） */
type CargoResult = {
  name: string
  /** 行が途中で切れているなどで、決められなければ undefined */
  status?: TestResult['status']
  /** 名前の後ろに ignored と書いてあった */
  ignored: boolean
  /** 行の途中か、テストが動かした別の libtest の出力の間にあった。この対象の結果とは限らない */
  doubtful: boolean
}

/** テストの実行ファイル 1 つ分の出力 */
type CargoTarget = {
  /** クレートのルートのファイル（src/lib.rs など）。パッケージのディレクトリからの相対。doc テストでは空 */
  source: string
  /** 実行ファイルのパスから分かるパッケージ名（新しい cargo だけ）とクレート名 */
  package?: string
  crate?: string
  /** `running N tests` の N。その行を出さなければ（harness = false など）undefined */
  total?: number
  /** 読んだ順の、結果の行と、テストの出力の始まりを示す見出し */
  log: (CargoResult | 'failures:' | 'successes:')[]
  /** `test result:` の行。途中で終わると undefined のまま */
  summary?: CargoSummary
  results: Map<string, CargoResult>
}

/** `running N tests` から `test result:` まで。テストが別の libtest を動かすと、その分が入れ子になって混ざる */
type CargoRun = {
  target: CargoTarget
  total: number
  /** target.log のどこから始まるか */
  start: number
}

const CARGO_STATUS: Record<string, TestResult['status']> = {
  ok: 'passed',
  FAILED: 'failed',
  ignored: 'skipped',
}

const isResult = (entry: CargoTarget['log'][number]) =>
  typeof entry === 'object'

const record = (target: CargoTarget, entry: CargoTarget['log'][number]) => {
  target.log.push(entry)
  // 続きがあったので、それまでの集計は入れ子のもの
  target.summary = undefined
}

const countStatuses = (results: Map<string, CargoResult>) => {
  const counts: Counts = { passed: 0, failed: 0, skipped: 0 }
  for (const { status } of results.values()) if (status) counts[status]++
  return counts
}

/** 確かなほうを採る。どちらも同じなら、間違って成功にしないよう悪いほうを採る */
const isMoreCertain = (a: CargoResult, b: CargoResult) => {
  if (a.doubtful !== b.doubtful) return b.doubtful
  const badness = ['passed', 'skipped', undefined, 'failed']
  return badness.indexOf(a.status) > badness.indexOf(b.status)
}

/** 同じ名前の行が 2 つ以上あれば（1 つのほかは、テストの出力に混ざった行）、1 つにまとめる */
const mergeResults = (lines: CargoResult[]) => {
  const results = new Map<string, CargoResult>()
  for (const line of lines) {
    const other = results.get(line.name)
    if (!other || !isMoreCertain(other, line))
      results.set(line.name, { ...line })
  }
  return results
}

const countNames = (lines: CargoResult[]) =>
  new Set(lines.map((r) => r.name)).size
/** 状態まで読めたテストの数 */
const countRead = (lines: CargoResult[]) =>
  countNames(lines.filter((r) => r.status))

/**
 * 結果の行だけでは決まらない状態を、最後に出る失敗の一覧と件数で決める。
 * キャプチャされない出力は結果の行の途中にも割り込み（`test a ... <ログ>` の後に `ok`）、
 * --nocapture では、失敗したテストが自分で `ok` と出力することもある
 */
const settle = (
  lines: CargoResult[],
  total: number,
  failures: string[],
  summary: Counts,
) => {
  const results = mergeResults(lines)
  const certain = [...results.values()].filter((r) => !r.doubtful)
  if (certain.length >= total)
    for (const [name, r] of results) if (r.doubtful) results.delete(name)

  for (const r of results.values())
    if (r.status === 'failed') r.status = undefined
  for (const name of failures)
    results.set(name, {
      name,
      status: 'failed',
      ignored: false,
      doubtful: false,
    })

  const read = countStatuses(results)
  const skipped = summary.skipped - read.skipped
  const unread = [...results.values()].filter((r) => !r.status)
  // ログにも ignored という語は出るので、ignored の件数が足りないときだけ見る
  const ignored = skipped > 0 ? unread.filter((r) => r.ignored) : []
  if (
    ignored.length === skipped &&
    unread.length - skipped <= summary.passed - read.passed
  )
    for (const r of unread)
      r.status = ignored.includes(r) ? 'skipped' : 'passed'
  return results
}

/**
 * 途中で終わった対象の結果。件数で確かめられないので、確かな行だけを使う。
 * 最後の ok も、動いていたテストがそう出力して終わったのかもしれないので使わない
 */
const unfinishedResults = (target: CargoTarget) => {
  const lines = target.log.filter(isResult)
  const results = mergeResults(lines)
  for (const r of results.values())
    if (r.status === 'passed' && (r.doubtful || r.name === lines.at(-1)?.name))
      r.status = undefined
  return results
}

const readSummary = (line: string): CargoSummary | undefined => {
  const counts =
    /^test result: \w+\. (\d+) passed; (\d+) failed; (\d+) ignored; (\d+) measured; (\d+) filtered out/.exec(
      line,
    )
  if (!counts) return undefined
  const [passed, failed, skipped, measured, filtered] = counts
    .slice(1)
    .map(Number)
  return { passed, failed, skipped, measured, filtered }
}

/** cargo test の出力を、テストの実行ファイルごとに分けて読む */
const parseCargo = (text: string, file: string) => {
  const targets: CargoTarget[] = []
  const warnings: string[] = []
  /** `test result:` がまだ出ていない run（外側から順に） */
  let open: CargoRun[] = []
  /** 字下げして並んだ名前。`failures:` の後ろなら、失敗したテストの一覧 */
  let listed: string[] = []

  const startTarget = (source: string, exe: string) => {
    // 終わっていない対象は、ここで打ち切る。ただし `failures:` より後ろなら、失敗したテストの出力に
    // 入れ子の cargo test が混ざっているだけなので、続きを待つ
    open = open.filter((run) => !run.target.log.every(isResult))
    targets.push({
      source: source && path.posix.normalize(source.replaceAll('\\', '/')),
      package: /\/build\/([^/]+)\/[0-9a-f]{16}\/out\/[^/]+$/.exec(exe)?.[1],
      crate: /([^/]+)-[0-9a-f]{16}(?:\.\w+)?$/.exec(exe)?.[1],
      log: [],
      results: new Map(),
    })
  }

  const finishRun = (summary: CargoSummary) => {
    const { passed, failed, skipped, measured } = summary
    const total = passed + failed + skipped + measured
    const failures = failed > 0 ? listed : []
    /** run の結果の行。見出しより後ろは、テストの出力なので除く */
    const linesOf = ({ target, start }: CargoRun) => {
      const log = target.log.slice(start)
      const end = log.findIndex(
        (e) => e === 'successes:' || (e === 'failures:' && failed > 0),
      )
      return log.slice(0, end === -1 ? undefined : end).filter(isResult)
    }
    // 件数や失敗が合わないものは、テストの出力に混ざった別の結果
    const matches = (run: CargoRun) =>
      run.total === total &&
      failures.length === failed &&
      (failed > 0 ||
        !linesOf(run).some((r) => r.status === 'failed' && !r.doubtful))
    const k = open.map(matches).lastIndexOf(true)
    if (k === -1) return
    const run = open[k]
    const { target, start } = run
    const outer = open.find((r) => r.target === target) ?? run

    // 入れ子の run が途中で終わっていると、ここに来るのは外側の集計。入れ子の結果がそろっていて、
    // 外側にまだ結果の出ていないテストがあるときだけ、入れ子のものとみなす。
    // どちらとも決められないものは外側の集計にしておき、後ろに外側の続きがあれば取り消す
    const lines = linesOf(outer)
    const isInner =
      run !== outer &&
      countRead(linesOf(run)) >= total &&
      countRead(lines) < countNames(lines)
    if (matches(outer) && !isInner) {
      target.summary = summary
      target.results = settle(lines, total, failures, summary)
    }

    target.log = target.log.filter((e, i) => i < start || isResult(e))
    open = open.slice(0, k)
    // 後ろに始まったものは、入れ子の cargo test の対象
    targets.length = targets.indexOf(target) + 1
  }

  for (const line of text.replace(GLUED_HEADER, '\n').split(/\r\n|\n|\r/)) {
    const running = /^ {5}Running (?:unittests )?(\S.*?) \((.+)\)$/.exec(line)
    if (running) {
      startTarget(running[1], running[2].replaceAll('\\', '/'))
      continue
    }
    if (/^ {3}Doc-tests /.test(line)) {
      startTarget('', '')
      continue
    }

    const target = targets.at(-1)
    const count = /^running (\d+) tests?$/.exec(line)
    if (count) {
      if (
        !target ||
        (target.source && target.total !== undefined && !open.length)
      )
        throw new Error(
          `no "Running ..." line before "${line}" in ${file}, so it is unknown which file the tests are in. Save stderr too, without --quiet or --verbose: cargo test --no-fail-fast 2>&1 | tee ${file}`,
        )
      const total = Number(count[1])
      target.total ??= total
      open.push({ target, total, start: target.log.length })
      continue
    }

    if (!target || !open.length) {
      if (line.startsWith('error: could not compile '))
        warnings.push(
          `${line.slice('error: '.length)}, so its tests are not in ${file}`,
        )
      continue
    }

    const summary = readSummary(line)
    if (summary) {
      finishRun(summary)
      continue
    }

    if (line === 'failures:' || line === 'successes:') {
      record(target, line)
      listed = []
      continue
    }
    const item = /^ {4}(\S.*)$/.exec(line)?.[1]
    if (item) listed.push(item)

    const result =
      /test ([\p{ID_Continue}:#]+)(?: - should panic)? +\.\.\.(?: (.*))?$/u.exec(
        line,
      )
    if (result) {
      const [, name, rest = ''] = result
      const status = /^(ok|FAILED|ignored)(?:$|, )/.exec(rest)?.[1]
      record(target, {
        name,
        status: status ? CARGO_STATUS[status] : undefined,
        ignored: rest.includes('ignored'),
        doubtful:
          result.index > 0 ||
          open.filter((run) => run.target === target).length > 1,
      })
    } else {
      const last = target.log.at(-1)
      if (!last || !isResult(last)) continue
      if (line.includes('ignored')) last.ignored = true
      // 1 スレッドでは名前が先に出るので、名前の横の ok はテスト自身の出力で、これが本当の結果かもしれない
      if (line.endsWith('FAILED') && last.status === 'passed')
        last.status = undefined
    }
  }

  for (const t of targets) if (!t.summary) t.results = unfinishedResults(t)
  return { targets: targets.filter((t) => t.source), warnings }
}

/** Cargo.toml に書かなくても、cargo が対象を探すディレクトリ */
const TARGET_DIRS = new Set(['src/bin', 'tests', 'examples', 'benches'])

/** Cargo.toml から、source をルートとするクレートの名前の候補を拾う。TOML の依存は足さず、行単位で読む */
const readManifest = (manifest: string, source: string) => {
  const tables: { kind: string; name?: string; path?: string }[] = []
  for (const line of readFileSync(manifest, 'utf8').split('\n')) {
    const table = /^\s*\[+\s*([^\]]+?)\s*\]/.exec(line)
    if (table) tables.push({ kind: table[1] })
    const entry = /^\s*(name|path)\s*=\s*["']([^"']*)["']/.exec(line)
    const last = tables.at(-1)
    if (entry && last) last[entry[1] as 'name' | 'path'] = entry[2]
  }
  const packageName = tables.find((t) => t.kind === 'package')?.name
  const explicit = tables.filter(
    (t) =>
      ['lib', 'bin', 'test', 'example', 'bench'].includes(t.kind) &&
      t.path !== undefined &&
      path.posix.normalize(t.path) === source,
  )
  const { dir, name } = path.posix.parse(source)
  const crates = explicit.length
    ? explicit.map((t) => t.name ?? packageName)
    : source === 'src/lib.rs'
      ? [tables.find((t) => t.kind === 'lib')?.name ?? packageName]
      : source === 'src/main.rs'
        ? [packageName]
        : // tests/it/main.rs は it、tests/main.rs は main
          [
            name === 'main' && !TARGET_DIRS.has(dir)
              ? path.posix.basename(dir)
              : name,
          ]
  return { packageName, crates: crates.map((c) => c?.replaceAll('-', '_')) }
}

/** Running の行に当てはまるクレートのルート。複数のパッケージが同じファイルを指していれば 1 つにまとめる */
const crateRoots = (target: CargoTarget, manifests: string[]) => {
  const roots = new Map<string, string>()
  for (const manifest of manifests) {
    const root = path.resolve(path.dirname(manifest), target.source)
    if (!existsSync(manifest) || !existsSync(root)) continue
    // git で見えないパッケージの結果を取り違えないよう、候補が 1 つでも名前を確かめる
    const { packageName, crates } = readManifest(manifest, target.source)
    if (
      (!target.package || target.package === packageName) &&
      (!target.crate || crates.includes(target.crate))
    )
      roots.set(realPath(root), root)
  }
  return [...roots.values()]
}

const describeCounts = (c: Counts) =>
  `${c.passed} passed, ${c.failed} failed, ${c.skipped} ignored`

const fromCargo = (
  text: string,
  file: string,
  root: string,
  manifests: string[],
): Omit<ResultSet, 'runner' | 'source'> => {
  const { targets, warnings } = parseCargo(text, file)
  if (targets.every((t) => t.total === undefined)) {
    const error = /^error.*/m.exec(text)?.[0]
    throw new Error(
      `no test results in ${file}${error ? ` ("${error}")` : ''}. Check that the tests compiled, and save both stdout and stderr: cargo test --no-fail-fast 2>&1 | tee ${file}`,
    )
  }
  const tests: TestResult[] = []
  const files = new Set<string>()
  const unread = new Set<string>()
  const unlocated: string[][] = []
  const rel = (p: string) => path.relative(root, p)
  for (const target of targets) {
    const { total, results, summary } = target
    const label = `${target.source} (${target.crate ?? 'unknown crate'})`
    const roots = crateRoots(target, manifests)
    if (roots.length !== 1 && total) {
      warnings.push(
        roots.length
          ? `${label} matches more than one package (${roots.map(rel).join(', ')}), so its results are not used; give the targets different names in Cargo.toml`
          : `no Cargo.toml matches ${label}, so its results are not used`,
      )
      unlocated.push(...[...results.keys()].map(splitTestName))
    }
    if (roots.length === 0 || (roots.length > 1 && total === 0)) continue
    const crates = roots.map((r) => loadCrate(r))
    const modules = crates.flatMap((c) => c.modules)

    const read = describeCounts(countStatuses(results))
    const expected = summary && describeCounts(summary)
    // ソースにテストがない対象（harness = false など）には何も紐づかないので、読めなくてよい
    const hasTests = crates.some((c) => c.tests.size > 0)
    if (total === undefined) {
      if (hasTests) warnings.push(`${label} printed no test results`)
    } else if (!expected) {
      warnings.push(
        `${label} stopped before the end of its ${total} tests (read ${read}); check that the test process did not crash`,
      )
    } else if (hasTests && read !== expected) {
      warnings.push(
        `read ${read} for ${label}, but its summary says ${expected}; run cargo test without --quiet and --nocapture`,
      )
    }

    // 名前で絞った実行では、結果にないテストを「見つからない」とは言えない
    const complete = !summary?.filtered
    if (complete)
      for (const m of modules) {
        if (!m.conditional) files.add(m.file)
        // 読み切れなければ、cfg で外れるテストも「外れた」とは言えない
        if (read !== expected) unread.add(m.file)
      }
    if (crates.length !== 1) continue

    const repeated: string[] = []
    for (const [name, { status }] of results) {
      const { inSource, places } = locateTest(crates[0], name)
      if (!inSource) unlocated.push(splitTestName(name))
      if (!status) continue
      // どちらが動いたか分からない成功は数えない。失敗は見落とさないよう、どちらにも数える
      if (places.length > 1 && status !== 'failed') {
        const at = places.map((p) => `${rel(p.file)}:${p.line}`).join(', ')
        repeated.push(`${name} (${at})`)
        continue
      }
      for (const place of places) {
        tests.push({ file: place.file, names: place.names, status })
        if (inSource && complete) files.add(place.file)
      }
    }
    if (repeated.length)
      warnings.push(
        `defined more than once in ${label}, so the results are not used; give the tests different names: ${repeated.join(', ')}`,
      )
  }
  return { tests, files, unread, unlocated, warnings: [...new Set(warnings)] }
}

/**
 * 結果ファイルを読む。相対パスで書かれた結果（Playwright・e2e）は、
 * 結果ファイルの置き場所から見た候補（e2e は既定で <プロジェクト>/.e2e/report.json）と root から解決する。
 * cargo test の結果は、manifests（Cargo.toml のパス）のどれかのパッケージのものとして読む
 */
export const loadResults = (
  file: string,
  root: string,
  manifests: string[] = [],
): ResultSet => {
  const text = readFileSync(file, 'utf8')
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    // TERM が tmux・screen・linux だと、色の終わりに制御文字 SI（0x0F）も付く
    const plain = stripVTControlCharacters(text).replaceAll('\x0f', '')
    if (CARGO_OUTPUT.test(plain))
      return {
        runner: 'cargo',
        source: file,
        ...fromCargo(plain, file, root, manifests),
      }
  }
  const runner = detectRunner(json)
  const dir = path.dirname(path.resolve(file))
  const bases = [path.dirname(dir), dir, root]
  const set = (runner: Runner, tests: TestResult[]): ResultSet => ({
    runner,
    source: file,
    tests,
    files: new Set(tests.map((t) => t.file)),
    unread: new Set(),
    unlocated: [],
    warnings: [],
  })
  switch (runner) {
    case 'vitest':
      return set(runner, fromVitest(json as VitestJson))
    case 'playwright':
      return set(runner, fromPlaywright(json as PlaywrightJson, bases))
    case 'e2e':
      return set(runner, fromE2e(json as E2eJson, bases))
    default:
      throw new Error(
        `unknown results format: ${file} (expected Vitest JSON, Playwright JSON, e2e report.json, or the output of cargo test)`,
      )
  }
}
