import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { detectRunner, loadResults } from '../src/results.ts'
import { cargoLog, repo, runCli, tempFiles } from './helpers.ts'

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
  // 同じテストの結果が 2 つあっても（複数のプロジェクト）、紐づいていれば数えない
  expect(report.summary.unlinkedTestsInRun).toBe(0)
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

describe('cargo test の出力', () => {
  const demo = {
    'Cargo.toml': `[package]
name = "demo-app"

[lib]
name = "demo_app_lib"
`,
    'src/lib.rs': `
pub mod db;
/// \`\`\`
/// assert_eq!(demo_app_lib::add(1, 2), 3);
/// \`\`\`
pub fn add(a: i32, b: i32) -> i32 { a + b }
#[cfg(test)]
mod tests {
    #[test] fn 日本語のテスト名() {}
    #[test] #[should_panic] fn panics() { panic!("boom"); }
    #[test] #[ignore = "slow"] fn ignored_with_reason() {}
    #[test] #[ignore] fn ignored_plain() {}
    #[test] fn prints() { println!("test fake::name ... ok"); }
    #[test] fn fails_with_output() { println!("test fake::other ... ok"); assert_eq!(1, 2); }
}`,
    'src/main.rs': 'fn main() {}\n#[test] fn in_bin() {}',
    'src/db/mod.rs': 'pub mod tracks;',
    'src/db/tracks.rs': `
#[cfg(test)]
mod tests {
    mod nested { #[test] fn deep() {} }
    #[test] fn splits() {}
}`,
    'tests/e2e.rs': `
mod helper { #[test] fn in_helper() {} }
#[test] fn starts() {}`,
  }

  // 上のクレートで `cargo test --no-fail-fast 2>&1` を実行した出力（cargo 1.97。置き場所のパスだけ短くした）
  const output = `   Compiling demo-app v0.0.0 (/work/demo)
    Finished \`test\` profile [unoptimized + debuginfo] target(s) in 0.26s
     Running unittests src/lib.rs (target/debug/deps/demo_app_lib-315da92f954694e1)

running 8 tests
test db::tracks::tests::splits ... ok
test db::tracks::tests::nested::deep ... ok
test tests::fails_with_output ... FAILED
test tests::ignored_plain ... ignored
test tests::ignored_with_reason ... ignored, slow
test tests::panics - should panic ... ok
test tests::prints ... ok
test tests::日本語のテスト名 ... ok

failures:

---- tests::fails_with_output stdout ----
test fake::other ... ok

thread 'tests::fails_with_output' (23800) panicked at src/lib.rs:25:67:
assertion \`left == right\` failed
  left: 1
 right: 2
note: run with \`RUST_BACKTRACE=1\` environment variable to display a backtrace


failures:
    tests::fails_with_output

test result: FAILED. 5 passed; 1 failed; 2 ignored; 0 measured; 0 filtered out; finished in 0.00s

error: test failed, to rerun pass \`--lib\`
     Running unittests src/main.rs (target/debug/deps/demo_app-7a3021cbd09770aa)

running 1 test
test in_bin ... ok

test result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s

     Running tests/e2e.rs (target/debug/deps/e2e-41ef8828d45f2b50)

running 2 tests
test helper::in_helper ... ok
test starts ... ok

test result: ok. 2 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s

   Doc-tests demo_app_lib

running 1 test
test src/lib.rs - add (line 2) ... ok

test result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.06s

error: 1 target failed:
    \`--lib\`
`

  /** files を置いたディレクトリの結果として log を読む */
  const read = (log: string, files: Record<string, string> = demo) => {
    const root = tempFiles({ ...files, 'cargo-test.txt': log })
    const rel = (f: string) => path.relative(root, f).replaceAll('\\', '/')
    const set = loadResults(
      path.join(root, 'cargo-test.txt'),
      root,
      Object.keys(files)
        .filter((f) => path.basename(f) === 'Cargo.toml')
        .map((f) => path.join(root, f)),
    )
    return {
      runner: set.runner,
      tests: set.tests.map(
        (t) => `${t.status} ${rel(t.file)} ${t.names.join('::')}`,
      ),
      files: [...set.files].map(rel).sort(),
      unread: [...set.unread].map(rel).sort(),
      unlocated: set.unlocated.map((names) => names.join('::')),
      warnings: set.warnings.map((w) => w.replaceAll('\\', '/')),
    }
  }

  const expected = {
    runner: 'cargo',
    // doc テストと、失敗したテストが出力した fake::other は数えない
    tests: [
      'passed src/db/tracks.rs tests::splits',
      'passed src/db/tracks.rs tests::nested::deep',
      'failed src/lib.rs tests::fails_with_output',
      'skipped src/lib.rs tests::ignored_plain',
      'skipped src/lib.rs tests::ignored_with_reason',
      'passed src/lib.rs tests::panics',
      'passed src/lib.rs tests::prints',
      'passed src/lib.rs tests::日本語のテスト名',
      'passed src/main.rs in_bin',
      'passed tests/e2e.rs helper::in_helper',
      'passed tests/e2e.rs starts',
    ],
    files: [
      'src/db/mod.rs',
      'src/db/tracks.rs',
      'src/lib.rs',
      'src/main.rs',
      'tests/e2e.rs',
    ],
    unread: [],
    unlocated: [],
    warnings: [],
  }

  it('実際の出力を、書いてあるファイルとその中の名前に読み替える', () => {
    expect(read(output)).toEqual(expected)
  })

  it('色・CRLF・Windows のパスがあっても、同じように読む', () => {
    const windows = output
      .replace(/^ +(Running|Doc-tests)/gm, '\x1b[1m\x1b[92m$&\x1b[0m')
      .replace(
        / \.\.\. (ok|FAILED|ignored.*)$/gm,
        ' ... \x1b[32m$1\x1b(B\x1b[m',
      )
      .replace(
        / \S+\.rs \(target.*(?=\)$)/gm,
        (m) => `${m.replaceAll('/', '\\')}.exe`,
      )
      .replaceAll('\n', '\r\n')
    expect(windows).toContain(
      'unittests src\\lib.rs (target\\debug\\deps\\demo_app_lib-315da92f954694e1.exe)\r\n',
    )
    expect(read(windows)).toEqual(expected)
  })

  it('色の終わりに SI が付く端末（TERM が tmux・screen・linux）の出力も読む', () => {
    const tmux = output.replace(
      /(?<=\.\.\. |test result: )(ok|FAILED|ignored(?:, .*)?)(?=$|\. )/gm,
      '\x1b[32m$1\x1b[m\x0f',
    )
    expect(tmux).toContain('test result: \x1b[32mFAILED\x1b[m\x0f. 5 passed;')
    expect(read(tmux)).toEqual(expected)
  })

  const LIB =
    'unittests src/lib.rs (target/debug/deps/demo_app_lib-315da92f954694e1)'
  /** 名前だけが違うテストを並べた demo と、その出力 */
  const letters = (names: string, body: string[], counts: string) =>
    read(
      [
        `     Running ${LIB}`,
        '',
        `running ${names.length} tests`,
        ...body,
        '',
        `test result: ok. ${counts}; 0 measured; 0 filtered out; finished in 0.00s`,
      ].join('\n'),
      {
        ...demo,
        'src/lib.rs': [...names].map((n) => `#[test] fn ${n}() {}`).join('\n'),
      },
    )

  it('ほかのスレッドのログが結果の行に割り込んでも、件数と合わせて読む', () => {
    const { tests, warnings } = letters(
      'abcdef',
      [
        'test a ... log 1',
        'oklog 2: ignored 3 rows',
        '',
        'log 83test b ...  of many items',
        'ok',
        'log test c ... 187ok of many items',
        '',
        'test d ... oklog 4',
        '',
        'test e ... ok',
        'test f ... log 5',
        'log 6',
        'ok',
      ],
      '6 passed; 0 failed; 0 ignored',
    )
    expect(tests).toEqual([...'abcdef'].map((n) => `passed src/lib.rs ${n}`))
    expect(warnings).toEqual([])
  })

  it('行の途中にたまたま結果と同じ形の文字列があっても、テストとして数えない', () => {
    const { tests, warnings } = letters(
      'abc',
      [
        'Fetching the latest release ... ok',
        'test a ... Running the latest migration ... done',
        'ok',
        'log: test b ... FAILED',
        'test b ... ok',
        'test c ... ok',
      ],
      '3 passed; 0 failed; 0 ignored',
    )
    expect(tests).toEqual([
      'passed src/lib.rs a',
      'passed src/lib.rs b',
      'passed src/lib.rs c',
    ])
    expect(warnings).toEqual([])
  })

  it('Rust の名前ではないもの（trybuild が出力するケースなど）は、テストとして数えない', () => {
    const { tests, warnings } = letters(
      'a',
      [
        'test a ...     Finished `dev` profile [unoptimized + debuginfo] target(s) in 0.05s',
        '',
        '',
        'test tests/ui/good.rs ... ok',
        'test tests/ui/good2.rs ... ok',
        '',
        '',
        'ok',
      ],
      '1 passed; 0 failed; 0 ignored',
    )
    expect(tests).toEqual(['passed src/lib.rs a'])
    expect(warnings).toEqual([])
  })

  it('割り込まれた行に ignored のテストがあれば、成功と取り違えない', () => {
    const { tests, warnings } = letters(
      'abc',
      [
        'test a ... log',
        'ok',
        'test b ... log',
        'ignored, slow',
        'test c ... ok',
      ],
      '2 passed; 0 failed; 1 ignored',
    )
    expect(tests).toEqual([
      'passed src/lib.rs a',
      'skipped src/lib.rs b',
      'passed src/lib.rs c',
    ])
    expect(warnings).toEqual([])
    // どれが ignored か分からなければ、どれも決めない
    const unclear = letters(
      'abc',
      ['test a ... log', 'test b ... log', 'test c ... ok'],
      '2 passed; 0 failed; 1 ignored',
    )
    expect(unclear.tests).toEqual(['passed src/lib.rs c'])
    expect(unclear.warnings).toEqual([
      expect.stringContaining('read 1 passed, 0 failed, 0 ignored'),
    ])
  })

  it('--nocapture で失敗したテストが ok と出力していても、失敗とみなす', () => {
    const { tests, warnings } = letters(
      'abc',
      [
        'test a ... ok',
        "thread 'a' (1) panicked at src/lib.rs:1:1:",
        'FAILED',
        'test b ... test c ... ok',
        'ok',
        'test c ... FAILED',
        'ok',
        '',
        'failures:',
        '',
        'failures:',
        '    a',
      ],
      '2 passed; 1 failed; 0 ignored',
    )
    expect(tests).toEqual([
      'failed src/lib.rs a',
      'passed src/lib.rs b',
      'passed src/lib.rs c',
    ])
    expect(warnings).toEqual([])
  })

  it.each([
    [['test b ... ok', 'test b ... ignored']],
    [['test b ... ignored', 'test b ... ok']],
  ])('同じ名前の行が 2 つあれば、順番によらず悪いほうを採る: %j', (lines) => {
    const { tests, warnings } = letters(
      'ab',
      ['test a ... ok', ...lines],
      '1 passed; 0 failed; 1 ignored',
    )
    expect(tests).toEqual(['passed src/lib.rs a', 'skipped src/lib.rs b'])
    expect(warnings).toEqual([])
  })

  it('--quiet で結果の行がなければ警告し、失敗だけは一覧から読む', () => {
    const { tests, files, unread, warnings } = letters(
      'abc',
      ['.. 2/3', 'b --- FAILED', '.', 'failures:', '', 'failures:', '    b'],
      '2 passed; 1 failed; 0 ignored',
    )
    expect(tests).toEqual(['failed src/lib.rs b'])
    expect(files).toEqual(['src/lib.rs'])
    expect(unread).toEqual(['src/lib.rs'])
    expect(warnings).toEqual([
      expect.stringMatching(/its summary says 2 passed, 1 failed.*--quiet/),
    ])
  })

  it('途中で落ちた実行は、読めたところまでを使って警告する', () => {
    const { tests, files, unread, warnings } = read(
      output.replace(/test tests::panics[\s\S]*?(?=error: test failed)/, ''),
    )
    expect(tests).toEqual([
      ...expected.tests.slice(0, 5),
      ...expected.tests.slice(8),
    ])
    // 結果が残らなかったファイルのテストも、見つからなければ unknown になる
    expect(files).toEqual(expected.files)
    expect(unread).toEqual(['src/db/mod.rs', 'src/db/tracks.rs', 'src/lib.rs'])
    expect(warnings).toEqual([
      expect.stringMatching(
        /src\/lib\.rs \(demo_app_lib\) stopped before the end of its 8 tests \(read 2 passed, 1 failed, 2 ignored\)/,
      ),
    ])
  })

  it('途中で終わった実行では、確かめられない ok を使わない', () => {
    // 最後の 2 つは、テストが自分で ok と出力した後に、失敗したものと、プロセスを終わらせたもの
    // （--nocapture --test-threads=1）
    const { tests, warnings } = read(
      `     Running ${LIB}

running 8 tests
test tests::fails_with_output ... FAILED
log: FAILED
${cargoLog('', { 'tests::panics - should panic': 'ok' }).replace(/.*\n/, '')}
log test db::tracks::tests::nested::deep ... ok
test db::tracks::tests::splits ... ok
test tests::日本語のテスト名 ... ok

thread 'tests::日本語のテスト名' (13966) panicked at src/lib.rs:33:53:
FAILED
test tests::prints ... ok
error: test failed, to rerun pass \`--lib\`
`,
    )
    expect(tests).toEqual([
      'failed src/lib.rs tests::fails_with_output',
      'passed src/db/tracks.rs tests::splits',
    ])
    expect(warnings).toEqual([
      expect.stringContaining('(read 1 passed, 1 failed, 0 ignored)'),
    ])
  })

  it('テストがプロセスを終わらせて次の対象の行が同じ行に続いても、結果を取り違えない', () => {
    // process::exit(0) するテストを --test-threads=1 で動かしたもの
    const { tests, warnings } = read(
      `     Running unittests src/lib.rs (target/debug/deps/cli-85fbb9c3a66643e0)

running 3 tests
test counts ... ok
test prints_version ... ${cargoLog(
        'unittests src/lib.rs (target/debug/deps/core_lib-258bab93620c2952)',
        { counts: 'ok', prints_version: 'ok', rejects_unknown: 'ok' },
      )}`,
      Object.fromEntries(
        ['cli', 'core-lib'].flatMap((name) => [
          [`${name}/Cargo.toml`, `[package]\nname = "${name}"\n`],
          [
            `${name}/src/lib.rs`,
            '#[test] fn counts() {}\n#[test] fn prints_version() {}\n#[test] fn rejects_unknown() {}',
          ],
        ]),
      ),
    )
    expect(tests).toEqual([
      'passed cli/src/lib.rs counts',
      'passed core-lib/src/lib.rs counts',
      'passed core-lib/src/lib.rs prints_version',
      'passed core-lib/src/lib.rs rejects_unknown',
    ])
    expect(warnings).toEqual([
      expect.stringContaining(
        'src/lib.rs (cli) stopped before the end of its 3 tests',
      ),
    ])
  })

  it('doc テストの行が同じ行に続き、doc テストの集計が 2 つあっても、取り違えない', () => {
    // edition 2024 の doc テストは、まとめて動かすものと、compile_fail などで集計が分かれる
    const { tests, warnings } = read(
      `     Running tests/e2e.rs (target/debug/deps/e2e-41ef8828d45f2b50)

running 1 test
test starts ...    Doc-tests demo_app_lib

running 2 tests
test src/lib.rs - one (line 1) ... ok
test src/lib.rs - one (line 5) ... ok

test result: ok. 2 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s


running 1 test
test src/lib.rs - one (line 9) - compile fail ... ok

test result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.02s

all doctests ran in 0.14s; merged doctests compilation took 0.11s
`,
    )
    expect(tests).toEqual([])
    expect(warnings).toEqual([
      expect.stringContaining('stopped before the end of its 1 tests'),
    ])
  })

  it('途中で終わった対象の結果を、次の対象の集計で決めない', () => {
    // `running N tests` を出さず、集計だけを libtest と同じ形で出す自前のハーネスが続く
    const { tests } = read(
      `     Running tests/e2e.rs (target/debug/deps/e2e-41ef8828d45f2b50)

running 1 test
test starts ...      Running tests/ui.rs (target/debug/deps/ui-9ad569ecebd88476)

test result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s
`,
      { ...demo, 'tests/ui.rs': 'fn main() {}' },
    )
    expect(tests).toEqual([])
  })

  it('改行せずに終わる自前のハーネスの後ろでも、次の対象の結果を読む', () => {
    const { tests, warnings } = read(
      `     Running tests/a_ui.rs (target/debug/deps/a_ui-9ad569ecebd88476)
.....${cargoLog('tests/e2e.rs (target/debug/deps/e2e-41ef8828d45f2b50)', { starts: 'FAILED' })}`,
      {
        ...demo,
        'tests/a_ui.rs': 'fn main() { for _ in 0..5 { print!("."); } }',
      },
    )
    expect(tests).toEqual(['failed tests/e2e.rs starts'])
    expect(warnings).toEqual([])
  })

  it('テストがあるのに結果を何も出さなかった対象は警告し、テストのない対象は警告しない', () => {
    const { files, warnings } = read(
      `     Running ${LIB}
error: test failed, to rerun pass \`--lib\`
     Running benches/speed.rs (target/debug/deps/speed-9ad569ecebd88476)
fast enough
     Running tests/mimic.rs (target/debug/deps/mimic-179daa39f14b8bdc)

running 2 tests
test case one ... ok
test case two ... FAILED

failures:

---- case two ----
broken


failures:
    case two

test result: FAILED. 1 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s

`,
      {
        ...demo,
        'benches/speed.rs': 'fn main() {}',
        'tests/mimic.rs': 'fn main() { /* libtest_mimic */ }',
      },
    )
    expect(files).toContain('src/lib.rs')
    expect(warnings).toEqual([
      'src/lib.rs (demo_app_lib) printed no test results',
    ])
  })

  it('--show-output で、成功したテストの出力が結果と同じ形でも数えない', () => {
    const { tests, warnings } = letters(
      'ab',
      [
        'test a ... ok',
        'test b ... ok',
        '',
        'successes:',
        '',
        '---- a stdout ----',
        'test b ... ignored',
        'test c ... FAILED',
        'test result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s',
        '',
        '',
        'successes:',
        '    a',
        '    b',
      ],
      '2 passed; 0 failed; 0 ignored',
    )
    expect(tests).toEqual(['passed src/lib.rs a', 'passed src/lib.rs b'])
    expect(warnings).toEqual([])
  })

  it('2 回分の実行を 1 つのファイルにつなげても、それぞれを読む', () => {
    const { tests, files, warnings } = read(output + output)
    expect(tests).toEqual([...expected.tests, ...expected.tests])
    expect(files).toEqual(expected.files)
    expect(warnings).toEqual([])
  })

  it('テストの出力に入れ子の cargo test の結果があっても、対象を取り違えない', () => {
    const nested = output.replace(
      'test fake::other ... ok',
      `${cargoLog('unittests src/main.rs (target/debug/deps/demo_app-0123456789abcdef)', { in_bin: 'FAILED' })}   Doc-tests other`,
    )
    expect(nested).toContain('running 1 test\ntest in_bin ... FAILED')
    expect(read(nested)).toEqual(expected)
  })

  describe('テストが動かした別の libtest の出力', () => {
    const E2E = 'tests/e2e.rs (target/debug/deps/e2e-41ef8828d45f2b50)'
    const files = { ...demo, 'tests/e2e.rs': '#[test] fn t() {}' }
    /** cargo の行のない、libtest だけの出力 */
    const libtest = (results: Record<string, string>) =>
      cargoLog('', results).replace(/.*\n/, '')
    /** t の結果の行の前に、キャプチャされなかった出力が混ざったもの */
    const mixed = (status: string, inner: string) =>
      cargoLog(E2E, { t: status }).replace('test t ...', `${inner}$&`)
    /** 失敗した t の出力 */
    const captured = (text: string) =>
      cargoLog(E2E, { t: 'FAILED' }).replace(
        'failures:\n',
        `$&\n---- t stdout ----\n${text}\n`,
      )

    // 子が落ちることを確かめるため、自分の実行ファイルを起動し直すテスト（Command の status()）
    it.each([
      ['子が落ちず、失敗した', 'failed', mixed('FAILED', libtest({ t: 'ok' }))],
      ['子が落ちて、成功した', 'passed', mixed('ok', libtest({ t: 'FAILED' }))],
      [
        '子がアボートして、成功した',
        'passed',
        mixed('ok', '\nrunning 1 test\n'),
      ],
      [
        '子がアボートして、成功した（--test-threads=1）',
        'passed',
        cargoLog(E2E, { t: 'ok' }).replace(' ok', ' \nrunning 1 test\nok'),
      ],
      [
        '子がアボートして、成功した（CPU が 1 個で、子も名前を先に出す）',
        'passed',
        mixed('ok', 'test t ... \nrunning 1 test\n'),
      ],
      [
        '子を 2 回動かして、成功した',
        'passed',
        mixed('ok', libtest({ t: 'ok' }) + libtest({ t: 'FAILED' })),
      ],
      [
        '子を 2 回動かして、失敗した',
        'failed',
        mixed('FAILED', libtest({ t: 'FAILED' }) + libtest({ t: 'ok' })),
      ],
    ])('自分を起動し直すテスト: %s', (_, status, log) => {
      const { tests, warnings } = read(log, files)
      expect(tests).toEqual([`${status} tests/e2e.rs t`])
      expect(warnings).toEqual([])
    })

    it('外側が集計の前に終われば、子の集計を外側のものとみなさない', () => {
      const log = mixed('FAILED', libtest({ t: 'ok' }))
      const { tests, warnings } = read(log.split('\nfailures:')[0], files)
      expect(tests).toEqual(['failed tests/e2e.rs t'])
      expect(warnings).toEqual([
        expect.stringContaining('stopped before the end of its 1 tests'),
      ])
      // 子の集計の直後に終わっても、件数が違えば分かる
      const cut = read(
        `     Running ${E2E}\n\nrunning 2 tests\n${libtest({ t: 'ok' })}`,
        files,
      )
      expect(cut.tests).toEqual([])
      expect(cut.warnings).toEqual([
        expect.stringContaining('stopped before the end of its 2 tests'),
      ])
    })

    // b が、自分だけを動かす子（--exact b）を起動し直して、落ちることを確かめる
    const child = (...interleaved: string[]) => [
      '',
      'running 1 test',
      'test b ... FAILED',
      '',
      'failures:',
      '',
      '---- b stdout ----',
      '',
      "thread 'b' (31743) panicked at src/lib.rs:2:5:",
      ...interleaved,
      '',
      'failures:',
      '    b',
      '',
      'test result: FAILED. 0 passed; 1 failed; 0 ignored; 0 measured; 2 filtered out; finished in 0.00s',
      '',
    ]
    it.each([
      [
        '子を動かしている間に終わったほかのテストの結果も読む',
        ['test a ... ok', ...child('test c ... ok'), 'test b ... ok'],
      ],
      [
        '子の集計の行にほかのテストの結果が割り込んでも読む',
        [
          ...child().slice(0, -2),
          'test result: test c ... ok',
          'FAILED. 0 passed; 1 failed; 0 ignored; 0 measured; 2 filtered out; finished in 0.00s',
          '',
          'test b ... ok',
          'test a ... ok',
        ],
      ],
    ])('%s', (_, body) => {
      const { tests, warnings } = letters(
        'abc',
        body,
        '3 passed; 0 failed; 0 ignored',
      )
      expect(tests.sort()).toEqual(
        [...'abc'].map((n) => `passed src/lib.rs ${n}`),
      )
      expect(warnings).toEqual([])
    })

    it('子の failures: より後ろに出た、外側の結果と失敗も読む', () => {
      const { tests, warnings } = letters(
        'abc',
        [
          ...child(),
          'test b ... ok',
          'test c ... FAILED',
          'test a ... ok',
          '',
          'failures:',
          '',
          'failures:',
          '    c',
        ],
        '2 passed; 1 failed; 0 ignored',
      )
      expect(tests.sort()).toEqual([
        'failed src/lib.rs c',
        'passed src/lib.rs a',
        'passed src/lib.rs b',
      ])
      expect(warnings).toEqual([])
    })

    // 件数が外側と同じ（1 件）でも、外側の集計と取り違えない
    const INNER =
      'unittests src/lib.rs (target/debug/deps/inner-0123456789abcdef)'
    it.each([
      ['標準出力', libtest({ inner: 'ok' })],
      [
        '標準出力と標準エラー出力',
        `${libtest({ inner: 'ok' })}     Running ${INNER}\n   Doc-tests inner\n`,
      ],
      ['混ぜて保存したもの', `${cargoLog(INNER, { inner: 'ok' })}\n`],
      ['失敗したもの', cargoLog(INNER, { inner: 'FAILED' })],
      [
        '集計の行だけ',
        '\ntest result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s\n',
      ],
      [
        '失敗した集計の行だけ',
        '    inner\n    inner2\n\ntest result: FAILED. 0 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s\n',
      ],
    ])(
      '失敗したテストが、入れ子の cargo test の出力を表示していても失敗とみなす: %s',
      (_, text) => {
        expect(text).toContain('\ntest result: ')
        const { tests, warnings } = read(captured(text), files)
        expect(tests).toEqual(['failed tests/e2e.rs t'])
        expect(warnings).toEqual([])
      },
    )

    it('入れ子の結果がそろっていれば、まだ終わっていない外側のテストの成功とみなさない', () => {
      // 入れ子の cargo test の出力を println! するテストを、--nocapture --test-threads=1 で動かしたもの
      const { tests, files: complete } = read(
        `     Running ${E2E}

running 1 test
test t ... ${libtest({ inner: 'ok' })}     Running ${INNER}

thread 't' (13722) panicked at tests/e2e.rs:17:156:
FAILED
`,
        files,
      )
      expect(tests).toEqual([])
      expect(complete).toEqual(['tests/e2e.rs'])
    })
  })

  it('どのファイルのテストか分からない結果は、状態が読めなくても名前を返す', () => {
    const { unlocated } = read(
      `     Running ${LIB}

running 3 tests
test tests::prints ... ok
test made_by_macro::r#type::t ... ok
test made_by_macro::last ... ok
`,
    )
    expect(unlocated).toEqual(['made_by_macro::type::t', 'made_by_macro::last'])
  })

  it('名前で絞った実行では、対象のファイルにテストがそろっているとみなさない', () => {
    const { tests, files, unread } = read(
      // 件数の合わない結果（--quiet など）でも、流していないのか読めなかったのかは分からない
      cargoLog(
        LIB,
        { 'tests::prints': 'ok', 'tests::panics': 'ok' },
        6,
      ).replace(/.*tests::panics.*\n/, '') +
        cargoLog('tests/e2e.rs (target/debug/deps/e2e-41ef8828d45f2b50)', {
          starts: 'ok',
        }),
    )
    expect(tests).toEqual([
      'passed src/lib.rs tests::prints',
      'passed tests/e2e.rs starts',
    ])
    expect(files).toEqual(['tests/e2e.rs'])
    expect(unread).toEqual([])
  })

  it('cfg で外れるファイルは、結果に出たときだけ、テストがそろっているとみなす', () => {
    const files = {
      ...demo,
      'src/lib.rs':
        'mod always; #[cfg(unix)] mod on_unix; #[cfg(windows)] mod on_windows;',
      'src/always.rs': 'mod child;',
      'src/always/child.rs': '#![cfg(feature = "x")]',
      'src/on_unix.rs': '#[test] fn t() {}',
      'src/on_windows.rs': '#[test] fn t() {}',
    }
    expect(read(cargoLog(LIB, { 'on_unix::t': 'ok' }), files).files).toEqual([
      'src/always.rs',
      'src/lib.rs',
      'src/on_unix.rs',
    ])
  })

  it.each([
    [
      'stdout だけを保存した',
      output.replace(/^ +(Running|Doc-tests).*\n/gm, ''),
    ],
    [
      'stderr の後ろに stdout をつないだ',
      `${output
        .match(/^ +(Running|Doc-tests).*\n/gm)
        ?.slice(0, 2)
        .join('')}${output.replace(/^ +(Running|Doc-tests).*\n/gm, '')}`,
    ],
    [
      '--verbose を付けた',
      output.replace(/^( +Running).*\((.*)\)$/gm, '$1 `$2`'),
    ],
  ])('%s 記録は、どの対象の結果か分からないので読まない', (_, log) => {
    expect(() => read(log)).toThrow(/Save stderr too/)
  })

  it('コンパイルに失敗して結果のない記録は、成功とみなさず止まる', () => {
    expect(() =>
      read(`   Compiling demo-app v0.0.0 (/work/demo)
error[E0308]: mismatched types
error: could not compile \`demo-app\` (lib test) due to 1 previous error
`),
    ).toThrow(/no test results.*"error\[E0308\]: mismatched types"/)
  })

  it('コンパイルより前に cargo が失敗した記録は、cargo のエラーを示して止まる', () => {
    expect(() =>
      read('error: could not find `Cargo.toml` in `/work` or any parent\n'),
    ).toThrow(/no test results.*"error: could not find `Cargo\.toml`/)
  })

  it('結果の後ろにコンパイルの失敗があれば警告し、テストの出力にあるものは警告しない', () => {
    const failure =
      'error: could not compile `beta` (lib test) due to 1 previous error\n'
    const { warnings } = read(`${output}${failure}`)
    expect(warnings).toEqual([
      expect.stringMatching(
        /^could not compile `beta` \(lib test\) due to 1 previous error, so its tests are not in /,
      ),
    ])
    // trybuild は、コンパイルに失敗するはずのコードのエラーをそのまま出力する
    expect(
      read(output.replace('test tests::prints', `${failure}$&`)).warnings,
    ).toEqual([])
  })

  describe('パッケージの決め方', () => {
    const T = '#[test] fn t() {}'
    const pkg = (name: string, extra = '') =>
      `[package]\nname = "${name}"\n${extra}`
    const run = (source: string, exe: string, suffix = '') =>
      cargoLog(`${source} (${exe}-0123456789abcdef${suffix})`, { t: 'ok' })

    it('同じパスのファイルを持つパッケージが複数あれば、クレート名で決める', () => {
      const files = {
        // 依存の表にある name や path は、対象の名前とは関係がない
        'core/Cargo.toml': pkg(
          'foo',
          '[dependencies.bar]\npath = "src/lib.rs"\nname = "foo_cli"',
        ),
        'core/src/lib.rs': T,
        'cli/Cargo.toml': pkg(
          'foo-cli',
          '[[bin]]\nname = "foo"\npath = "./src/main.rs"',
        ),
        'cli/src/lib.rs': T,
        'cli/src/main.rs': T,
        'cli/src/bin/tool/main.rs': T,
      }
      const { tests, warnings } = read(
        run('unittests src/lib.rs', 'target/debug/deps/foo') +
          run('unittests src\\lib.rs', 'target\\debug\\deps\\foo_cli', '.exe') +
          run('unittests src/main.rs', 'target/debug/deps/foo') +
          run('unittests src/bin/tool/main.rs', 'target/debug/deps/tool') +
          run('unittests src/bin/tool/main.rs', 'target/debug/deps/other'),
        files,
      )
      expect(tests).toEqual([
        'passed core/src/lib.rs t',
        'passed cli/src/lib.rs t',
        'passed cli/src/main.rs t',
        'passed cli/src/bin/tool/main.rs t',
      ])
      expect(warnings).toEqual([
        expect.stringContaining('src/bin/tool/main.rs (other)'),
      ])
    })

    it.each([
      ['tests/main.rs', 'main'],
      ['tests/it/main.rs', 'it'],
      ['unittests examples/main.rs', 'main'],
      ['benches/main.rs', 'main'],
      ['unittests src/bin/main.rs', 'main'],
    ])('%s は %s という名前の対象として読む', (source, name) => {
      const file = source.replace('unittests ', '')
      const { tests, warnings } = read(
        run(source, `target/debug/deps/${name}`),
        { 'Cargo.toml': pkg('app'), [file]: T },
      )
      expect(tests).toEqual([`passed ${file} t`])
      expect(warnings).toEqual([])
    })

    it('結果が 0 件なら、当てはまるパッケージがなくても複数あっても警告しない', () => {
      const none = (source: string) => cargoLog(source, {})
      const { files, warnings } = read(
        none('unittests src/lib.rs (target/debug/deps/a-0123456789abcdef)') +
          none('tests/e2e.rs (target/debug/deps/e2e-0123456789abcdef)'),
        {
          'b/Cargo.toml': pkg('b'),
          'b/src/lib.rs': '',
          'b/tests/e2e.rs': T,
          'c/Cargo.toml': pkg('c'),
          'c/tests/e2e.rs': T,
        },
      )
      expect(warnings).toEqual([])
      expect(files).toEqual([])
    })

    it('決められなければ結果を使わずに警告し、そのファイルのテストは unknown にする', () => {
      const files = {
        'a/Cargo.toml': pkg('a'),
        'a/tests/e2e.rs': T,
        'b/Cargo.toml': pkg(
          'b',
          '[[test]]\nname = "e2e"\npath = "tests/e2e.rs"',
        ),
        'b/tests/e2e.rs': T,
      }
      const old = read(run('tests/e2e.rs', 'target/debug/deps/e2e'), files)
      expect(old.tests).toEqual([])
      expect(old.files).toEqual(['a/tests/e2e.rs', 'b/tests/e2e.rs'])
      expect(old.warnings).toEqual([
        expect.stringMatching(
          /matches more than one package \(a\/tests\/e2e\.rs, b\/tests\/e2e\.rs\)/,
        ),
      ])
      // 新しい cargo は、実行ファイルのパスにパッケージ名が入る
      const recent = read(
        run('tests/e2e.rs', 'target/debug/build/b/0123456789abcdef/out/e2e'),
        files,
      )
      expect(recent.tests).toEqual(['passed b/tests/e2e.rs t'])
      expect(recent.warnings).toEqual([])
    })

    it('見えないパッケージの結果を、同じパスのファイルを持つ別のパッケージのものにしない', () => {
      const { tests, unlocated, warnings } = read(
        run('unittests src/lib.rs', 'target/debug/deps/core'),
        {
          'Cargo.toml': pkg('app'),
          'src/lib.rs': T,
        },
      )
      expect(tests).toEqual([])
      expect(unlocated).toEqual(['t'])
      expect(warnings).toEqual([
        'no Cargo.toml matches src/lib.rs (core), so its results are not used',
      ])
    })
  })

  it('cfg で同じ名前のテストを書き分けていれば、成功は使わず、失敗はどちらにも数える', () => {
    const files = {
      ...demo,
      'src/lib.rs': `
#[cfg(unix)] mod os;
#[cfg(windows)] #[path = "windows.rs"] mod os;`,
      'src/os.rs':
        '#[test] fn opens() {}\n#[test] fn closes() {}\n#[test] fn unix_only() {}',
      'src/windows.rs': '#[test] fn opens() {}\n#[test] fn closes() {}',
    }
    const { tests, warnings } = read(
      cargoLog(LIB, {
        'os::opens': 'ok',
        'os::closes': 'FAILED',
        'os::unix_only': 'ok',
      }),
      files,
    )
    expect(tests).toEqual([
      'failed src/os.rs closes',
      'failed src/windows.rs closes',
      'passed src/os.rs unix_only',
    ])
    expect(warnings).toEqual([
      expect.stringContaining('os::opens (src/os.rs:1, src/windows.rs:1)'),
    ])
  })
})
