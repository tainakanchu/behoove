import { execFileSync, spawnSync } from 'node:child_process'
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { ScriptTarget } from 'typescript/ast'
import { API, ModuleKind } from 'typescript/sync'
import { repo } from './helpers.ts'

const write = (root: string, files: Record<string, string>) => {
  for (const [name, text] of Object.entries(files)) {
    const file = path.join(root, name)
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, text)
  }
}

// tsx から起動すると、tsx のフックが足りない処理を補って、読み込みの不具合が隠れる。
// 配布物と同じ JavaScript に変換し、Node だけで動かす
const pkg = mkdtempSync(path.join(tmpdir(), 'behoove-'))
beforeAll(() => {
  const src = path.join(repo, 'src')
  const ts = new API()
  write(pkg, {
    'package.json':
      '{ "name": "behoove", "type": "module", "exports": "./dist/index.js" }',
    ...Object.fromEntries(
      readdirSync(src).map((f) => [
        `dist/${f.replace(/\.ts$/, '.js')}`,
        ts.transpileModule(readFileSync(path.join(src, f), 'utf8'), {
          compilerOptions: {
            target: ScriptTarget.ES2022,
            module: ModuleKind.ESNext,
            rewriteRelativeImportExtensions: true,
          },
        }).outputText,
      ]),
    ),
  })
  ts.close()
  // junction なら Windows でも権限なしで作れる
  symlinkSync(
    path.join(repo, 'node_modules'),
    path.join(pkg, 'node_modules'),
    'junction',
  )
})

const project = (files: Record<string, string>) => {
  const root = mkdtempSync(path.join(tmpdir(), 'behoove-'))
  execFileSync('git', ['init', '-q'], { cwd: root })
  write(root, {
    '.gitignore': 'node_modules/\n.behoove/\nresults.json\n',
    'package.json': '{ "type": "module" }',
    'results.json': '{ "testResults": [] }',
    ...files,
  })
  // 利用者のプロジェクトと同じく、ESM だけの behoove を node_modules から読ませる
  for (const f of ['package.json', 'dist/index.js'])
    cpSync(path.join(pkg, f), path.join(root, 'node_modules/behoove', f))
  return root
}

const check = (root: string, env: NodeJS.ProcessEnv = process.env) => {
  const r = spawnSync(
    process.execPath,
    [
      path.join(pkg, 'dist/cli.js'),
      ...['check', '--root', root],
      ...['--results', path.join(root, 'results.json'), '--json'],
    ],
    { cwd: root, env, encoding: 'utf8' },
  )
  expect(r.stderr).toBe('')
  const report = JSON.parse(r.stdout) as {
    stories: { id: string; links: unknown[] }[]
    problems: unknown[]
  }
  return {
    ids: report.stories.map((s) => s.id).sort(),
    unlinked: report.stories
      .filter((s) => s.links.length === 0)
      .map((s) => s.id),
    problems: report.problems,
  }
}

const IMPORT = `import { defineStories } from 'behoove'\n`
const group = (id: string) =>
  `defineStories({ id: ${id}, title: 't', stories: { a: { title: 'a' } } })`

describe('ストーリーファイルの読み込み', () => {
  it.each(['module', 'commonjs'])(
    'named・default・両方の export を、その名前で参照できる（type: %s）',
    (type) => {
      const root = project({
        'package.json': JSON.stringify({ type }),
        'named.test-stories.ts': `${IMPORT}export const g = ${group("'named'")}`,
        'default.test-stories.ts': `${IMPORT}export default ${group("'default'")}`,
        // default がグループでなくても、ほかの export は読める
        'null.test-stories.ts': `${IMPORT}export const g = ${group("'null'")}\nexport default null`,
        'mixed.test-stories.ts': `${IMPORT}const g = ${group("'mixed'")}\nexport { g, g as alias }\nexport default ${group("'mixedDefault'")}`,
        // 名前空間の export はグループではない。default の中身を取り出して数えない
        'ns.test-stories.ts': `export * as ns from './default.test-stories.ts'`,
        'a.test.ts': `
          import { covers } from 'behoove'
          import { g as named } from './named.test-stories.ts'
          import def from './default.test-stories.ts'
          import { g as nul } from './null.test-stories.ts'
          import mixedDefault, { g as mixed, alias } from './mixed.test-stories.ts'
          it('a', () => {
            covers(named.stories.a, def.stories.a, nul.stories.a)
            covers(mixedDefault.stories.a, mixed.stories.a, alias.stories.a)
          })`,
      })
      expect(check(root)).toEqual({
        ids: ['default.a', 'mixed.a', 'mixedDefault.a', 'named.a', 'null.a'],
        unlinked: [],
        problems: [],
      })
    },
  )

  it('どの拡張子も読め、export = と module.exports = のグループは default になる', () => {
    const cjs = (id: string) =>
      `{ id: '${id}', title: 't', refs: [], stories: { a: { id: '${id}.a', title: 'a' } } }`
    const root = project({
      'mts.test-stories.mts': `${IMPORT}export const g = ${group("'mts'")}`,
      'mjs.test-stories.mjs': `${IMPORT}export const g = ${group("'mjs'")}`,
      'js.test-stories.js': `${IMPORT}export const g = ${group("'js'")}`,
      // 要素を評価しない JSX は、React がなくても読める
      'tsx.test-stories.tsx': `${IMPORT}export const g = ${group("'tsx'")}\nexport const View = () => <b>x</b>`,
      'cts.test-stories.cts': `import b = require('behoove')\nexport = b.${group("'cts'")}`,
      'cjs.test-stories.cjs': `exports.g = ${cjs('cjs')}`,
      'cjsDefault.test-stories.cjs': `module.exports = ${cjs('cjsDefault')}`,
      'a.test.ts': `
        import { covers } from 'behoove'
        import { g as mts } from './mts.test-stories.mts'
        import { g as mjs } from './mjs.test-stories.mjs'
        import { g as js } from './js.test-stories.js'
        import { g as tsx } from './tsx.test-stories.tsx'
        import cts from './cts.test-stories.cts'
        import { g as cjs } from './cjs.test-stories.cjs'
        import cjsDefault from './cjsDefault.test-stories.cjs'
        it('a', () => {
          covers(mts.stories.a, mjs.stories.a, js.stories.a, tsx.stories.a)
          covers(cts.stories.a, cjs.stories.a, cjsDefault.stories.a)
        })`,
    })
    expect(check(root)).toEqual({
      ids: [
        'cjs.a',
        'cjsDefault.a',
        'cts.a',
        'js.a',
        'mjs.a',
        'mts.a',
        'tsx.a',
      ],
      unlinked: [],
      problems: [],
    })
  })

  it('相対 import（拡張子なし・.js 表記も）と top-level await を使える', () => {
    const root = project({
      'lib/a.ts': `export const a: string = 'a'`,
      'lib/b.ts': `export const b: string = 'b'`,
      'lib/c.ts': `export const c: string = 'c'`,
      'x.test-stories.ts': `${IMPORT}
        import { a } from './lib/a.ts'
        import { b } from './lib/b'
        import { c } from './lib/c.js'
        const d = await Promise.resolve('d')
        export const g = ${group('a + b + c + d')}`,
    })
    expect(check(root).ids).toEqual(['abcd.a'])
  })

  it('空白・日本語・URL で特別な意味を持つ文字を含むパスでも読める', () => {
    const dirs = ['sp ace', '日本語', 'ha#sh', 'per%20cent']
    const root = project(
      Object.fromEntries(
        dirs.flatMap((dir, i) => [
          [`${dir}/id.ts`, `export const id = 'p${i}'`],
          [
            `${dir}/x.test-stories.ts`,
            `${IMPORT}import { id } from './id.ts'\nexport const g = ${group('id')}`,
          ],
        ]),
      ),
    )
    expect(check(root).ids).toEqual(['p0.a', 'p1.a', 'p2.a', 'p3.a'])
  })

  it('別のストーリーファイルから再 export したグループは 1 回だけ数える', () => {
    const root = project({
      'a.test-stories.ts': `export { g } from './b.test-stories.ts'`,
      'b.test-stories.ts': `${IMPORT}export const g = ${group("'b'")}`,
    })
    expect(check(root)).toMatchObject({ ids: ['b.a'], problems: [] })
  })

  it('tsconfig.json の paths と jsx に従う', () => {
    const root = project({
      'tsconfig.base.json': `{
        // コメントと extends も読める
        "compilerOptions": { "jsx": "react-jsx", "jsxImportSource": "fake-jsx" },
      }`,
      'tsconfig.json': `{
        "extends": "./tsconfig.base.json",
        "compilerOptions": { "paths": { "@/*": ["./lib/*"] } }
      }`,
      'lib/id.ts': `export const id = 'alias'`,
      'node_modules/fake-jsx/package.json':
        '{ "name": "fake-jsx", "type": "module", "exports": { "./jsx-runtime": "./index.js" } }',
      'node_modules/fake-jsx/index.js': 'export const jsx = (type) => type',
      'x.test-stories.tsx': `${IMPORT}import { id } from '@/id'\nexport const g = ${group('id + <b />')}`,
    })
    expect(check(root).ids).toEqual(['aliasb.a'])
  })

  it('変換した結果をディスクに残さず、書き換えた内容をすぐに反映する', () => {
    const story = (id: string) => ({
      'x.test-stories.ts': `${IMPORT}export const g = ${group(`'${id}'`)}`,
    })
    const root = project(story('before'))
    const tmp = mkdtempSync(path.join(tmpdir(), 'behoove-'))
    const env = { ...process.env, TMPDIR: tmp, TMP: tmp, TEMP: tmp }
    expect(check(root, env).ids).toEqual(['before.a'])
    write(root, story('after'))
    expect(check(root, env).ids).toEqual(['after.a'])
    expect(readdirSync(tmp).filter((f) => f.startsWith('jiti'))).toEqual([])
    expect(readdirSync(path.join(root, 'node_modules'))).toEqual(['behoove'])
  }, 20_000)
})
