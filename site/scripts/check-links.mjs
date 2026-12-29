// ビルド後の HTML にあるリンクとアンカーが実在することを確かめる。
// サイト内のリンクは dist/ を、このリポジトリを指す GitHub のリンクは作業ツリーを見る。
// ほかの外部リンクは確かめない（ネットワークに依存させない）。
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, posix, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import config from '../astro.config.mjs'

const siteDir = fileURLToPath(new URL('..', import.meta.url))
const repoDir = resolve(siteDir, '..')
// 別の出力先（astro build --outDir）を確かめるときは、引数で渡す
const distDir = resolve(siteDir, process.argv[2] ?? 'dist')
const base = config.base.replace(/\/$/, '')
const repoLink =
  /^https:\/\/github\.com\/tainakanchu\/behoove\/(?:blob|tree|edit)\/main\/([^?#]+)/

if (!existsSync(distDir)) {
  console.error(`${distDir} がない。先にビルドする`)
  process.exit(1)
}

const pages = new Map(
  readdirSync(distDir, { recursive: true })
    .filter((file) => file.endsWith('.html'))
    .map((file) => [join(distDir, file), read(join(distDir, file))]),
)

/** HTML から id と参照先を集める。script / style の中身は見ない */
function read(file) {
  const html = readFileSync(file, 'utf8').replace(
    /(<(script|style)\b[^>]*>)[\s\S]*?(<\/\2>)/gi,
    '$1$3',
  )
  const ids = new Set()
  const links = []
  for (const [tag] of html.matchAll(/<[a-z][^<>]*(?:"[^"]*"[^<>]*)*>/gi)) {
    // 404.html の canonical と alternate は /404/ を指すが、そのページは作られない
    if (
      file.endsWith(`${sep}404.html`) &&
      /rel="(canonical|alternate)"/.test(tag)
    ) {
      continue
    }
    for (const [, name, value] of tag.matchAll(/\s(id|href|src)="([^"]*)"/g)) {
      const decoded = value.replaceAll('&#x26;', '&').replaceAll('&amp;', '&')
      if (name === 'id') ids.add(decoded)
      else links.push(decoded)
    }
  }
  return { ids, links }
}

function pageUrl(file) {
  const path = relative(distDir, file).split(sep).join('/')
  return new URL(
    `${base}/${path.replace(/(^|\/)index\.html$/, '$1')}`,
    config.site,
  )
}

function check(link, from) {
  const repoPath = repoLink.exec(link)?.[1]
  if (repoPath) {
    return existsSync(join(repoDir, decodeURIComponent(repoPath)))
      ? null
      : 'リポジトリにないパス'
  }

  const url = new URL(link, pageUrl(from))
  if (url.origin !== new URL(config.site).origin) return null
  const pathname = decodeURIComponent(url.pathname)
  if (pathname !== base && !pathname.startsWith(`${base}/`)) {
    return `base (${base}) の外を指している`
  }

  let target = join(distDir, pathname.slice(base.length))
  if (existsSync(target) && statSync(target).isDirectory()) {
    target = join(target, 'index.html')
  }
  if (!existsSync(target)) return 'ファイルがない'

  const anchor = decodeURIComponent(url.hash.slice(1))
  if (anchor && pages.has(target) && !pages.get(target).ids.has(anchor)) {
    return 'アンカーがない'
  }
  return null
}

let count = 0
const errors = []
for (const [file, { links }] of pages) {
  for (const link of links) {
    count++
    const reason = check(link, file)
    if (reason) errors.push(`${relative(distDir, file)}: ${link} — ${reason}`)
  }
}

// docs/*.md と docs/ja/*.md は同じ顔ぶれで、すべてページになっていなければならない
const docNames = (locale) =>
  readdirSync(join(repoDir, 'docs', locale)).filter((f) => f.endsWith('.md'))
const names = new Set([...docNames(''), ...docNames('ja')])
for (const locale of ['', 'ja']) {
  const docs = new Set(docNames(locale))
  for (const name of names) {
    const source = posix.join('docs', locale, name)
    const page = join(distDir, locale, name.slice(0, -3), 'index.html')
    if (!docs.has(name)) errors.push(`${source} がない`)
    else if (!pages.has(page)) errors.push(`${source} のページがない`)
  }
}

if (errors.length) {
  console.error([...new Set(errors)].join('\n'))
  process.exit(1)
}
console.log(`links OK: ${pages.size} ページ、${count} 件`)
