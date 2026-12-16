import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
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
