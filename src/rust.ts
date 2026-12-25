// Rust のソースを字句だけ見て、テスト関数・mod の宣言・紐づけのコメントを拾う。構文解析はしない。
// cargo test の結果にはファイル名が出ないので、クレートのルートから mod をたどって対応を作る。

import { existsSync, readFileSync, realpathSync } from 'node:fs'
import path from 'node:path'

export type RustTest = {
  /** ファイルの中のインラインモジュールと関数の名前（外側から順に） */
  names: string[]
  line: number
  shouldPanic: boolean
  /** cfg で外れて、結果に出ないことがある */
  conditional: boolean
}

export type RustMark = {
  fn: 'covers' | 'pinsCurrent'
  /** カンマで区切ったストーリー ID。抜けているところは空文字 */
  ids: string[]
  line: number
  /** テストの直前でも本体の中でもなければ undefined */
  test?: RustTest
}

type InlineMod = { name: string; path?: string }

type FileMod = {
  /** 囲んでいるインラインモジュール（外側から順に） */
  parents: InlineMod[]
  name: string
  /** #[path] の値。undefined は既定の場所。cfg_attr で切り替えていれば複数になる */
  paths: (string | undefined)[]
  conditional: boolean
}

export type RustFile = {
  tests: RustTest[]
  marks: RustMark[]
  mods: FileMod[]
  /** 先頭の #![cfg(…)] で、ファイルごと外れることがある */
  conditional: boolean
}

// 行コメント | ブロックコメントの始まり | 生文字列 | 文字列 | 文字 | 識別子 | 記号（ライフタイムの ' も）
const TOKEN =
  /\/\/[^\n]*|\/\*|[bc]?r(#*)"[\s\S]*?"\1|"[^"\\]*(?:\\[\s\S][^"\\]*)*"|'(?:\\[\s\S][^']*|[^\\'\n])'|(?:r#)?[\p{ID_Start}_]\p{ID_Continue}*|\S/gu
const MARK = /^\/\/\/?\s*(covers|pinsCurrent):(.*)/

type Token = { text: string; line: number }

/** `/*` の位置から、対応する終わりの次の位置を探す（ブロックコメントは入れ子になる） */
const endOfBlockComment = (text: string, start: number) => {
  let depth = 0
  for (const m of text.slice(start).matchAll(/\/\*|\*\//g)) {
    depth += m[0] === '/*' ? 1 : -1
    if (depth === 0) return start + m.index + 2
  }
  return text.length
}

const tokenize = (text: string) => {
  const tokens: Token[] = []
  /** position は、コメントの前にある字句の数 */
  const marks: (RustMark & { position: number })[] = []
  const re = new RegExp(TOKEN)
  let line = 1
  let counted = 0
  for (let m = re.exec(text); m; m = re.exec(text)) {
    for (; counted < m.index; counted++) if (text[counted] === '\n') line++
    if (m[0] === '/*') {
      re.lastIndex = endOfBlockComment(text, m.index)
    } else if (m[0].startsWith('//')) {
      const mark = MARK.exec(m[0])
      if (mark)
        marks.push({
          fn: mark[1] as RustMark['fn'],
          ids: mark[2].split(',').map((id) => id.trim()),
          line,
          position: tokens.length,
        })
    } else {
      tokens.push({ text: m[0], line })
    }
  }
  return { tokens, marks }
}

/** cargo は、識別子を NFC にそろえ、キーワードには r# を付けて表示する */
const plainName = (ident: string) => ident.replace(/^r#/, '').normalize('NFC')

const OPEN = new Set(['{', '(', '['])
const CLOSE = new Set(['}', ')', ']'])
const IDENT = /^[\p{ID_Start}_]/u
// 属性と同じく、fn や mod の前に付く
const MODIFIERS = new Set(['pub', 'const', 'async', 'unsafe'])

/** 空白を除いた属性の中身。cfg_attr の中にあったものは maybe */
type Attr = { text: string; maybe: boolean }

const isTestAttr = (a: Attr) => /^(?:[^([{=]*::)?test(?:\(|$)/.test(a.text)
const isShouldPanic = (a: Attr) =>
  !a.maybe && /^should_panic(?:[(=]|$)/.test(a.text)
/** cfg(test) は cargo test なら必ず有効なので数えない */
const isExcluding = (a: Attr) =>
  a.text.startsWith('cfg(') && (a.maybe || a.text !== 'cfg(test)')
/** #[path = "…"] の値 */
const pathOf = (a: Attr) => {
  const m = /^path=(r#*)?"([\s\S]*)"#*$/.exec(a.text)
  return m?.[1] ? m[2] : m?.[2].replace(/\\(.)/g, '$1')
}

type Scope = {
  mods: InlineMod[]
  conditional: boolean
  /** マクロの呼び出しの中。proptest! や cfg_if! のように、アイテムが並んでいるものとして読む */
  macro: boolean
}

/** テスト関数と、その範囲（字句の位置）。start: 属性などを含む始まり、end: 本体の } の次 */
type FoundTest = {
  test: RustTest
  start: number
  fn: number
  body: number
  end: number
}

export const scanRust = (text: string): RustFile => {
  // rustc と同じく、先頭の #!/usr/bin/env … の行は除く（#![…] は属性）
  const { tokens, marks } = tokenize(
    text.replace(/^\uFEFF?#!(?!\s*\[)[^\n]*/, ''),
  )
  const tests: FoundTest[] = []
  const mods: FileMod[] = []
  const root: Scope = { mods: [], conditional: false, macro: false }

  let i = 0
  const at = (offset = 0) => tokens[i + offset]?.text ?? ''

  /** 開きかっこにいるとき、対応する閉じかっこの次へ進む */
  const skipGroup = () => {
    let depth = 0
    do {
      if (OPEN.has(at())) depth++
      else if (CLOSE.has(at())) depth--
      i++
    } while (depth > 0 && i < tokens.length)
  }

  /** 属性の [ にいるとき、中身を読む。cfg_attr(条件, 属性…) は中の属性に開く */
  const readAttrs = (): Attr[] => {
    const from = i + 1
    skipGroup()
    const body = tokens.slice(from, i - 1).map((t) => t.text)
    if (body[0] !== 'cfg_attr') return [{ text: body.join(''), maybe: false }]
    const args = ['']
    let depth = 0
    for (const t of body.slice(2, -1)) {
      if (OPEN.has(t)) depth++
      else if (CLOSE.has(t)) depth--
      if (t === ',' && depth === 0) args.push('')
      else args[args.length - 1] += t
    }
    return args.slice(1).map((text) => ({ text, maybe: true }))
  }

  const readFn = (
    start: number,
    attrs: Attr[],
    { mods }: Scope,
    conditional: boolean,
  ) => {
    const fn = i
    let angles = 0 // < > の中の { は、本体ではなく Foo<{ N }> のような型の引数
    while (i < tokens.length && !/^[;})\]]$/.test(at())) {
      if (at() === '{' && angles <= 0) break
      if (OPEN.has(at())) {
        skipGroup()
        continue
      }
      if (at() === '<') angles++
      else if (at() === '>' && at(-1) !== '-') angles--
      i++
    }
    if (at() !== '{') return
    const body = i
    skipGroup()
    const testAttrs = attrs.filter(isTestAttr)
    if (testAttrs.length === 0) return
    const test = {
      names: [...mods.map((m) => m.name), plainName(tokens[fn + 1].text)],
      line: tokens[fn].line,
      shouldPanic: attrs.some(isShouldPanic),
      conditional: conditional || testAttrs.every((a) => a.maybe),
    }
    tests.push({ test, start, fn, body, end: i })
  }

  const readMod = (attrs: Attr[], scope: Scope, conditional: boolean) => {
    const name = plainName(at(1))
    const paths = attrs.filter((a) => pathOf(a) !== undefined)
    const fixed = paths.filter((a) => !a.maybe).map(pathOf)[0]
    const switched = paths.filter((a) => a.maybe).map(pathOf)
    i += 2
    if (at() === '{') {
      i++
      const parents = [...scope.mods, { name, path: fixed }]
      readItems({ mods: parents, conditional, macro: false })
      i++
    } else if (at() === ';') {
      mods.push({
        parents: scope.mods,
        name,
        paths: [...switched, fixed],
        conditional: conditional || switched.length > 0,
      })
    }
  }

  /** fn と mod のほかは、; か { … } まで読み飛ばす */
  const readOther = (scope: Scope, conditional: boolean) => {
    while (i < tokens.length && at() !== ';' && !CLOSE.has(at())) {
      const token = at()
      if (!OPEN.has(token)) {
        i++
        continue
      }
      if (scope.macro || at(-1) === '!') {
        // cfg_if! など、名前が cfg で始まるマクロの中は、条件で外れることがある
        const excluding = at(-1) === '!' && at(-2).startsWith('cfg')
        i++
        readItems({
          mods: scope.mods,
          conditional: conditional || excluding,
          macro: true,
        })
        i++
      } else skipGroup()
      if (token === '{') return
    }
  }

  /** 閉じかっこか終わりまで、アイテムを順に読む */
  const readItems = (scope: Scope) => {
    while (i < tokens.length && !CLOSE.has(at())) {
      let start = i
      const attrs: Attr[] = []
      for (;;) {
        if (at() === '#' && at(1) === '[') {
          i++
          attrs.push(...readAttrs())
        } else if (at() === '#' && at(1) === '!' && at(2) === '[') {
          i += 2
          if (readAttrs().some(isExcluding)) scope.conditional = true
          start = i
        } else if (at() === 'pub' && at(1) === '(') {
          i++
          skipGroup()
        } else if (MODIFIERS.has(at())) {
          i++
        } else if (at() === 'extern') {
          i += at(1).endsWith('"') ? 2 : 1 // extern "C"
        } else break
      }
      const conditional = scope.conditional || attrs.some(isExcluding)
      if (at() === 'fn' && IDENT.test(at(1)))
        readFn(start, attrs, scope, conditional)
      else if (at() === 'mod' && IDENT.test(at(1)))
        readMod(attrs, scope, conditional)
      else readOther(scope, conditional)
      if (at() === ';') i++
    }
  }

  while (i < tokens.length) {
    readItems(root)
    i++ // 対応する相手のない閉じかっこ
  }

  const lines = text.split('\n')
  return {
    tests: tests.map((t) => t.test),
    marks: marks.map(({ position, ...mark }) => {
      const found = tests.find((t) => {
        if (position > t.body && position < t.end) return true
        if (position < t.start || position > t.fn) return false
        // 前のアイテムと同じ行にあるコメントは、どちらに付くか分からない
        if (tokens[t.start - 1]?.line === mark.line) return false
        // 空行をはさんだコメントは、消したテストに付いていたものかもしれない
        return lines
          .slice(mark.line, tokens[t.start].line - 1)
          .every((l) => l.trim())
      })
      return { ...mark, test: found?.test }
    }),
    mods,
    conditional: root.conditional,
  }
}

export type RustCrate = {
  /** ルートと、mod で読み込むファイル。cfg で切り替えていれば、同じ path のものが複数ある */
  modules: { path: string[]; file: string; conditional: boolean }[]
  /** key: モジュールのパスと関数名を :: でつないだもの */
  tests: Map<string, { file: string; names: string[]; line: number }[]>
}

/**
 * クレートのルートのファイルから mod をたどる。ファイルの探し方は
 * https://doc.rust-lang.org/reference/items/modules.html のとおり
 */
export const loadCrate = (root: string): RustCrate => {
  const crate: RustCrate = { modules: [], tests: new Map() }
  const seen = new Set<string>()

  /** stem: mod.rs 系でないファイル（a.rs）の、子を置くディレクトリの名前 */
  const load = (
    file: string,
    stem: string | undefined,
    modPath: string[],
    outerConditional: boolean,
    ancestors: string[],
  ) => {
    const real = realpathSync(file)
    const key = JSON.stringify([modPath, real])
    // 可視性などを cfg で変えて同じ mod を 2 回書いたものは 1 つに数え、循環は打ち切る
    if (seen.has(key) || ancestors.includes(real)) return
    seen.add(key)
    const source = scanRust(readFileSync(file, 'utf8'))
    const conditional = outerConditional || source.conditional
    crate.modules.push({ path: modPath, file: real, conditional })
    for (const { names, line } of source.tests) {
      const name = [...modPath, ...names].join('::')
      const list = crate.tests.get(name) ?? []
      list.push({ file: real, names, line })
      crate.tests.set(name, list)
    }
    for (const m of source.mods) {
      let dir = path.dirname(file)
      let prefix = stem ?? ''
      for (const p of m.parents) {
        dir = p.path
          ? path.resolve(dir, p.path)
          : path.join(dir, prefix, p.name)
        prefix = ''
      }
      for (const p of m.paths) {
        const flat = path.join(dir, prefix, `${m.name}.rs`)
        const child =
          p !== undefined
            ? path.resolve(dir, p)
            : existsSync(flat)
              ? flat
              : path.join(dir, prefix, m.name, 'mod.rs')
        if (!existsSync(child)) continue
        load(
          child,
          child === flat && p === undefined ? m.name : undefined,
          [...modPath, ...m.parents.map((q) => q.name), m.name],
          conditional || m.conditional,
          [...ancestors, real],
        )
      }
    }
  }
  load(root, undefined, [], false, [])
  return crate
}

/** 結果に出るテスト名を、RustTest の names と同じ書き方の、モジュールと関数の名前に分ける */
export const splitTestName = (testName: string) =>
  testName.split('::').map(plainName)

/** 結果のテスト名が書いてある場所を返す。cfg で切り替えた同じ名前のテストがあると、複数になる */
export const locateTest = (crate: RustCrate, testName: string) => {
  const names = splitTestName(testName)
  const found = crate.tests.get(names.join('::'))
  if (found) return { inSource: true, places: found }
  // マクロが作ったテストなど。いちばん長く一致するモジュールのファイルに置く
  const mod = crate.modules
    .filter((m) => m.path.every((p, k) => p === names[k]))
    .reduce((a, b) => (b.path.length > a.path.length ? b : a))
  return {
    inSource: false,
    places: [{ file: mod.file, names: names.slice(mod.path.length), line: 0 }],
  }
}
