// サイトのトップページに載せる主張。ページは、この照合結果（.behoove/report.json）から作る
import { defineStories } from '../src/index.ts'

export const claims = defineStories({
  id: 'claims',
  title: 'トップページの主張',
  stories: {
    staysUncovered: {
      title: 'テストのない約束は、消えずに uncovered で残る',
    },
    lostTestIsNotSuccess: {
      title: '見失ったテストを、成功に数えない',
    },
    oneList: {
      title: 'Vitest も Playwright も Rust も、同じ一覧で数える',
    },
    removalStops: {
      title: '約束を消した PR も、悪くした PR も止まる',
    },
    fewerBugs: {
      title: '導入すると、バグが減る',
    },
    worthIt: {
      title: '入れてよかったと思える',
      verifiedBy: 'あなた',
    },
  },
})

export const wordmark = defineStories({
  id: 'wordmark',
  title: 'トップページのワードマーク',
  stories: {
    firstO: {
      title: '1 つ目の o は丸い',
    },
    secondO: {
      title: '2 つ目の o は丸い',
      deviation: {
        current: '四角いブロックが刺さっている',
      },
    },
  },
})
