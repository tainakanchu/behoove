import { defineStories } from '../../../src/index.ts'

export const fx = defineStories({
  id: 'fx',
  title: 'fixture',
  stories: {
    ok: { title: 'passes' },
    broken: { title: 'fails' },
    skippedOne: { title: 'is skipped' },
    notRun: { title: 'lives in a file that did not run' },
    missing: { title: 'has no test' },
    manual: { title: 'is checked by hand', verifiedBy: 'manual-qa' },
    dev: {
      title: 'spec that the code does not meet yet',
      deviation: { current: 'current behavior' },
    },
    devFixed: {
      title: 'spec that the code now meets',
      deviation: { current: 'old behavior' },
    },
  },
})
