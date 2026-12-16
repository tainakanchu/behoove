import { defineStories } from '../../../src/index.ts'

export const fx = defineStories({
  id: 'fx',
  title: 'fixture',
  stories: {
    plainOnly: {
      title: 'deviation checked only by a plain spec test',
      deviation: { current: 'current' },
    },
    pinOnly: {
      title: 'deviation checked only by a pinsCurrent test',
      deviation: { current: 'current' },
    },
  },
})
