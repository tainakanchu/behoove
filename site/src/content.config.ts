import { i18nLoader } from '@astrojs/starlight/loaders'
import { docsSchema, i18nSchema } from '@astrojs/starlight/schema'
import { defineCollection } from 'astro:content'
import { repoDocsLoader } from './loaders/repo-docs.ts'

export const collections = {
  docs: defineCollection({ loader: repoDocsLoader(), schema: docsSchema() }),
  // Starlight の日本語訳にない、検索画面の文言
  i18n: defineCollection({ loader: i18nLoader(), schema: i18nSchema() }),
}
