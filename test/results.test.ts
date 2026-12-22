import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { detectRunner, loadResults } from '../src/results.ts'
import { repo, runCli } from './helpers.ts'

const fixture = path.join(repo, 'test/fixtures/runners')

const write = (dir: string, name: string, json: unknown) => {
  const file = path.join(dir, name)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify(json))
  return file
}

// Playwright の JSON reporter と同じ形（ファイルのスイートの下に describe が入れ子になる）
const playwrightJson = {
  config: { rootDir: fixture },
  suites: [
    {
      title: 'a.spec.ts',
      file: 'a.spec.ts',
      specs: [
        {
          title: 'on every project',
          file: 'a.spec.ts',
          tests: [
            { projectName: 'chromium', status: 'expected' },
            { projectName: 'firefox', status: 'unexpected' },
          ],
        },
      ],
      suites: [
        {
          title: 'outer',
          file: 'a.spec.ts',
          specs: [
            {
              title: 'with steps',
              file: 'a.spec.ts',
              tests: [{ status: 'flaky' }],
            },
            // test.fail が期待どおり失敗した
            {
              title: 'spec',
              file: 'a.spec.ts',
              tests: [{ status: 'expected' }],
            },
          ],
          suites: [
            {
              title: 'inner',
              file: 'a.spec.ts',
              specs: [
                {
                  title: 'leaf',
                  file: 'a.spec.ts',
                  tests: [{ status: 'expected' }],
                },
              ],
            },
          ],
        },
      ],
    },
  ],
}

// e2e（e2e.com）の .e2e/report.json と同じ形。file は設定ファイルのあるディレクトリからの相対
const e2eJson = {
  schemaVersion: 'report-1',
  run: {
    results: [
      {
        titlePath: ['outer', 'inner', 'leaf'],
        file: 'b.e2e.ts',
        status: 'passed',
      },
      { titlePath: ['row 1'], file: 'b.e2e.ts', status: 'passed' },
      { titlePath: ['row 2'], file: 'b.e2e.ts', status: 'passed' },
      { titlePath: ['slow'], file: 'b.e2e.ts', status: 'timed-out' },
    ],
  },
}

it('結果ファイルの形式を中身から見分ける', () => {
  expect(detectRunner({ testResults: [] })).toBe('vitest')
  expect(detectRunner(playwrightJson)).toBe('playwright')
  expect(detectRunner(e2eJson)).toBe('e2e')
  expect(detectRunner({ foo: 1 })).toBeUndefined()
})

it('Playwright の結果を、describe の入れ子とファイルの実体パスに読み替える', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'behoove-'))
  const set = loadResults(write(dir, 'results.json', playwrightJson), dir)
  expect(set.runner).toBe('playwright')
  expect(set.tests.map((t) => [t.names.join(' > '), t.status])).toEqual([
    ['on every project', 'passed'],
    ['on every project', 'failed'],
    ['outer > with steps', 'passed'],
    ['outer > spec', 'passed'],
    ['outer > inner > leaf', 'passed'],
  ])
  expect(set.tests[0].file).toBe(realpathSync(path.join(fixture, 'a.spec.ts')))
})

it('e2e の report.json の相対パスを、.e2e/ の親か root を基準に解決し、timed-out を失敗とみなす', () => {
  const set = loadResults(
    write(mkdtempSync(path.join(tmpdir(), 'behoove-')), 'x.json', e2eJson),
    fixture,
  )
  expect(set.runner).toBe('e2e')
  expect(set.tests.map((t) => t.status)).toEqual([
    'passed',
    'passed',
    'passed',
    'failed',
  ])
  expect(set.tests[0].file).toBe(realpathSync(path.join(fixture, 'b.e2e.ts')))
})

it('知らない形式は、どの形式を受け付けるかを示して止まる', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'behoove-'))
  expect(() => loadResults(write(dir, 'x.json', { foo: 1 }), dir)).toThrow(
    /unknown results format/,
  )
})

it('Playwright と e2e の結果を 1 回の照合でまとめ、test.step や test.fail も扱う', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'behoove-'))
  const r = runCli(
    'check',
    '--root',
    fixture,
    '--results',
    write(dir, 'pw/results.json', playwrightJson),
    '--results',
    write(dir, 'e2e/.e2e/report.json', e2eJson),
    '--json',
  )
  const report = JSON.parse(r.stdout)
  const status = Object.fromEntries(
    report.stories.map((s: { id: string; status: string }) => [s.id, s.status]),
  )
  expect(status).toEqual({
    'fx.pwNested': 'passed',
    'fx.pwStep': 'passed',
    'fx.pwFail': 'deviation',
    'fx.pwProjects': 'failed',
    'fx.e2eNested': 'passed',
    'fx.e2eEach': 'passed',
    'fx.e2eTimedOut': 'failed',
  })
  expect(report.problems).toEqual([])
  expect(
    report.run.sources.map((s: { runner: string; tests: number }) => [
      s.runner,
      s.tests,
    ]),
  ).toEqual([
    ['playwright', 5],
    ['e2e', 4],
  ])
})
