import { defineStories } from '../../../src/index.ts'

export const pw = defineStories({
  id: 'pw',
  title: 'playwright',
  stories: {
    nested: { title: 'nested test.describe' },
    step: { title: 'covers inside test.step' },
    failing: { title: 'a failing test' },
    skipped: { title: 'a skipped test' },
    dev: {
      title: 'spec the code does not meet yet',
      deviation: { current: 'returns 1' },
    },
    rows: { title: 'generated tests' },
  },
})
