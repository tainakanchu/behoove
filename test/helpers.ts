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
