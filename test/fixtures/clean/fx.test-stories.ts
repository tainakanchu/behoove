import { defineStories } from '../../../src/index.ts'

export const fx = defineStories({
  id: 'fx',
  title: 'fixture',
  stories: {
    ok: { title: 'passes' },
    missing: { title: 'has no test' },
  },
})
