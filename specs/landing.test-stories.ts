// サイトのトップページに載せる主張。ページは、この照合結果（.behoove/report.json）から作る。
// 日本語の文面は site/src/landing/copy.ts にある
import { defineStories } from '../src/index.ts'

export const claims = defineStories({
  id: 'claims',
  title: 'Landing page claims',
  stories: {
    staysUncovered: {
      title: 'A behavior without a test stays listed as uncovered',
    },
    lostTestIsNotSuccess: {
      title: 'A test that went missing never counts as passed',
    },
    oneList: {
      title: 'Vitest, Playwright and Rust tests count toward one list',
    },
    removalStops: {
      title: 'A PR that removes a story or makes one worse fails',
    },
    fewerBugs: {
      title: 'You will ship fewer bugs',
    },
    worthIt: {
      title: 'You will be glad you added it',
      verifiedBy: 'you',
    },
  },
})

export const wordmark = defineStories({
  id: 'wordmark',
  title: 'Landing page wordmark',
  stories: {
    firstO: {
      title: 'The first o is round',
    },
    secondO: {
      title: 'The second o is round',
      deviation: {
        current: 'A square block is stuck in it',
      },
    },
  },
})
