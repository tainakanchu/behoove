import { existsSync, realpathSync } from 'node:fs'
import path from 'node:path'

/** シンボリックリンクを解決した絶対パス。ファイルがなければ、絶対パスにするだけ */
export const realPath = (p: string) => {
  const abs = path.resolve(p)
  return existsSync(abs) ? realpathSync(abs) : abs
}
