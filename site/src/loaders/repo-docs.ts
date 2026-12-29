import { existsSync, statSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { basename, dirname, relative, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import type { Loader, LoaderContext } from 'astro/loaders'

const repoUrl = 'https://github.com/tainakanchu/behoove'

/**
 * リポジトリ直下の `docs/*.md` を、そのまま Starlight のページにする。
 * 正本は GitHub でも読めるように frontmatter を持たないので、H1 をタイトルにして本文から外し、
 * 相対リンクをサイトの URL（docs の外は GitHub の URL）に書き換える。
 */
export function repoDocsLoader(): Loader {
  return {
    name: 'behoove-repo-docs',
    async load(context) {
      const root = fileURLToPath(context.config.root)
      const repoDir = resolve(root, '..')
      const docsDir = resolve(repoDir, 'docs')

      const loadAll = async () => {
        const files = (await readdir(docsDir)).filter((f) => f.endsWith('.md'))
        context.store.clear()
        for (const file of files) {
          await loadFile(context, repoDir, resolve(docsDir, file))
        }
      }

      await loadAll()

      const { watcher } = context
      if (!watcher) return
      watcher.add(docsDir)
      const reload = (path: string) => {
        if (dirname(path) !== docsDir || !path.endsWith('.md')) return
        loadAll().catch((error) => context.logger.error(String(error)))
      }
      watcher.on('add', reload)
      watcher.on('change', reload)
      watcher.on('unlink', reload)
    },
  }
}

async function loadFile(context: LoaderContext, repoDir: string, path: string) {
  const id = basename(path, '.md')
  const source = await readFile(path, 'utf8')
  const heading = /^# +(.+?)\s*$/m.exec(source)
  if (!heading || source.slice(0, heading.index).trim() !== '') {
    throw new Error(`${path}: 1 行目に H1 の見出しが必要`)
  }
  const body = source.slice(heading.index + heading[0].length)
  const rendered = await context.renderMarkdown(body, {
    fileURL: pathToFileURL(path),
  })
  rendered.html = rendered.html.replace(
    /(<a\s[^>]*?href=")([^"]*)(")/g,
    (_, open, href, close) =>
      open + rewriteHref(context, repoDir, path, href) + close,
  )

  const filePath = posix(relative(fileURLToPath(context.config.root), path))
  const data = await context.parseData({
    id,
    data: {
      title: heading[1]!.replaceAll('`', ''),
      editUrl: `${repoUrl}/edit/main/${posix(relative(repoDir, path))}`,
    },
    filePath,
  })
  context.store.set({
    id,
    data,
    body,
    filePath,
    digest: context.generateDigest(source),
    rendered,
  })
}

/** `from` の Markdown に書かれた相対リンクを、公開先の URL にする */
function rewriteHref(
  context: LoaderContext,
  repoDir: string,
  from: string,
  href: string,
): string {
  // ページ内のアンカー、スキームつき、ルートからのパスは、そのまま
  if (/^(#|\/|[a-z][a-z0-9+.-]*:)/i.test(href)) return href

  const [path = '', ...rest] = href.split('#')
  const hash = rest.length ? `#${rest.join('#')}` : ''
  const target = resolve(dirname(from), decodeURIComponent(path))
  if (!existsSync(target)) {
    throw new Error(`${from}: リンク先がない: ${href}`)
  }

  if (dirname(target) === dirname(from) && target.endsWith('.md')) {
    const base = context.config.base.replace(/\/$/, '')
    return `${base}/${basename(target, '.md')}/${hash}`
  }
  const kind = statSync(target).isDirectory() ? 'tree' : 'blob'
  return `${repoUrl}/${kind}/main/${posix(relative(repoDir, target))}${hash}`
}

function posix(path: string): string {
  return path.split(sep).join('/')
}
