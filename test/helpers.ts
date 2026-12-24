import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'

export const repo = path.resolve(import.meta.dirname, '..')

// .bin のシェルスクリプトは Windows で直接起動できないので、Node から tsx の CLI を呼ぶ
const tsxCli = createRequire(import.meta.url).resolve('tsx/cli')

export const runCli = (...args: string[]) =>
  spawnSync(
    process.execPath,
    [tsxCli, path.join(repo, 'src/cli.ts'), ...args],
    {
      encoding: 'utf8',
    },
  )

/** 一時ディレクトリにファイルを置いて、その実体のパスを返す */
export const tempFiles = (files: Record<string, string>) => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'behoove-')))
  for (const [name, text] of Object.entries(files)) {
    const file = path.join(root, name)
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, text)
  }
  return root
}

/** cargo test の、実行ファイル 1 つ分の出力を作る。results は `test ` の後ろの名前 -> 状態 */
export const cargoLog = (
  running: string,
  results: Record<string, string>,
  filtered = 0,
) => {
  const names = Object.keys(results)
  const count = (status: string) =>
    names.filter((n) => results[n].startsWith(status)).length
  const failed = names
    .filter((n) => results[n] === 'FAILED')
    .map((n) => `    ${n.replace(' - should panic', '')}`)
  return [
    `     Running ${running}`,
    '',
    `running ${names.length} ${names.length === 1 ? 'test' : 'tests'}`,
    ...names.map((n) => `test ${n} ... ${results[n]}`),
    '',
    ...(failed.length ? ['failures:', '', 'failures:', ...failed, ''] : []),
    `test result: ${failed.length ? 'FAILED' : 'ok'}. ${count('ok')} passed; ${failed.length} failed; ${count('ignored')} ignored; 0 measured; ${filtered} filtered out; finished in 0.00s`,
    '',
    '',
  ].join('\n')
}
