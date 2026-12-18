// テストランナーの結果ファイルを、照合に使う共通の形に読み替える。
// 形式は中身から見分ける: Vitest の JSON reporter、Playwright の JSON reporter、e2e（e2e.com）の report.json

import { existsSync, readFileSync, realpathSync } from 'node:fs'
import path from 'node:path'

export type Runner = 'vitest' | 'playwright' | 'e2e'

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

/**
 * 結果ファイルを読む。相対パスで書かれた結果（Playwright・e2e）は、
 * 結果ファイルの置き場所から見た候補（e2e は既定で <プロジェクト>/.e2e/report.json）と root から解決する
 */
export const loadResults = (file: string, root: string): ResultSet => {
  const json: unknown = JSON.parse(readFileSync(file, 'utf8'))
  const runner = detectRunner(json)
  const dir = path.dirname(path.resolve(file))
  const bases = [path.dirname(dir), dir, root]
  switch (runner) {
    case 'vitest':
      return { runner, source: file, tests: fromVitest(json as VitestJson) }
    case 'playwright':
      return {
        runner,
        source: file,
        tests: fromPlaywright(json as PlaywrightJson, bases),
      }
    case 'e2e':
      return { runner, source: file, tests: fromE2e(json as E2eJson, bases) }
    default:
      throw new Error(
        `unknown results format: ${file} (expected Vitest JSON, Playwright JSON, or e2e report.json)`,
      )
  }
}
