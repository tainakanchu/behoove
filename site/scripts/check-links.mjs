// ビルド後の HTML にあるリンクとアンカーが実在することを確かめる。
// サイト内のリンクは dist/ を、このリポジトリを指す GitHub のリンクは作業ツリーを見る。
// ほかの外部リンクは確かめない（ネットワークに依存させない）。
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import config from '../astro.config.mjs'

const siteDir = fileURLToPath(new URL('..', import.meta.url))
const repoDir = resolve(siteDir, '..')
const distDir = join(siteDir, 'dist')
const base = config.base.replace(/\/$/, '')
const repoLink =
  /^https:\/\/github\.com\/tainakanchu\/behoove\/(?:blob|tree|edit)\/main\/([^?#]+)/

if (!existsSync(distDir)) {
  console.error('dist/ がない。先にビルドする')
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
    // 404.html の canonical は /404/ を指すが、そのページは作られない
    if (file.endsWith(`${sep}404.html`) && tag.includes('rel="canonical"')) {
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

// docs の Markdown は、すべてページになっていなければならない
for (const doc of readdirSync(join(repoDir, 'docs'))) {
  if (!doc.endsWith('.md')) continue
  const page = join(distDir, doc.slice(0, -3), 'index.html')
  if (!pages.has(page)) errors.push(`docs/${doc} のページがない`)
}

if (errors.length) {
  console.error([...new Set(errors)].join('\n'))
  process.exit(1)
}
console.log(`links OK: ${pages.size} ページ、${count} 件`)
