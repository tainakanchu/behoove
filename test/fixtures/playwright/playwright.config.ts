import { tmpdir } from 'node:os'
import path from 'node:path'
import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: '.',
  // 失敗したテストの成果物をリポジトリに残さない
  outputDir: path.join(tmpdir(), 'behoove-playwright-results'),
  reporter: [['json']],
})
