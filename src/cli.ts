#!/usr/bin/env node
// 使い方:
//   behoove run [--strict] [--json] [-- <vitest の引数>]   vitest を実行してから照合
//   behoove check [--strict] [--json] [--results <file>]  保存済みの結果で照合
// --root <dir> で対象のディレクトリを指定する（既定は git のトップレベル）
// --exclude <pathspec> で走査から外すパスを指定する（複数可）
import { execFileSync, spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { createJiti } from 'jiti'
import * as ts from 'typescript/ast'
import { API, JsxEmit, type ParsedCommandLine } from 'typescript/sync'
import {
  diffFails,
  diffReports,
  formatDiffMarkdown,
  formatDiffText,
  type ReportLike,
} from './diff.ts'
import { renderHtml } from './html.ts'
import { loadResults } from './results.ts'
import { scanRust } from './rust.ts'
import type { Story, StoryGroup, VerifiedBy } from './index.ts'

const USAGE = [
  'usage: behoove run   [--strict] [--json] [--root <dir>] [--exclude <pathspec>]... [--results <file>]... [-- <vitest args>]',
  '       behoove check [--strict] [--json] [--root <dir>] [--exclude <pathspec>]... [--results <file>]...',
  '       behoove diff  <base report.json> [<head report.json>] [--root <dir>] [--format text|markdown|json] [--allow-removed]',
].join('\n')

function fail(message: string): never {
  console.error(message)
  console.error(USAGE)
  process.exit(2)
}

type Options = {
  cmd: 'run' | 'check' | 'diff'
  strict: boolean
  json: boolean
  root?: string
  excludes: string[]
  /** 照合に使う結果ファイル。run では Vitest の結果に足して合わせる */
  results: string[]
  vitestArgs: string[]
  /** diff 用 */
  reports: string[]
  format?: 'text' | 'markdown' | 'json'
  allowRemoved: boolean
}

// `--` より後ろはすべて vitest に渡し、ここでは解釈しない
const parseArgs = (argv: string[]): Options => {
  const sep = argv.indexOf('--')
  const own = sep === -1 ? argv : argv.slice(0, sep)
  const vitestArgs = sep === -1 ? [] : argv.slice(sep + 1)
  const [cmd, ...rest] = own
  if (cmd !== 'run' && cmd !== 'check' && cmd !== 'diff')
    fail(cmd ? `unknown command: ${cmd}` : 'missing command')
  const o: Options = {
    cmd,
    strict: false,
    json: false,
    excludes: [],
    results: [],
    vitestArgs,
    reports: [],
    allowRemoved: false,
  }
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i]
    const eq = arg.startsWith('--') ? arg.indexOf('=') : -1
    const flag = eq === -1 ? arg : arg.slice(0, eq)
    const inline = eq === -1 ? undefined : arg.slice(eq + 1)
    const value = () => {
      const v = inline ?? rest[++i]
      if (
        v === undefined ||
        v === '' ||
        (inline === undefined && v.startsWith('--'))
      )
        fail(`${flag} needs a value`)
      return v
    }
    const noValue = () => {
      if (inline !== undefined) fail(`${flag} does not take a value`)
      return true
    }
    switch (flag) {
      case '--strict':
        o.strict = noValue()
        break
      case '--json':
        o.json = noValue()
        break
      case '--root':
        o.root = value()
        break
      case '--exclude':
        o.excludes.push(value())
        break
      case '--results':
        o.results.push(value())
        break
      case '--format': {
        const f = value()
        if (f !== 'text' && f !== 'markdown' && f !== 'json')
          fail(`unknown format: ${f}`)
        o.format = f
        break
      }
      case '--allow-removed':
        o.allowRemoved = noValue()
        break
      default:
        if (o.cmd === 'diff' && !arg.startsWith('-')) o.reports.push(arg)
        else fail(`unknown option: ${arg}`)
    }
  }
  if (o.cmd === 'diff') {
    if (o.reports.length < 1 || o.reports.length > 2)
      fail('diff needs a base report and optionally a head report')
    if (
      o.strict ||
      o.json ||
      o.results.length ||
      o.excludes.length ||
      vitestArgs.length
    )
      fail('diff only takes --root, --format and --allow-removed')
  } else if (o.format || o.allowRemoved) {
    fail('--format and --allow-removed are only for diff')
  }
  if (o.cmd === 'check' && vitestArgs.length)
    fail('arguments after -- are only for run (check does not run Vitest)')
  return o
}

const opts = parseArgs(process.argv.slice(2))

const gitTopLevel = () => {
  try {
    return execFileSync('git', ['rev-parse', '--show-toplevel'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
  } catch {
    return undefined
  }
}

// Vitest は実体のパスで結果を返すので、シンボリックリンクを解決しておく
const ROOT = (() => {
  const root = opts.root
    ? path.resolve(opts.root)
    : (gitTopLevel() ?? process.cwd())
  if (!existsSync(root)) fail(`--root does not exist: ${root}`)
  return realpathSync(root)
})()
const OUT_DIR = path.join(ROOT, '.behoove')
const RESULTS = path.join(OUT_DIR, 'results.json')
const REPORT = path.join(OUT_DIR, 'report.json')
const REPORT_HTML = path.join(OUT_DIR, 'report.html')

const realPath = (p: string) => {
  const abs = path.resolve(p)
  return existsSync(abs) ? realpathSync(abs) : abs
}

type Status =
  | 'passed'
  | 'failed'
  | 'skipped'
  | 'not-run'
  | 'uncovered'
  | 'external'
  | 'deviation'
  | 'deviation-resolved'
  | 'unknown'

/** describe / it のタイトル。regex があるときは it.each などの書式やテンプレートを含む */
type Title = { text: string; regex?: string }

type Link = {
  file: string
  /** 囲んでいる describe / it のタイトル（外側から順に） */
  titles: Title[]
  fullName: string
  line: number
  /** spec: covers()（仕様を検証） / current: pinsCurrent()（現状を固定） */
  kind: 'spec' | 'current'
  /** it.fails の中にある（仕様を満たしていないことを期待している） */
  expectsFail: boolean
  /** cfg で外れて、結果に出ないことがある（Rust） */
  conditional?: boolean
}
type StoryEntry = {
  id: string
  title: string
  group: string
  refs: string[]
  verifiedBy: VerifiedBy
  source: string
  links: (Link & { status: Status; matched: number })[]
  status: Status
  reason?: string
  deviation?: { current: string; issue?: string }
}
type Problem = { code: string; message: string; at?: string }

// ---------- discover: ストーリー収集 ----------
const EXCLUDES = opts.excludes.map((e) => `:(exclude,glob)${e}`)

// -z を付けないと、日本語などのファイル名が引用符付きのエスケープで返ってくる
const gitLsFiles = (...pathspecs: string[]) => {
  let out: string
  try {
    out = execFileSync(
      'git',
      [
        'ls-files',
        '-z',
        '--cached',
        '--others',
        '--exclude-standard',
        '--',
        ...pathspecs,
      ],
      { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    )
  } catch {
    console.error(
      `not a git repository: ${ROOT} (behoove finds files with git ls-files)`,
    )
    process.exit(2)
  }
  return out
    .split('\0')
    .filter(Boolean)
    .map((f) => path.join(ROOT, f))
}

const gitFiles = (...patterns: string[]) => gitLsFiles(...patterns, ...EXCLUDES)

const STORY_EXTS = ['.ts', '.mts', '.cts', '.tsx', '.js', '.mjs', '.cjs']
const TEST_EXTS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs']

type Discovered = {
  /** key: `${絶対パス}#${export 名}`（default export は #default） */
  byKey: Map<string, StoryGroup>
  /** key: ストーリー ID */
  byId: Map<string, Story>
  /** 同じグループを複数の名前で export していても 1 回だけ数える */
  unique: { group: StoryGroup; source: string }[]
}

const isGroup = (value: unknown): value is StoryGroup => {
  const g = value as StoryGroup | null | undefined
  return !!g && typeof g === 'object' && typeof g.id === 'string' && !!g.stories
}

// TypeScript の API は、裏で TypeScript のプロセスを 1 つ動かして応答する。使うまで起動しない
let tsApi: API | undefined
const getTsApi = () => (tsApi ??= new API({ cwd: ROOT }))

const findUp = (name: string, from = process.cwd()): string | undefined => {
  const file = path.join(from, name)
  if (existsSync(file)) return file
  const parent = path.dirname(from)
  return parent === from ? undefined : findUp(name, parent)
}

/** ストーリーファイルを読み込む関数を作る。tsconfig.json は、実行したディレクトリから上に探す */
const createStoryLoader = () => {
  const tsconfig = findUp('tsconfig.json')
  const { jsx, jsxImportSource, jsxFactory, jsxFragmentFactory } = tsconfig
    ? getTsApi().parseJsonConfigFileContent(
        // 使うのは compilerOptions だけなので、対象のファイルは列挙しない
        {
          ...(getTsApi().readConfigFile(tsconfig).config as object),
          files: [],
          include: [],
        },
        { configFileName: tsconfig },
      ).options
    : ({} as ParsedCommandLine['options'])
  const jiti = createJiti(import.meta.url, {
    // 変換した結果をディスク（node_modules/.cache や一時ディレクトリ）に残さない
    fsCache: false,
    // 既定の true だと、default export の中身を混ぜた Proxy が返り、export の一覧が実際とずれる
    interopDefault: false,
    tsconfigPaths: tsconfig ?? false,
    jsx:
      jsx === JsxEmit.ReactJSX || jsx === JsxEmit.ReactJSXDev
        ? { runtime: 'automatic', importSource: jsxImportSource }
        : { pragma: jsxFactory, pragmaFrag: jsxFragmentFactory },
  })
  return async (file: string): Promise<Record<string, unknown>> => {
    const mod = await jiti.import<Record<string, unknown>>(
      pathToFileURL(file).href,
    )
    // CommonJS の `export =` / `module.exports =` でグループを直接書き出したもの
    return isGroup(mod) ? { default: mod } : mod
  }
}

const discover = async (problems: Problem[]): Promise<Discovered> => {
  const byKey = new Map<string, StoryGroup>()
  const byId = new Map<string, Story>()
  const unique: Discovered['unique'] = []
  const seenGroups = new Set<StoryGroup>()
  const seenIds = new Map<string, string>()
  const loadStories = createStoryLoader()
  for (const file of gitFiles(...STORY_EXTS.map((e) => `*.test-stories${e}`))) {
    for (const [name, g] of Object.entries(await loadStories(file))) {
      if (!isGroup(g)) continue
      byKey.set(`${file}#${name}`, g)
      if (seenGroups.has(g)) continue
      seenGroups.add(g)
      unique.push({ group: g, source: file })
      const at = path.relative(ROOT, file)
      for (const s of Object.values(g.stories)) {
        if (seenIds.has(s.id)) {
          problems.push({
            code: 'duplicate-id',
            message: `duplicate story id ${s.id}`,
            at: `${at} / ${seenIds.get(s.id)}`,
          })
        }
        seenIds.set(s.id, at)
        byId.set(s.id, s)
      }
    }
  }
  return { byKey, byId, unique }
}

// ---------- collect: covers() を静的に拾う ----------
const TEST_FNS = new Set(['it', 'test'])
const SUITE_FNS = new Set(['describe', 'suite'])
// test.step やフックはタイトルに入らないので、囲んでいても数えない（Playwright・e2e）
const NON_TITLE_MODIFIERS = [
  'step',
  'beforeEach',
  'afterEach',
  'beforeAll',
  'afterAll',
  'extend',
  'use',
]

/** 呼び出しが describe（suite）か test か。どちらでもなければ undefined */
const callKindOf = (expr: ts.Expression): 'suite' | 'test' | undefined => {
  const root = calleeRoot(expr)
  if (!root) return undefined
  if (SUITE_FNS.has(root)) return 'suite'
  if (!TEST_FNS.has(root)) return undefined
  // Playwright の test.describe(...)
  if (hasModifier(expr, 'describe')) return 'suite'
  if (NON_TITLE_MODIFIERS.some((m) => hasModifier(expr, m))) return undefined
  return 'test'
}

const calleeRoot = (expr: ts.Expression): string | undefined => {
  if (ts.isIdentifier(expr)) return expr.text
  if (ts.isPropertyAccessExpression(expr)) return calleeRoot(expr.expression)
  if (ts.isCallExpression(expr)) return calleeRoot(expr.expression) // it.each([...])(...)
  if (ts.isTaggedTemplateExpression(expr)) return calleeRoot(expr.tag) // it.each`...`(...)
  return undefined
}

const hasModifier = (expr: ts.Expression, name: string): boolean => {
  if (ts.isPropertyAccessExpression(expr))
    return expr.name.text === name || hasModifier(expr.expression, name)
  if (ts.isCallExpression(expr)) return hasModifier(expr.expression, name)
  if (ts.isTaggedTemplateExpression(expr)) return hasModifier(expr.tag, name)
  return false
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// it.each / test.for のタイトルで Vitest が置き換える書式（%s, %#, $name など）
const PLACEHOLDER = /%[sdifjoOc#$%]|\$[A-Za-z_]\w*(?:\.\w+)*/g
const ANY = '[\\s\\S]*?'

const eachPattern = (text: string) => {
  let out = ''
  let last = 0
  for (const m of text.matchAll(PLACEHOLDER)) {
    out += escapeRegExp(text.slice(last, m.index))
    out += m[0] === '%%' ? '%' : ANY
    last = m.index + m[0].length
  }
  return out + escapeRegExp(text.slice(last))
}

/** 照合に使うタイトル。regex があるときは、それに合う結果すべてと照合する */
const titleOf = (call: ts.CallExpression): Title | undefined => {
  const a = call.arguments[0]
  const each =
    hasModifier(call.expression, 'each') || hasModifier(call.expression, 'for')
  if (a && (ts.isStringLiteral(a) || ts.isNoSubstitutionTemplateLiteral(a)))
    return each
      ? { text: a.text, regex: eachPattern(a.text) }
      : { text: a.text }
  if (a && ts.isTemplateExpression(a)) {
    const parts = [a.head.text, ...a.templateSpans.map((s) => s.literal.text)]
    return {
      text: a.getText().slice(1, -1),
      regex: parts.map(each ? eachPattern : escapeRegExp).join(ANY),
    }
  }
  return undefined
}

const storyFileOf = (fromFile: string, specifier: string) => {
  const m = /^(\.{1,2}\/.*\.test-stories)(?:\.[cm]?[jt]sx?)?$/.exec(specifier)
  if (!m) return undefined
  const base = path.resolve(path.dirname(fromFile), m[1])
  const found = STORY_EXTS.map((e) => base + e).find((f) => existsSync(f))
  return found ? realPath(found) : base + '.ts'
}

const FN_KINDS: Record<string, Link['kind']> = {
  covers: 'spec',
  pinsCurrent: 'current',
}

type Links = Map<string, Link[]> // story id -> links

const addLink = (
  links: Links,
  story: Story,
  link: Link,
  problems: Problem[],
) => {
  links.set(story.id, [...(links.get(story.id) ?? []), link])
  if (!story.deviation && (link.kind === 'current' || link.expectsFail)) {
    problems.push({
      code: 'undeclared-deviation',
      message: `${story.id} has no deviation but is linked via pinsCurrent() or it.fails`,
      at: `${path.relative(ROOT, link.file)}:${link.line}`,
    })
  }
}

const collectLinks = (
  stories: Discovered,
  links: Links,
  problems: Problem[],
) => {
  const testFiles = gitFiles(
    ...['test', 'spec', 'e2e'].flatMap((k) =>
      TEST_EXTS.map((e) => `*.${k}${e}`),
    ),
  ).filter((f) => /\b(covers|pinsCurrent)\b/.test(readFileSync(f, 'utf8')))
  for (const file of testFiles) {
    // BOM が付いたままだと、文字の位置が 1 つずれる
    const text = readFileSync(file, 'utf8').replace(/^\uFEFF/, '')
    const src = getTsApi().createSourceFile(file, text).sourceFile
    const rel = path.relative(ROOT, file)

    // ストーリー: import 名 -> export キー、名前空間 import -> ファイル
    const groupImports = new Map<string, string>()
    const groupNamespaces = new Map<string, string>()
    // covers / pinsCurrent: 別名 import と名前空間 import
    const fns = new Map<string, Link['kind']>(Object.entries(FN_KINDS))
    const fnNamespaces = new Set<string>()
    for (const st of src.statements) {
      if (
        !ts.isImportDeclaration(st) ||
        !ts.isStringLiteral(st.moduleSpecifier)
      )
        continue
      const clause = st.importClause
      if (!clause) continue
      const storyFile = storyFileOf(file, st.moduleSpecifier.text)
      const bindings = clause.namedBindings
      if (storyFile) {
        if (clause.name)
          groupImports.set(clause.name.text, `${storyFile}#default`)
        if (bindings && ts.isNamespaceImport(bindings))
          groupNamespaces.set(bindings.name.text, storyFile)
        if (bindings && ts.isNamedImports(bindings))
          for (const el of bindings.elements)
            groupImports.set(
              el.name.text,
              `${storyFile}#${(el.propertyName ?? el.name).text}`,
            )
        continue
      }
      if (bindings && ts.isNamespaceImport(bindings))
        fnNamespaces.add(bindings.name.text)
      if (bindings && ts.isNamedImports(bindings))
        for (const el of bindings.elements) {
          const kind = FN_KINDS[(el.propertyName ?? el.name).text]
          if (kind) fns.set(el.name.text, kind)
        }
    }

    const callKind = (expr: ts.Expression): Link['kind'] | undefined => {
      if (ts.isIdentifier(expr)) return fns.get(expr.text)
      if (
        ts.isPropertyAccessExpression(expr) &&
        ts.isIdentifier(expr.expression) &&
        fnNamespaces.has(expr.expression.text) &&
        Object.hasOwn(FN_KINDS, expr.name.text)
      )
        return FN_KINDS[expr.name.text]
      return undefined
    }

    // <import 名>.stories.<key> または <名前空間>.<export 名>.stories.<key>
    const resolveStory = (arg: ts.Expression) => {
      if (!ts.isPropertyAccessExpression(arg)) return undefined
      const st = arg.expression
      if (!ts.isPropertyAccessExpression(st) || st.name.text !== 'stories')
        return undefined
      const g = st.expression
      let key: string | undefined
      if (ts.isIdentifier(g)) key = groupImports.get(g.text)
      else if (
        ts.isPropertyAccessExpression(g) &&
        ts.isIdentifier(g.expression)
      ) {
        const f = groupNamespaces.get(g.expression.text)
        if (f) key = `${f}#${g.name.text}`
      }
      const group = key ? stories.byKey.get(key) : undefined
      return group && Object.hasOwn(group.stories, arg.name.text)
        ? group.stories[arg.name.text]
        : undefined
    }

    const visit = (node: ts.Node) => {
      const kind = ts.isCallExpression(node)
        ? callKind(node.expression)
        : undefined
      if (kind && ts.isCallExpression(node)) {
        let expectsFail = false
        const line = src.getLineAndCharacterOfPosition(node.getStart()).line + 1
        const at = `${rel}:${line}`

        // 囲んでいる it / describe をたどってタイトルを集める
        const titles: Title[] = []
        let inTest = false
        let dynamic = false
        for (let p: ts.Node | undefined = node.parent; p; p = p.parent) {
          if (!ts.isCallExpression(p)) continue
          const enclosing = callKindOf(p.expression)
          if (!enclosing) continue
          if (enclosing === 'test') inTest = true
          // Vitest の it.fails、Playwright・e2e の test.fail / describe.fail
          if (
            hasModifier(p.expression, 'fails') ||
            hasModifier(p.expression, 'fail')
          )
            expectsFail = true
          const t = titleOf(p)
          if (t === undefined) dynamic = true
          titles.unshift(t ?? { text: '<dynamic>' })
        }
        if (!inTest) {
          problems.push({
            code: 'covers-outside-test',
            message: 'covers() / pinsCurrent() is called outside it/test',
            at,
          })
          return
        }
        if (dynamic) {
          problems.push({
            code: 'dynamic-title',
            message:
              'test title is not a string or template literal, so it cannot be matched with results',
            at,
          })
        }

        for (const arg of node.arguments) {
          const story = resolveStory(arg)
          if (!story) {
            problems.push({
              code: 'unknown-story',
              message: `unknown story: ${arg.getText(src)}`,
              at,
            })
            continue
          }
          addLink(
            links,
            story,
            {
              file,
              titles,
              fullName: titles.map((t) => t.text).join(' > '),
              line,
              kind,
              expectsFail,
            },
            problems,
          )
        }
      }
      node.forEachChild(visit)
    }
    visit(src)
  }
}

/** Rust のテストに付けた `// covers: <story id>` と `// pinsCurrent: <story id>` を拾う */
const collectRustLinks = (
  stories: Discovered,
  links: Links,
  problems: Problem[],
) => {
  for (const file of new Set(gitFiles('*.rs').map(realPath))) {
    if (!existsSync(file)) continue
    const text = readFileSync(file, 'utf8')
    if (!/\/\/\s*(covers|pinsCurrent):/.test(text)) continue
    for (const mark of scanRust(text).marks) {
      const at = `${path.relative(ROOT, file)}:${mark.line}`
      const { test } = mark
      if (!test) {
        problems.push({
          code: 'covers-outside-test',
          message: `// ${mark.fn}: is neither directly above nor inside a #[test] function`,
          at,
        })
        continue
      }
      for (const id of mark.ids) {
        const story = stories.byId.get(id)
        if (!story) {
          problems.push({
            code: 'unknown-story',
            message: id
              ? `unknown story: ${id}`
              : `missing story id in // ${mark.fn}:`,
            at,
          })
          continue
        }
        addLink(
          links,
          story,
          {
            file,
            titles: test.names.map((text) => ({ text })),
            fullName: test.names.join('::'),
            line: mark.line,
            kind: FN_KINDS[mark.fn],
            // panic を確かめるだけのテストにも使うので、相違のないストーリーでは it.fails とみなさない
            expectsFail: test.shouldPanic && !!story.deviation,
            conditional: test.conditional,
          },
          problems,
        )
      }
    }
  }
}

// ---------- join: 実行結果と照合 ----------
const PRIORITY: Status[] = ['unknown', 'failed', 'not-run', 'skipped', 'passed']

const join = async (resultsPaths: string[]) => {
  const problems: Problem[] = []
  const discovered = await discover(problems)
  const links: Links = new Map()
  collectLinks(discovered, links, problems)
  collectRustLinks(discovered, links, problems)
  // --root や --exclude で外したパッケージの結果も見分けられるよう、リポジトリ全体から探す
  const manifests = gitLsFiles(':(top,glob)**/Cargo.toml')
  const sets = resultsPaths.map((f) => {
    try {
      return loadResults(f, ROOT, manifests)
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error))
      process.exit(2)
    }
  })

  type Result = { names: string[]; status: string }
  const byFile = new Map<string, Result[]>()
  let totalTests = 0
  for (const t of sets.flatMap((set) => set.tests)) {
    const list = byFile.get(t.file) ?? []
    list.push({ names: t.names, status: t.status })
    byFile.set(t.file, list)
    totalTests++
  }
  const complete = new Set(sets.flatMap((set) => [...set.files]))
  const unread = new Set(sets.flatMap((set) => [...set.unread]))
  const unlocated = sets.flatMap((set) => set.unlocated)
  // 合う結果が複数あるとき（同名のテスト、it.each の各行）は、いちばん悪い結果を採る
  const rank = (status: string) =>
    status === 'failed' ? 3 : status === 'passed' ? 1 : 2
  const matches = (titles: Title[], names: string[]) =>
    titles.length === names.length &&
    titles.every((t, i) =>
      t.regex
        ? new RegExp(`^(?:${t.regex})$`).test(names[i])
        : t.text === names[i],
    )
  /** 結果に見つからないテストが、動いたはずなら unknown、動かなかったのなら not-run */
  const missingStatus = ({ file, titles, conditional }: Link): Status =>
    (complete.has(file) && !conditional) ||
    unread.has(file) ||
    (file.endsWith('.rs') &&
      unlocated.some((names) => matches(titles, names.slice(-titles.length))))
      ? 'unknown'
      : 'not-run'

  const linkedResults = new Set<Result>()
  const stories: StoryEntry[] = []
  for (const { group: g, source } of discovered.unique) {
    for (const s of Object.values(g.stories)) {
      const ls = (links.get(s.id) ?? []).map(({ conditional, ...l }) => {
        const hit = (byFile.get(l.file) ?? []).filter((r) =>
          matches(l.titles, r.names),
        )
        for (const r of hit) linkedResults.add(r)
        const raw = hit.reduce<string | undefined>(
          (worst, r) =>
            worst === undefined || rank(r.status) > rank(worst)
              ? r.status
              : worst,
          undefined,
        )
        const status: Status =
          raw === undefined
            ? missingStatus({ ...l, conditional })
            : raw === 'passed'
              ? 'passed'
              : raw === 'failed'
                ? 'failed'
                : 'skipped' // skipped / pending / todo
        return {
          ...l,
          file: path.relative(ROOT, l.file),
          matched: hit.length,
          status,
        }
      })
      const verifiedBy = s.verifiedBy ?? 'vitest'
      let status: Status
      let reason: string | undefined
      if (ls.length === 0) {
        status = verifiedBy === 'vitest' ? 'uncovered' : 'external'
        reason =
          verifiedBy === 'vitest'
            ? 'no-linked-test'
            : `verified-by-${verifiedBy}`
      } else {
        status =
          PRIORITY.find((p) => ls.some((l) => l.status === p)) ?? 'unknown'
        reason = status === 'passed' ? undefined : `linked-test-${status}`
        if (s.deviation) {
          // 仕様を満たさないことを it.fails（Rust は #[should_panic]）で確かめていないと、直ったときに気づけない
          if (!ls.some((l) => l.kind === 'spec' && l.expectsFail)) {
            problems.push({
              code: 'incomplete-deviation',
              message: `${s.id} has a deviation but no it.fails or #[should_panic] test linked with covers()`,
              at: path.relative(ROOT, source),
            })
          }
          // it.fails の仕様テストが「失敗」= 期待どおり失敗しなくなった = 仕様どおりに直った
          const resolved = ls.some(
            (l) => l.kind === 'spec' && l.expectsFail && l.status === 'failed',
          )
          if (resolved) {
            status = 'deviation-resolved'
            reason = 'spec-now-satisfied'
          } else if (status === 'passed') {
            status = 'deviation'
            reason = 'known-deviation'
          }
        }
      }
      stories.push({
        id: s.id,
        title: s.title,
        group: g.title,
        refs: g.refs,
        verifiedBy,
        source: path.relative(ROOT, source),
        links: ls,
        status,
        reason,
        deviation: s.deviation,
      })
    }
  }

  // 紐づけのあるファイルが結果に 1 つも見つからないときは、パスの食い違いを疑う
  const warnings = sets.flatMap((set) => set.warnings)
  const linkedFiles = new Set([...links.values()].flat().map((l) => l.file))
  if (
    byFile.size > 0 &&
    linkedFiles.size > 0 &&
    ![...linkedFiles].some((f) => byFile.has(f))
  ) {
    warnings.push(
      'none of the test files with covers() appear in the results; check --root and the results file',
    )
  }

  const count = (st: Status) => stories.filter((s) => s.status === st).length
  const inScope = stories.filter((s) => s.status !== 'external').length
  // 紐づけ率には deviation も数える。成功率は passed だけ
  const linked = stories.filter((s) => s.links.length > 0).length
  const ratio = (n: number) =>
    inScope === 0
      ? 'N/A'
      : `${n}/${inScope} (${Math.round((n / inScope) * 100)}%)`

  return {
    version: 1,
    generatedAt: new Date().toISOString(),
    run: {
      testFiles: byFile.size,
      tests: totalTests,
      sources: sets.map((set) => ({
        runner: set.runner,
        file: path.relative(ROOT, path.resolve(set.source)),
        tests: set.tests.length,
      })),
    },
    summary: {
      stories: stories.length,
      byStatus: Object.fromEntries(
        (
          [
            'passed',
            'failed',
            'skipped',
            'not-run',
            'uncovered',
            'unknown',
            'deviation',
            'deviation-resolved',
            'external',
          ] as Status[]
        ).map((s) => [s, count(s)]),
      ),
      linkRate: ratio(linked),
      passRate: ratio(count('passed')),
      unlinkedTestsInRun: totalTests - linkedResults.size,
    },
    problems,
    warnings,
    stories,
  }
}

// ---------- report / gate ----------
const MARK: Record<Status, string> = {
  passed: '✅ passed',
  failed: '❌ failed',
  skipped: '⏭  skipped',
  'not-run': '⏸  not-run',
  uncovered: '⬜ uncovered',
  external: '↗  external',
  deviation: '🔶 deviation',
  'deviation-resolved': '🔁 resolved?',
  unknown: '❓ unknown',
}

const printText = (report: Awaited<ReturnType<typeof join>>) => {
  let group = ''
  for (const s of report.stories) {
    if (s.group !== group) {
      group = s.group
      const refs = s.refs.length ? `  [${s.refs.join(', ')}]` : ''
      console.log(`\n${group}${refs}`)
    }
    console.log(
      `  ${MARK[s.status].padEnd(13)} ${s.title}${s.status === 'external' ? ` (${s.verifiedBy})` : ''}`,
    )
    if (s.deviation)
      console.log(
        `      current: ${s.deviation.current}${s.deviation.issue ? ` (${s.deviation.issue})` : ''}`,
      )
    if (s.status === 'deviation-resolved')
      console.log(
        '      -> now meets the spec: remove deviation, change it.fails to it (Rust: remove #[should_panic]), and update the pinsCurrent tests',
      )
    for (const l of s.links)
      console.log(
        `      ${l.status.padEnd(8)} ${l.kind === 'current' ? '[current] ' : l.expectsFail ? '[spec, unmet] ' : ''}${l.file}:${l.line}  ${l.fullName}`,
      )
  }
  const m = report.summary
  console.log(
    `\nstories ${m.stories} / ${Object.entries(m.byStatus)
      .filter(([, n]) => n)
      .map(([k, n]) => `${k} ${n}`)
      .join(' / ')}`,
  )
  console.log(`linked ${m.linkRate}  passed ${m.passRate} (excluding external)`)
  console.log(
    `this run: ${report.run.testFiles} files / ${report.run.tests} tests, ${m.unlinkedTestsInRun} not linked to any story`,
  )
  for (const p of report.problems)
    console.log(`⚠ ${p.code}: ${p.message}${p.at ? `  (${p.at})` : ''}`)
  for (const w of report.warnings) console.log(`⚠ ${w}`)
}

// node_modules/.bin のシェルスクリプトを経由せず、Node で直接起動する（Windows・モノレポでも同じ）
const vitestBin = () => {
  try {
    const require = createRequire(path.join(ROOT, 'package.json'))
    const pkgPath = require.resolve('vitest/package.json')
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as {
      bin?: string | Record<string, string>
    }
    const bin = typeof pkg.bin === 'string' ? pkg.bin : pkg.bin?.vitest
    return bin ? path.resolve(path.dirname(pkgPath), bin) : undefined
  } catch {
    return undefined
  }
}

const runDiff = () => {
  const read = (file: string): ReportLike => {
    if (!existsSync(file)) {
      console.error(`report not found: ${file}`)
      process.exit(2)
    }
    return JSON.parse(readFileSync(file, 'utf8')) as ReportLike
  }
  const [basePath, headPath = REPORT] = opts.reports.map((f) => path.resolve(f))
  const d = diffReports(read(basePath), read(headPath ?? REPORT))
  if (opts.format === 'json') console.log(JSON.stringify(d, null, 2))
  else if (opts.format === 'markdown')
    console.log(formatDiffMarkdown(d).trimEnd())
  else console.log(formatDiffText(d))
  process.exitCode = diffFails(d, opts.allowRemoved) ? 1 : 0
}

const main = async () => {
  if (opts.cmd === 'diff') return runDiff()
  const extra = opts.results.map((f) => path.resolve(f))
  // run は Vitest の結果に --results の結果を足す。check は --results がなければ前回の Vitest の結果を使う
  const resultsPaths =
    opts.cmd === 'run' ? [RESULTS, ...extra] : extra.length ? extra : [RESULTS]

  mkdirSync(OUT_DIR, { recursive: true })
  let vitestFailed = false
  if (opts.cmd === 'run') {
    const bin = vitestBin()
    if (!bin) {
      console.error(`vitest not found from ${ROOT}`)
      process.exit(2)
    }
    // 前回の結果を今回の結果として読まないよう、先に消す
    rmSync(RESULTS, { force: true })
    const r = spawnSync(
      process.execPath,
      [
        bin,
        'run',
        '--reporter=json',
        `--outputFile=${RESULTS}`,
        ...opts.vitestArgs,
      ],
      { cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'] },
    )
    if (r.error || !existsSync(RESULTS)) {
      console.error(
        `vitest did not write results (exit code ${r.status ?? 'none'}${r.error ? `, ${r.error.message}` : ''})`,
      )
      process.exit(2)
    }
    vitestFailed = r.status !== 0
  }
  for (const f of resultsPaths) {
    if (!existsSync(f)) {
      console.error(`results file not found: ${f}`)
      process.exit(2)
    }
  }

  const report = await join(resultsPaths)
  const b = report.summary.byStatus as Record<Status, number>
  const bad =
    vitestFailed ||
    report.problems.length > 0 ||
    b.failed > 0 ||
    b.unknown > 0 ||
    b['deviation-resolved'] > 0 ||
    (opts.strict && (b.uncovered > 0 || b['not-run'] > 0 || b.skipped > 0))

  writeFileSync(REPORT, JSON.stringify(report, null, 2))
  writeFileSync(REPORT_HTML, renderHtml(report, bad))
  if (opts.json) console.log(JSON.stringify(report, null, 2))
  else printText(report)
  if (!opts.json) console.log(bad ? '\ngate: FAIL' : '\ngate: OK')
  // process.exit() だと、標準出力がパイプのときに、長いレポートが途中で切れる
  process.exitCode = bad ? 1 : 0
}

await main()
