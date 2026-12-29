import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: [
      'examples/**/*.test.ts',
      'test/**/*.test.ts',
      'site/test/**/*.test.ts',
    ],
    exclude: ['test/fixtures/**', 'node_modules/**'],
    globals: true,
  },
})
