import { defineStories } from '../../../src/index.ts'

export const fx = defineStories({
  id: 'fx',
  title: 'fixture',
  stories: {
    collide: { title: 'two tests whose names collide when joined with spaces' },
  },
})
