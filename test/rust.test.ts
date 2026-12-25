import path from 'node:path'
import { loadCrate, locateTest, scanRust } from '../src/rust.ts'
import { tempFiles } from './helpers.ts'

const testNames = (source: string) =>
  scanRust(source).tests.map((t) => t.names.join('::'))

/** 紐づけのコメントと、紐づいたテスト */
const marks = (source: string) =>
  scanRust(source).marks.map((m) => [
    m.ids.join(','),
    m.test?.names.join('::') ?? 'outside',
  ])

describe('字句', () => {
  // 読み違えると、{ が閉じずに after が見つからなくなるか、m.no を拾う
  it.each([
    ['行コメント', `// { " ' /*`],
    ['doc コメント', `/// { "\n    //! { '\n    //// covers: m.no\n    x();`],
    ['ブロックコメント', `/* { " // covers: m.no\n */`],
    ['入れ子のブロックコメント', `/* /* */ { // covers: m.no\n */`],
    ['文字列', String.raw`x("{ // covers: m.no", "\"{", "\\", "{");`],
    ['複数行の文字列', `x("\n// covers: m.no\n{ \\\n {");`],
    ['バイト文字列と C 文字列', String.raw`x(b"\"{", c"\"{");`],
    ['# のない生文字列', String.raw`x(r"\", "{", br"\", "{");`],
    ['生文字列', `x(r#"\n// covers: m.no\n"{"#, r##""#{"##);`],
    ['生のバイト文字列と C 文字列', `x(br#""{"#, cr#""{"#);`],
    ['生識別子', `let r#type = r#fn("{"); let br = r#"{"#;`],
    ['文字リテラル', String.raw`x('{', '"', '{', '\'','{', '\\','{');`],
    ['バイトの文字リテラル', String.raw`x(b'{', b'"', b'\'',b'{');`],
    // コードポイントで数えないと、間の ',' を文字リテラルと読み違える
    ['ASCII でない文字リテラル', `x('あ','{','😀','{');`],
    ['エスケープした文字リテラル', String.raw`x('\u{7b}','{','\x7b','{');`],
    ['ライフタイム', `fn f<'a>(x: &'a str, _: &'static str) { g::<'a>('{') }`],
    ['ラベル', `'a: loop { 'b: { break 'a; } }`],
  ])('%s に惑わされない', (_, code) => {
    const source = `
#[test]
fn before() {
    ${code}
}
// covers: m.yes
#[test]
fn after() {}
`
    expect(testNames(source)).toEqual(['before', 'after'])
    expect(marks(source)).toEqual([['m.yes', 'after']])
  })

  it('行番号は、CRLF や複数行の文字列・コメントがあってもずれない', () => {
    const source = [
      'const A: &str = "', // 1
      '";', // 2
      '/*', // 3
      '*/', // 4
      '#[test]', // 5
      '// covers: m.a', // 6
      'fn a() {}', // 7
    ].join('\r\n')
    const { tests, marks } = scanRust(source)
    expect(tests[0].line).toBe(7)
    expect(marks[0]).toMatchObject({ line: 6, ids: ['m.a'] })
  })

  it.each([
    ['シバン', '#!/usr/bin/env run-cargo-script', false],
    ['BOM の後ろのシバン', '\uFEFF#!/usr/bin/env run-cargo-script', false],
    ['ファイルの属性', '#![cfg(unix)]', true],
    ['空白のあるファイルの属性', '#! [cfg(unix)]', true],
  ])('先頭の %s を読み分け、次のアイテムを読み飛ばさない', (_, head, cfg) => {
    const { tests, mods, conditional } = scanRust(
      `${head}\nmod a;\n#[test]\nfn t() {}`,
    )
    expect(mods.map((m) => m.name)).toEqual(['a'])
    expect(tests.map((t) => t.line)).toEqual([4])
    expect(conditional).toBe(cfg)
  })
})

describe('テスト関数', () => {
  it.each([
    '#[test]',
    '# [ test ]',
    '#[tokio::test]',
    '#[tokio::test(start_paused = true, flavor = "current_thread")]',
    '#[test_log::test(tokio::test)]',
    '#[ignore = "]"]\n#[test]',
    '#[test]\n#[cfg_attr(windows, ignore)]',
    '#[cfg_attr(not(target_arch = "wasm32"), test)]',
  ])('%s の付いた関数はテスト', (attrs) => {
    expect(testNames(`${attrs}\npub(crate) async fn a() {}`)).toEqual(['a'])
  })

  it.each([
    '#[bench]',
    '#[cfg(test)]',
    '#[rstest]',
    '#[test_case(1)]',
    '#[testing(test)]',
    '#[doc = "test"]',
  ])('%s だけの関数はテストではない', (attrs) => {
    expect(testNames(`${attrs}\nfn a() {}`)).toEqual([])
  })

  it.each([
    'extern "C" fn a() {',
    'pub unsafe extern fn a() {',
    'fn a() -> Arr<{ 1 + 1 }> {',
    'fn a() -> Pair<u8, { N }> {',
    'fn a() -> Result<(), Box<dyn Fn() -> u8>> {',
    'fn a()\nwhere\n    Arr<{ 2 }>: Sized,\n{',
  ])('%s の本体の始まりを取り違えない', (head) => {
    const source = `#[test]\n${head}\n// covers: m.a\n}\n#[test]\nfn b() {}`
    expect(testNames(source)).toEqual(['a', 'b'])
    expect(marks(source)).toEqual([['m.a', 'a']])
  })

  it('インラインモジュールの入れ子を名前に含め、関数や impl の中は見ない', () => {
    const source = `
const F: fn() = main; static X: [u8; 2] = [0; 2];
weak!(fn getauxval(x: u32) -> *mut u8);
fn main() { #[test] fn no() {} }
impl Foo<{ 1 }> { #[test] fn no(&self) {} }
extern "C" { fn external(); }
pub extern "C" fn abi() { #[test] fn no() {} }
mod tests {
    use super::*;
    pub mod nested { #[test] fn deep() -> Result<(), [u8; { 1 }]> { Ok(()) } }
    #[test]
    fn r#match() {}
}
#[test]
fn last() {}
`
    expect(testNames(source)).toEqual([
      'tests::nested::deep',
      'tests::match',
      'last',
    ])
  })

  it('#[should_panic] は、どの書き方でも分かる', () => {
    const shouldPanic = (attr: string) =>
      scanRust(`#[test]\n${attr}\nfn a() {}`).tests[0].shouldPanic
    expect(shouldPanic('#[should_panic]')).toBe(true)
    expect(shouldPanic('#[should_panic(expected = "boom")]')).toBe(true)
    expect(shouldPanic('#[should_panic = "boom"]')).toBe(true)
    // 条件しだいなので、仕様を満たさないことを確かめているとは言えない
    expect(shouldPanic('#[cfg_attr(debug_assertions, should_panic)]')).toBe(
      false,
    )
  })

  it.each([
    [false, '#[test] fn a() {}'],
    [false, '#[cfg(test)] mod t { #[test] fn a() {} }'],
    [false, '#[cfg_attr(windows, ignore)] #[test] fn a() {}'],
    [true, '#[cfg(windows)] #[test] fn a() {}'],
    [true, '#[test] #[cfg(all(test, unix))] fn a() {}'],
    [true, '#[cfg(feature = "x")] mod t { mod u { #[test] fn a() {} } }'],
    [true, 'mod t { #![cfg(unix)] #[test] fn a() {} }'],
    [true, '#![cfg(target_os = "linux")]\n#[test] fn a() {}'],
    [true, '#[cfg_attr(not(miri), test)] fn a() {}'],
    [true, 'cfg_if! { if #[cfg(unix)] { #[test] fn a() {} } else {} }'],
    [true, 'x! { cfg_if::cfg_if! { if #[cfg(unix)] { #[test] fn a() {} } } }'],
    [false, 'x! { y! { #[test] fn a() {} } }'],
  ])('cfg で外れることがあるか: %s <- %s', (conditional, source) => {
    expect(scanRust(source).tests).toEqual([
      expect.objectContaining({ conditional }),
    ])
  })

  it('マクロの呼び出しに書いたテストは拾い、マクロの定義の中は見ない', () => {
    const source = `
proptest! {
    #![proptest_config(Config { cases: 10 })]
    #[test]
    fn parses(s in "\\\\PC*") { /* covers: m.no */ }
}
macro_rules! make { ($n:ident) => { #[test] fn $n() {} #[test] fn fixed() {} }; }
make! { generated }
`
    expect(testNames(source)).toEqual(['parses'])
  })
})

describe('紐づけのコメント', () => {
  it.each([
    ['属性の前', '// covers: m.a\n#[test]\nfn a() {}'],
    ['属性の間', '#[test]\n// covers: m.a\n#[ignore]\nfn a() {}'],
    ['属性と同じ行の後ろ', '#[test] // covers: m.a\nfn a() {}'],
    ['doc コメントの間', '/// x\n/// covers: m.a\n/// y\n#[test]\nfn a() {}'],
    ['可視性や修飾子の間', '#[test]\npub\n// covers: m.a\nasync fn a() {}'],
    [
      'doc コメントの空行の前',
      '/// covers: m.a\n///\n/// y\n#[test]\nfn a() {}',
    ],
    ['空行のある属性の前', '// covers: m.a\n#[test]\n\nfn a() {}'],
    ['属性の後ろで空行の前', '#[test]\n// covers: m.a\n\nfn a() {}'],
    ['本体の始まりと同じ行', '#[test]\nfn a() { // covers: m.a\n}'],
    ['本体の終わり', '#[test]\nfn a() {\n    x();\n    // covers: m.a\n}'],
    ['入れ子のブロック', '#[test]\nfn a() { if x { y! {\n//covers:m.a\n} } }'],
    ['中の関数', '#[test]\nfn a() {\n fn b() {\n  // covers: m.a\n }\n}'],
  ])('%s にあれば、そのテストに紐づく', (_, source) => {
    expect(marks(source)).toEqual([['m.a', 'a']])
  })

  it.each([
    ['テストでない関数の前', '// covers: m.a\nfn b() {}\n#[test]\nfn a() {}'],
    ['テストでない関数の中', 'fn b() {\n// covers: m.a\n}\n#[test]\nfn a() {}'],
    ['ほかのアイテムの前', '// covers: m.a\nuse x::y;\n#[test]\nfn a() {}'],
    ['前の } と同じ行', 'fn b() {} // covers: m.a\n#[test]\nfn a() {}'],
    ['自分の } と同じ行', '#[test]\nfn a() {} // covers: m.a'],
    ['前の ; と同じ行', 'use x::y; // covers: m.a\n#[test]\nfn a() {}'],
    ['mod の { と同じ行', 'mod t { // covers: m.a\n#[test]\nfn a() {} }'],
    ['関数名と本体の間', '#[test]\nfn a()\n// covers: m.a\n{}'],
    ['ファイルの属性の前', '// covers: m.a\n#![allow(x)]\n#[test]\nfn a() {}'],
    ['後ろにテストがない', '#[test]\nfn a() {}\n// covers: m.a\n'],
    ['空行をはさんだ前', '// covers: m.a\n\n#[test]\nfn a() {}'],
    ['CRLF の空行の前', '// covers: m.a\r\n\r\n#[test]\r\nfn a() {}'],
  ])('%s にあれば、テストの外', (_, source) => {
    expect(marks(source)).toEqual([['m.a', 'outside']])
  })

  it('消したテストやコメントアウトしたテストに付いていた行は、次のテストに紐づかない', () => {
    const source = `
// covers: m.commented_out
// #[test]
// fn old() {
//     assert_eq!(1, 2);
// }

// covers: m.deleted

// covers: m.real
#[test]
fn a() {}
`
    expect(marks(source)).toEqual([
      ['m.commented_out', 'outside'],
      ['m.deleted', 'outside'],
      ['m.real', 'a'],
    ])
  })

  it('ブロックコメントと //! は見ない', () => {
    const source = `//! covers: m.a
/* covers: m.b */
#[test]
fn a() { /* // covers: m.c */ }
`
    expect(marks(source)).toEqual([])
  })

  it('ID はカンマで区切り、抜けているところも残す', () => {
    const source = `
// covers: g.a, g.b
// pinsCurrent: g.c
// covers:
// covers: g.d,
#[test]
fn a() {}
`
    expect(scanRust(source).marks.map((m) => [m.fn, m.ids])).toEqual([
      ['covers', ['g.a', 'g.b']],
      ['pinsCurrent', ['g.c']],
      ['covers', ['']],
      ['covers', ['g.d', '']],
    ])
  })
})

describe('mod の解決', () => {
  const T = '#[test] fn t() {}'
  /** テスト名 -> 書いてあるファイル */
  const located = (files: Record<string, string>) => {
    const root = tempFiles(files)
    const crate = loadCrate(path.join(root, 'src/lib.rs'))
    return Object.fromEntries(
      [...crate.tests].map(([name, places]) => [
        name,
        places
          .map((p) => path.relative(root, p.file).replaceAll('\\', '/'))
          .join(' '),
      ]),
    )
  }

  // 期待値は rustc がコンパイルした結果と同じ
  it('Rust のリファレンスどおりにファイルを探す', () => {
    expect(
      located({
        'src/lib.rs': `
          mod plain;
          mod dir;
          #[path = "elsewhere/odd.rs"] mod by_path;
          mod inline {
            mod child;
            #[path = "other.rs"] mod renamed;
            pub mod deeper { mod leaf; }
          }
          #[path = "thread_files"]
          mod thread { #[path = "tls.rs"] mod local_data; mod plain_child; }
          mod r#type;
          mod missing;`,
        'src/plain.rs': `
          mod child;
          mod inline {
            mod leaf;
            #[path = "x.rs"] mod with_path;
            #[path = "abs"] mod inner { mod z; }
          }
          #[path = "sib.rs"] mod sib;
          #[path = "pdir"] mod with_dir { mod q; }
          ${T}`,
        'src/dir/mod.rs': `mod a; ${T}`,
        'src/dir/a.rs': 'mod b;',
        'src/elsewhere/odd.rs': `mod sibling; ${T}`,
        ...Object.fromEntries(
          [
            'dir/a/b',
            'elsewhere/sibling',
            'inline/child',
            'inline/other',
            'inline/deeper/leaf',
            'thread_files/tls',
            'thread_files/plain_child',
            'type',
            'plain/child',
            'plain/inline/leaf',
            'plain/inline/x',
            'plain/inline/abs/z',
            'sib',
            'pdir/q',
          ].map((f) => [`src/${f}.rs`, T]),
        ),
      }),
    ).toEqual({
      'plain::child::t': 'src/plain/child.rs',
      'plain::inline::leaf::t': 'src/plain/inline/leaf.rs',
      'plain::inline::with_path::t': 'src/plain/inline/x.rs',
      'plain::inline::inner::z::t': 'src/plain/inline/abs/z.rs',
      'plain::sib::t': 'src/sib.rs',
      'plain::with_dir::q::t': 'src/pdir/q.rs',
      'plain::t': 'src/plain.rs',
      'dir::a::b::t': 'src/dir/a/b.rs',
      'dir::t': 'src/dir/mod.rs',
      'by_path::sibling::t': 'src/elsewhere/sibling.rs',
      'by_path::t': 'src/elsewhere/odd.rs',
      'inline::child::t': 'src/inline/child.rs',
      'inline::renamed::t': 'src/inline/other.rs',
      'inline::deeper::leaf::t': 'src/inline/deeper/leaf.rs',
      'thread::local_data::t': 'src/thread_files/tls.rs',
      'thread::plain_child::t': 'src/thread_files/plain_child.rs',
      'type::t': 'src/type.rs',
    })
  })

  it('cfg で切り替えたファイルはどれも読み、同じファイルは 1 回だけ数える', () => {
    expect(
      located({
        'src/lib.rs': `
          #[cfg_attr(unix, path = "os_unix.rs")]
          #[cfg_attr(windows, path = "os_windows.rs")]
          mod os;
          #[cfg(feature = "x")] pub mod twice;
          #[cfg(not(feature = "x"))] mod twice;
          cfg_if! { if #[cfg(unix)] { mod a; } else { mod b; } }`,
        'src/os_unix.rs': `${T} #[test] fn only_unix() {}`,
        'src/os_windows.rs': T,
        'src/twice.rs': T,
        'src/a.rs': T,
        'src/b.rs': T,
      }),
    ).toEqual({
      'os::t': 'src/os_unix.rs src/os_windows.rs',
      'os::only_unix': 'src/os_unix.rs',
      'twice::t': 'src/twice.rs',
      'a::t': 'src/a.rs',
      'b::t': 'src/b.rs',
    })
  })

  it('循環していても止まる', () => {
    expect(
      located({
        'src/lib.rs': `#[path = "a.rs"] mod a; ${T}`,
        'src/a.rs': `#[path = "lib.rs"] mod back; ${T}`,
      }),
    ).toEqual({ t: 'src/lib.rs', 'a::t': 'src/a.rs' })
  })

  it('結果の名前は、r# と Unicode の正規化の違いを越えて照合する', () => {
    const root = tempFiles({
      'src/lib.rs': `mod r#type { #[test] fn r#match() {} }
        #[test] fn ${'が'.normalize('NFD')}() {}`,
    })
    const crate = loadCrate(path.join(root, 'src/lib.rs'))
    expect(locateTest(crate, 'r#type::r#match')).toMatchObject({
      inSource: true,
      places: [{ names: ['type', 'match'] }],
    })
    expect(locateTest(crate, 'が'.normalize('NFC')).inSource).toBe(true)
  })

  it('ソースに見つからない名前は、いちばん長く一致するモジュールのファイルに置く', () => {
    const root = tempFiles({
      'src/lib.rs': 'mod db;',
      'src/db.rs': 'mod tracks;',
      'src/db/tracks.rs': 'mod tests { make_tests!(a, b); }',
    })
    const crate = loadCrate(path.join(root, 'src/lib.rs'))
    expect(locateTest(crate, 'db::tracks::tests::a')).toEqual({
      inSource: false,
      places: [
        {
          file: path.join(root, 'src/db/tracks.rs'),
          names: ['tests', 'a'],
          line: 0,
        },
      ],
    })
  })
})
