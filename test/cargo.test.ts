import { execFileSync, spawnSync } from 'node:child_process'
import { closeSync, openSync, rmSync } from 'node:fs'
import path from 'node:path'
import { claims } from '../specs/landing.test-stories.ts'
import { covers } from '../src/index.ts'
import { cargoLog, repo, runCli, tempFiles } from './helpers.ts'

const fixture = path.join(repo, 'test/fixtures/cargo')
const hasCargo = spawnSync('cargo', ['--version']).status === 0

type Link = { matched: number; status: string }
const check = (root: string, log: string, ...args: string[]) => {
  const r = runCli('check', '--root', root, '--results', log, '--json', ...args)
  expect(r.stderr).toBe('')
  const report = JSON.parse(r.stdout)
  const stories = report.stories as {
    id: string
    status: string
    links: Link[]
  }[]
  return {
    code: r.status,
    report,
    stories,
    status: Object.fromEntries(stories.map((s) => [s.id, s.status])),
  }
}

it.skipIf(!hasCargo)(
  '実際の cargo test の結果と照合できる',
  { timeout: 300_000 },
  () => {
    covers(claims.stories.oneList)
    const dir = tempFiles({})
    const log = path.join(dir, 'cargo-test.txt')
    const target = path.join(dir, 'target')
    // `cargo test > log 2>&1` と同じく、stdout と stderr を出た順に 1 つのファイルへ書く
    const out = openSync(log, 'a')
    spawnSync('cargo', ['test', '--no-fail-fast', '--locked'], {
      cwd: fixture,
      env: { ...process.env, CARGO_TARGET_DIR: target },
      stdio: ['ignore', out, out],
    })
    closeSync(out)
    rmSync(target, { recursive: true, force: true, maxRetries: 5 })

    const { code, report, stories } = check(fixture, log)
    expect(
      Object.fromEntries(
        stories.map((s) => [
          s.id,
          [s.status, s.links.map((l) => l.matched).sort()],
        ]),
      ),
    ).toEqual({
      // shipping.rs は lib と main の両方に入っている
      'rs.nested': ['passed', [2]],
      'rs.dev': ['deviation', [2, 2]],
      'rs.byPath': ['passed', [1]],
      'rs.failing': ['failed', [1]],
      'rs.ignored': ['skipped', [1]],
      'rs.panics': ['passed', [1]],
      'rs.perOs': ['not-run', [0, 1]],
      'rs.names': ['passed', [1, 1]],
      'rs.integration': ['passed', [1, 1]],
      'rs.reexec': ['passed', [1]],
      'rs.unlinked': ['uncovered', []],
    })
    expect(report.problems).toEqual([])
    expect(report.warnings).toEqual([])
    // doc テストは数えない
    expect(report.run.sources).toEqual([
      expect.objectContaining({ runner: 'cargo', tests: 16 }),
    ])
    // shipping.rs のテストは結果が 2 つずつあるが、どれも紐づいている
    expect(report.summary.unlinkedTestsInRun).toBe(0)
    expect(code).toBe(1)
  },
)

describe('結果にないテスト', () => {
  const LIB =
    'unittests src/lib.rs (target/debug/deps/fixture_lib-0123456789abcdef)'
  const checkFixture = (log: string, ...args: string[]) =>
    check(fixture, path.join(tempFiles({ 'log.txt': log }), 'log.txt'), ...args)

  it('対象を全部流したのに見つからなければ unknown、cfg で外れるものと流していない対象は not-run', () => {
    const { status, code } = checkFixture(
      cargoLog(LIB, { 'tests::in_path_file': 'ok' }),
    )
    expect(status).toMatchObject({
      'rs.byPath': 'passed',
      'rs.panics': 'unknown',
      // 結果が 1 件もないファイルのテストでも、読み込んでいる対象を流していれば同じ
      'rs.nested': 'unknown',
      'rs.perOs': 'not-run',
      'rs.integration': 'not-run',
    })
    expect(code).toBe(1)
  })

  it('途中で落ちて結果が残らなければ、cfg で外れるものも unknown になり、警告も出す', () => {
    const log = cargoLog(LIB, {
      'tests::in_path_file': 'ok',
      'tests::ignored': 'ignored, slow',
    })
    const { status, report } = checkFixture(
      log
        .replace('running 2 tests', 'running 10 tests')
        .split('\ntest result')[0],
    )
    expect(status).toMatchObject({
      'rs.byPath': 'passed',
      'rs.dev': 'unknown',
      'rs.perOs': 'unknown',
      'rs.integration': 'not-run',
    })
    expect(report.warnings).toEqual([
      expect.stringContaining('stopped before the end of its 10 tests'),
    ])
  })

  it('OS ごとの結果を重ねて渡すと、cfg で書き分けたテストがそろう', () => {
    const dir = tempFiles({
      'linux.txt': cargoLog(LIB, { 'tests::not_on_windows': 'ok' }),
      'windows.txt': cargoLog(LIB, { 'tests::on_windows': 'ok' }),
    })
    const { status } = check(
      fixture,
      path.join(dir, 'linux.txt'),
      '--results',
      path.join(dir, 'windows.txt'),
    )
    expect(status['rs.perOs']).toBe('passed')
  })

  it(
    '名前で絞った実行では not-run になり、--strict でだけゲートを止める',
    { timeout: 20_000 },
    () => {
      const log = cargoLog(LIB, { 'tests::in_path_file': 'ok' }, 9)
      const { status, code } = checkFixture(log)
      expect(status).toMatchObject({
        'rs.byPath': 'passed',
        'rs.panics': 'not-run',
        'rs.nested': 'not-run',
      })
      expect(code).toBe(0)
      expect(checkFixture(log, '--strict').code).toBe(1)
    },
  )
})

it('#[should_panic] の仕様テストが失敗したら、deviation-resolved になる', () => {
  const log = cargoLog(
    'unittests src/main.rs (target/debug/deps/behoove_fixture-0123456789abcdef)',
    {
      'shipping::tests::current_fee_at_threshold': 'FAILED',
      'shipping::tests::free_from_threshold - should panic': 'FAILED',
      'shipping::tests::nested::leaf': 'ok',
    },
  )
  const { status, code } = check(
    fixture,
    path.join(tempFiles({ 'log.txt': log }), 'log.txt'),
  )
  expect(status['rs.dev']).toBe('deviation-resolved')
  expect(code).toBe(1)
})

/** ストーリー x.<key> だけを持つ、git の管理下のディレクトリを作る */
const project = (keys: string[], files: Record<string, string>) => {
  const stories = keys.map((k) => `${k}: { id: 'x.${k}', title: '${k}' }`)
  const root = tempFiles({
    'package.json': '{ "type": "module" }',
    'x.test-stories.js': `export const x = { id: 'x', title: 'x', refs: [], stories: { ${stories} } }`,
    ...files,
  })
  execFileSync('git', ['init', '-q'], { cwd: root })
  return root
}

it('mod をたどれないファイルのテストは、動いたかもしれなければ unknown、動いていなければ not-run', () => {
  const root = project(['fails', 'included', 'other', 'e2e', 'web'], {
    'Cargo.toml': '[package]\nname = "app"\n',
    'src/lib.rs': `macro_rules! mods { ($($n:ident)*) => { $(mod $n;)* } }
mods! { a b }
include!("inc.rs");`,
    'src/a.rs': '// covers: x.fails\n#[test]\nfn t() { panic!() }',
    'src/b.rs': '// covers: x.other\n#[test]\nfn other() {}',
    'src/inc.rs': '// covers: x.included\n#[test]\nfn inc() {}',
    'tests/e2e.rs': '// covers: x.e2e\n#[test]\nfn starts() {}',
    'web.test.js': `import { covers } from 'behoove'
import { x } from './x.test-stories.js'
it('t', () => covers(x.stories.web))`,
    'log.txt': cargoLog(
      'unittests src/lib.rs (target/debug/deps/app-0123456789abcdef)',
      { 'a::t': 'FAILED', inc: 'ok' },
      1,
    ),
  })
  const { code, status } = check(root, path.join(root, 'log.txt'))
  expect(status).toEqual({
    'x.fails': 'unknown',
    'x.included': 'unknown',
    'x.other': 'not-run',
    'x.e2e': 'not-run',
    'x.web': 'not-run',
  })
  expect(code).toBe(1)
})

it.each([
  ['--root', 'a', []],
  ['--exclude', '', ['--exclude', 'b/**']],
])(
  '%s で外したパッケージの結果を、同じ名前の結合テストを持つパッケージのものにしない',
  (_, dir, args) => {
    const T = '#[test]\nfn starts() {}'
    const root = project([], {
      'a/Cargo.toml': '[package]\nname = "a"\n',
      'a/tests/e2e.rs': `// covers: x.starts\n${T}`,
      'a/x.test-stories.js': `export const x = { id: 'x', title: 'x', refs: [], stories: { starts: { id: 'x.starts', title: 'starts' } } }`,
      'b/Cargo.toml': '[package]\nname = "b"\n',
      'b/tests/e2e.rs': T,
      // cargo test -p b
      'log.txt': cargoLog(
        'tests/e2e.rs (target/debug/deps/e2e-0123456789abcdef)',
        { starts: 'ok' },
      ),
    })
    const { code, status, report } = check(
      path.join(root, dir),
      path.join(root, 'log.txt'),
      ...args,
    )
    expect(status).toEqual({ 'x.starts': 'unknown' })
    expect(report.warnings).toEqual([
      expect.stringContaining('matches more than one package'),
    ])
    expect(code).toBe(1)
  },
)

it('Rust の紐づけの誤りを、コメントの行とともに報告する', () => {
  const root = tempFiles({
    'package.json': '{ "type": "module" }',
    'm.test-stories.js': `export const m = { id: 'm', title: 'm', refs: [], stories: {
      ok: { id: 'm.ok', title: 'ok' },
      dev: { id: 'm.dev', title: 'dev', deviation: { current: 'x' } },
    } }`,
    'Cargo.toml': '[package]\nname = "app"\n',
    'src/lib.rs': `// covers: m.ok
#[test]
#[should_panic]
fn panics() {} // covers: m.ok

// covers: m.typo, m.ok
// covers:
#[test]
fn typo() {
    // pinsCurrent: m.ok
}

// covers: m.dev
#[test]
fn plain() {}
`,
    'log.txt': cargoLog(
      'unittests src/lib.rs (target/debug/deps/app-0123456789abcdef)',
      { 'panics - should panic': 'ok', typo: 'ok', plain: 'ok' },
    ),
  })
  execFileSync('git', ['init', '-q'], { cwd: root })
  const { code, report, status } = check(root, path.join(root, 'log.txt'))
  expect(
    report.problems.map((p: { code: string; message: string; at: string }) => [
      p.code,
      p.at.replaceAll('\\', '/'),
      p.message,
    ]),
  ).toEqual([
    ['covers-outside-test', 'src/lib.rs:4', expect.any(String)],
    ['unknown-story', 'src/lib.rs:6', 'unknown story: m.typo'],
    ['unknown-story', 'src/lib.rs:7', 'missing story id in // covers:'],
    ['undeclared-deviation', 'src/lib.rs:10', expect.any(String)],
    ['incomplete-deviation', 'm.test-stories.js', expect.any(String)],
  ])
  // 相違のないストーリーの #[should_panic] は、panic することを確かめるふつうのテスト
  expect(status).toEqual({ 'm.ok': 'passed', 'm.dev': 'deviation' })
  expect(code).toBe(1)
})
