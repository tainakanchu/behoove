import starlight from '@astrojs/starlight'
import { defineConfig } from 'astro/config'

const repo = 'https://github.com/tainakanchu/behoove'

export default defineConfig({
  site: 'https://tainakanchu.github.io',
  base: '/behoove',
  integrations: [
    starlight({
      title: 'behoove',
      defaultLocale: 'root',
      locales: { root: { label: '日本語', lang: 'ja' } },
      social: [{ icon: 'github', label: 'GitHub', href: repo }],
      sidebar: [
        { label: 'はじめに', slug: 'getting-started' },
        { label: '使い方', slug: 'guide' },
        { label: 'リファレンス', slug: 'reference' },
        { label: 'CI で使う', slug: 'ci' },
      ],
      customCss: ['./src/styles/docs.css'],
      // LP の <Code> は、ドキュメントと別の Shiki テーマを使う。未使用扱いでバンドルから削らせない
      expressiveCode: { removeUnusedThemes: false },
      // 本文は ../docs から読むので、見出しリンクなどの変換をそこにも掛ける
      markdown: { processedDirs: ['../docs'] },
    }),
  ],
})
