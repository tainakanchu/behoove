import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['examples/**/*.test.ts', 'test/**/*.test.ts'],
    exclude: ['test/fixtures/**', 'node_modules/**'],
    globals: true,
    // CLI を何度も起動するテストは、CI が混むと既定の 5 秒を超えることがある
    testTimeout: 30_000,
  },
})
