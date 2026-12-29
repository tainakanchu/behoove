import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { claims } from '../specs/landing.test-stories.ts'
import { covers } from '../src/index.ts'
import { repo, runCli, tempFiles } from './helpers.ts'

const fixtureDir = (name: string) => path.join(repo, 'test/fixtures', name)

type Entry = { names: string[]; status: string }

// Vitest の JSON reporter と同じ形の結果を作る
const resultsJson = (fixture: string, file: string, entries: Entry[]) => ({
  testResults: [
    {
      name: path.join(fixture, file),
      assertionResults: entries.map(({ names, status }) => ({
        ancestorTitles: names.slice(0, -1),
        title: names[names.length - 1],
        fullName: names.join(' '),
        status,
      })),
    },
  ],
})

// a.test.ts の describe('group') 直下のテストだけを結果に含める（b.test.ts は実行されなかった扱い）
const groupEntries = (statuses: Record<string, string>): Entry[] =>
  Object.entries(statuses).map(([title, status]) => ({
    names: ['group', title],
    status,
  }))

const cli = runCli

const writeResults = (json: unknown) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'behoove-'))
  const file = path.join(dir, 'results.json')
  writeFileSync(file, JSON.stringify(json))
  return file
}

const checkRaw = (root: string, results: unknown, ...args: string[]) => {
  const r = cli(
    'check',
    '--root',
    root,
    '--results',
    writeResults(results),
    '--json',
    ...args,
  )
  const report = JSON.parse(r.stdout)
  const status = Object.fromEntries(
    report.stories.map((s: { id: string; status: string }) => [s.id, s.status]),
  )
  return { code: r.status, report, status }
}

const checkIn = (
  name: string,
  statuses: Record<string, string>,
  ...args: string[]
) => {
  const fixture = fixtureDir(name)
  return checkRaw(
    fixture,
    resultsJson(fixture, 'a.test.ts', groupEntries(statuses)),
    ...args,
  )
}

const check = (statuses: Record<string, string>, ...args: string[]) =>
  checkIn('basic', statuses, ...args)

const base = {
  ok: 'passed',
  broken: 'failed',
  skipped: 'skipped',
  'dev current': 'passed',
  'dev spec': 'passed', // it.fails が期待どおり失敗した
  'devFixed spec': 'failed', // it.fails が失敗しなくなった
  typo: 'passed',
}

it('各ストーリーの状態を判定する', () => {
  covers(claims.stories.staysUncovered)
  const { status } = check(base)
  expect(status).toEqual({
    'fx.ok': 'passed',
    'fx.broken': 'failed',
    'fx.skippedOne': 'skipped',
    'fx.notRun': 'not-run',
    'fx.missing': 'uncovered',
    'fx.manual': 'external',
    'fx.dev': 'deviation',
    'fx.devFixed': 'deviation-resolved',
  })
})

it('未定義のストーリーを問題として報告する', () => {
  const { report } = check(base)
  expect(report.problems).toEqual([
    expect.objectContaining({
      code: 'unknown-story',
      at: 'a.test.ts:25',
    }),
  ])
})

it('紐づけ率と成功率は external を除いて数え、deviation は成功に数えない', () => {
  covers(claims.stories.staysUncovered)
  const { report } = check(base)
  expect(report.summary.linkRate).toBe('6/7 (86%)')
  expect(report.summary.passRate).toBe('1/7 (14%)')
})

it('結果にないテストは unknown になり、ゲートを止める', () => {
  covers(claims.stories.lostTestIsNotSuccess)
  const { ok: _, ...rest } = base
  const { status, code } = check(rest)
  expect(status['fx.ok']).toBe('unknown')
  expect(code).toBe(1)
})

it('既定のゲートは uncovered では止まらず、--strict では止まる', () => {
  expect(checkIn('clean', { ok: 'passed' }).code).toBe(0)
  expect(checkIn('clean', { ok: 'passed' }, '--strict').code).toBe(1)
})

it('failed はゲートを止める', () => {
  expect(checkIn('clean', { ok: 'failed' }).code).toBe(1)
})

describe('照合', () => {
  it('空白でつなぐと同じ名前になるテストを取り違えず、日本語のファイル名も読める', () => {
    const fixture = fixtureDir('edge')
    const { status } = checkRaw(
      fixture,
      resultsJson(fixture, '日本語.test.ts', [
        { names: ['x y', 'z'], status: 'failed' },
        { names: ['x', 'y z'], status: 'passed' },
      ]),
    )
    expect(status['fx.collide']).toBe('failed')
  })

  it('BOM・CRLF・絵文字があっても、行と式を正しく報告する', () => {
    const root = tempFiles({
      'a.test-stories.ts': `import { defineStories } from ${JSON.stringify(path.join(repo, 'src/index.ts'))}
export const g = defineStories({ id: 'g', title: 'g', stories: { a: { title: 'a' } } })`,
      'a.test.ts': [
        '\uFEFF// 🎉 日本語',
        "import { covers } from 'behoove'",
        "import { g } from './a.test-stories.ts'",
        "it('🎉', () => covers(g.stories.typo))",
      ].join('\r\n'),
    })
    execFileSync('git', ['init', '-q'], { cwd: root })
    const { report } = checkRaw(root, { testResults: [] })
    expect(report.problems).toEqual([
      {
        code: 'unknown-story',
        message: 'unknown story: g.stories.typo',
        at: 'a.test.ts:4',
      },
    ])
  })

  // Windows ではシンボリックリンクの作成に権限が要る
  it.skipIf(process.platform === 'win32')(
    '--root がシンボリックリンクでも、実体のパスの結果と照合できる',
    () => {
      const fixture = fixtureDir('clean')
      const link = path.join(
        mkdtempSync(path.join(tmpdir(), 'behoove-')),
        'link',
      )
      symlinkSync(fixture, link)
      const { status } = checkRaw(
        link,
        resultsJson(fixture, 'a.test.ts', groupEntries({ ok: 'passed' })),
      )
      expect(status['fx.ok']).toBe('passed')
    },
  )

  it('紐づけのあるファイルが結果に見つからないときは警告する', () => {
    const fixture = fixtureDir('clean')
    const { report } = checkRaw(
      fixture,
      resultsJson('/elsewhere', 'a.test.ts', groupEntries({ ok: 'passed' })),
    )
    expect(report.warnings).toHaveLength(1)
  })
})

describe('deviation', () => {
  it('it.fails の仕様テストがない deviation は問題として報告し、ゲートを止める', () => {
    const { report, code } = checkIn('deviation', {
      'plain spec': 'passed',
      'pinned current': 'passed',
    })
    expect(
      report.problems.map((p: { code: string; message: string }) => [
        p.code,
        p.message.split(' ')[0],
      ]),
    ).toEqual([
      ['incomplete-deviation', 'fx.plainOnly'],
      ['incomplete-deviation', 'fx.pinOnly'],
    ])
    expect(code).toBe(1)
  })
})

describe('引数', () => {
  const fixture = fixtureDir('clean')
  const ok = resultsJson(fixture, 'a.test.ts', groupEntries({ ok: 'passed' }))

  it('-- より後ろは解釈せず、Vitest に渡す', { timeout: 60_000 }, () => {
    const r = cli(
      'run',
      '--root',
      fixture,
      '--json',
      '--',
      '--exclude',
      'a.test.ts',
      '--passWithNoTests',
    )
    // behoove が --exclude を解釈すると、紐づけごと消えて uncovered になる
    expect(JSON.parse(r.stdout).stories).toContainEqual(
      expect.objectContaining({ id: 'fx.ok', status: 'not-run' }),
    )
  })

  it('check は Vitest を動かさないので、-- より後ろの引数を受け付けない', () => {
    const args = ['check', '--root', fixture, '--results', writeResults(ok)]
    expect(cli(...args).status).toBe(0)
    expect(cli(...args, '--', 'a.test.ts').status).toBe(2)
  })

  it('diff 専用のオプションは、既定値と同じ値でも check では受け付けない', () => {
    const r = cli('check', '--format', 'text')
    expect(r.status).toBe(2)
    expect(r.stderr).toContain('only for diff')
  })

  it('--root=<dir> の形も受け付ける', () => {
    const r = cli(
      'check',
      `--root=${fixture}`,
      '--results',
      writeResults(ok),
      '--json',
    )
    expect(r.status).toBe(0)
    expect(JSON.parse(r.stdout).stories).toHaveLength(2)
  })

  it.each([
    [['check', '--stirct']],
    [['check', '--root']],
    [['check', '--results', '--json']],
    [['check', '--json=1']],
    [['diff', 'a.json', '--results', 'b.json']],
    [['nope']],
    [[]],
  ])('不正な引数 %j は終了コード 2', (args) => {
    expect(cli(...args).status).toBe(2)
  })
})

it('標準出力がパイプでも、長いレポートを最後まで書き出す', () => {
  // 読み手が受け取る前にたまる量（ここではソケットで約 200 KB）を超える長さにする
  const ids = Array.from({ length: 2000 }, (_, i) => `s${i}`)
  const root = tempFiles({
    'package.json': '{ "type": "module" }',
    'a.test-stories.js': `export const a = { id: 'a', title: 'a', refs: [], stories: { ${ids.map((id) => `${id}: { id: 'a.${id}', title: '${id}' }`)} } }`,
  })
  execFileSync('git', ['init', '-q'], { cwd: root })
  const { report, code } = checkRaw(root, { testResults: [] })
  expect(report.stories).toHaveLength(ids.length)
  expect(code).toBe(0)
})

it('refs のないグループの見出しに、空のかっこを出さない', () => {
  const root = tempFiles({
    'a.test-stories.ts': `import { defineStories } from ${JSON.stringify(path.join(repo, 'src/index.ts'))}
export const a = defineStories({ id: 'a', title: 'No refs', stories: { x: { title: 'x' } } })
export const b = defineStories({ id: 'b', title: 'With refs', refs: ['R-1', 'R-2'], stories: { x: { title: 'x' } } })`,
  })
  execFileSync('git', ['init', '-q'], { cwd: root })
  const { stdout } = cli(
    'check',
    '--root',
    root,
    '--results',
    writeResults({ testResults: [] }),
  )
  expect(stdout.split('\n')).toEqual(
    expect.arrayContaining(['No refs', 'With refs  [R-1, R-2]']),
  )
})

describe('HTML レポート', () => {
  it('JSON と同じ結果を HTML にも書き出し、文字をエスケープする', async () => {
    const { renderHtml } = await import('../src/html.ts')
    const html = renderHtml(
      {
        generatedAt: 't',
        run: { testFiles: 1, tests: 1 },
        summary: {
          stories: 1,
          byStatus: { passed: 1 },
          linkRate: '1/1',
          passRate: '1/1',
          unlinkedTestsInRun: 0,
        },
        problems: [],
        warnings: [],
        stories: [
          {
            id: 'g.a',
            title: '<b>a</b>',
            group: 'g',
            refs: [],
            verifiedBy: 'vitest',
            status: 'passed',
            links: [],
          },
        ],
      },
      false,
    )
    expect(html).toContain('gate: OK')
    expect(html).toContain('&lt;b&gt;a&lt;/b&gt;')
    expect(html).not.toContain('<b>a</b>')
  })

  it('check で report.html を書き出す', () => {
    check(base)
    const html = readFileSync(
      path.join(fixtureDir('basic'), '.behoove/report.html'),
      'utf8',
    )
    expect(html).toContain('gate: FAIL')
    expect(html).toContain('spec that the code now meets')
  })
})
