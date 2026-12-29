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
      // 英語がルート（/behoove/）、日本語は /behoove/ja/。原本は docs/ と docs/ja/
      locales: {
        root: { label: 'English', lang: 'en' },
        ja: { label: '日本語', lang: 'ja' },
      },
      social: [{ icon: 'github', label: 'GitHub', href: repo }],
      sidebar: [
        {
          label: 'Getting started',
          translations: { ja: 'はじめに' },
          slug: 'getting-started',
        },
        { label: 'Guide', translations: { ja: '使い方' }, slug: 'guide' },
        {
          label: 'Reference',
          translations: { ja: 'リファレンス' },
          slug: 'reference',
        },
        { label: 'CI', translations: { ja: 'CI で使う' }, slug: 'ci' },
      ],
      customCss: ['./src/styles/docs.css'],
      // LP の <Code> は、ドキュメントと別の Shiki テーマを使う。未使用扱いでバンドルから削らせない
      expressiveCode: { removeUnusedThemes: false },
    }),
  ],
})
