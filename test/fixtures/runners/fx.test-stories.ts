import { defineStories } from '../../../src/index.ts'

export const fx = defineStories({
  id: 'fx',
  title: 'fixture',
  stories: {
    pwNested: { title: 'Playwright: nested test.describe' },
    pwStep: { title: 'Playwright: covers inside test.step' },
    pwFail: {
      title: 'Playwright: spec the code does not meet yet',
      deviation: { current: 'current behavior' },
    },
    pwProjects: { title: 'Playwright: one project fails' },
    e2eNested: { title: 'e2e: nested describe' },
    e2eEach: { title: 'e2e: test.each rows' },
    e2eTimedOut: { title: 'e2e: timed out' },
  },
})
