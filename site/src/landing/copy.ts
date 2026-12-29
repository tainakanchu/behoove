// トップページの文言。主張の英語のタイトルは specs/landing.test-stories.ts が正本で、ここには訳だけを置く

export type Lang = 'en' | 'ja'

type Claim =
  'staysUncovered' | 'lostTestIsNotSuccess' | 'oneList' | 'removalStops'

/** main.ts が画面下の案内などに使う文言 */
export type Ui = {
  allFitted: string
  resolved: string
  settled: string
  locked: string
  noBlock: string
  wrongHole: string
  stuck: string
  loose: string
  oneMissing: string
  oneLeft: string
  strictOn: string
  strictOff: string
  copy: string
  copied: string
  copyFailed: string
  /** {title} に主張のタイトルが入る */
  fitLabel: string
  pullLabel: string
  squareLabel: string
}

export type Copy = {
  title: string
  description: string
  tagline: string
  docs: string
  mainNav: string
  catch: [string, string]
  what: string
  now: string
  resolved: { title: string; body: string; remove: string }
  rule: string
  claims: Record<Claim, string>
  evidence: string
  missing: string
  noTest: string
  start: {
    title: string
    /** HTML */
    steps: { title: string; body: string }[]
    code: { remote: string; empty: string; test: string; rest: string }
  }
  external: string
  docsNav: string
  pages: [slug: string, title: string, body: string][]
  /** {n} に件数が入る */
  remaining: string
  experimental: string
  hud: string
  fitAll: string
  other: { label: string; lang: Lang }
  /** 主張の訳。英語は specs のタイトルを使う */
  stories: Record<string, string>
  current?: string
  ui: Ui
}

export const COPY: Record<Lang, Copy> = {
  en: {
    title: 'behoove: specification coverage for Vitest',
    description:
      'List the behaviors your code ought to have, link your tests to them, and see which ones are still unverified.',
    tagline: 'Specification coverage for Vitest',
    docs: 'Docs',
    mainNav: 'Main',
    catch: ['See the holes', 'where tests are missing.'],
    what: 'List the behaviors your code ought to have, link your tests to them, and see which ones are still unverified.',
    now: 'Currently: ',
    resolved: {
      title: 'Fixing it stopped the gate.',
      body: 'The o is round now, as the spec says, but the record still says it is square. behoove fails the run until you delete the outdated record.',
      remove: 'Delete this line',
    },
    rule: 'Every claim on this page has a hole. The only blocks that fit are tests that ran in this repository.',
    claims: {
      staysUncovered:
        'Code coverage counts the code your tests ran, so a behavior nobody tested never shows up in the numbers. behoove starts from the list of behaviors, which makes the gaps visible.',
      lostTestIsNotSuccess:
        'Rename a test and its story turns unknown. Leave it out of a run and the story is not-run. Neither counts as passed.',
      oneList:
        'Add one covers() call to a Vitest or Playwright test, or one comment to a Rust test. The test itself stays as it is.',
      removalStops:
        'behoove diff compares the PR with a report from the base branch. If someone quietly deletes a story, CI fails.',
    },
    evidence: 'Linked tests',
    missing: 'The block for this hole is stuck in the second o of the logo.',
    noTest:
      'There is no test for this claim, so nothing fits here and the hole stays open.',
    start: {
      title: 'Try it on your code',
      steps: [
        {
          title: 'Install',
          body: 'Works with Vitest 3, 4 and 5 on Node.js 20.16 or later, inside a git repository.',
        },
        {
          title: 'Write stories',
          body: 'Describe each behavior in one sentence in a <code>*.test-stories.ts</code> file. The test can come later.',
        },
        {
          title: 'Link tests',
          body: 'Add one <code>covers()</code> call to a test you already have.',
        },
        {
          title: 'Run',
          body: 'behoove runs Vitest and matches the results to your stories. It also writes <code>.behoove/report.html</code>.',
        },
      ],
      code: {
        remote: 'Shipping to remote islands costs 1,500',
        empty: 'An empty cart cannot proceed to checkout',
        test: 'remote islands cost 1,500',
        rest: 'the rest of the test stays the same',
      },
    },
    external:
      'Vitest cannot check this one, but you can. Stories like this are counted separately and left out of the percentages.',
    docsNav: 'Documentation',
    pages: [
      [
        'getting-started',
        'Getting started',
        'Install it and read your first result',
      ],
      ['guide', 'Guide', 'Write stories, link tests, record known deviations'],
      ['reference', 'Reference', 'Commands, statuses and gate conditions'],
      ['ci', 'CI', 'Compare with the base branch in GitHub Actions'],
    ],
    remaining: 'Uncovered on this page right now: {n}',
    experimental: 'Experimental',
    hud: 'Results for this page',
    fitAll: 'Fit all',
    other: { label: '日本語', lang: 'ja' },
    stories: {},
    ui: {
      allFitted:
        'Everything that can be filled is filled. The last hole has no test.',
      resolved: 'The o matches the spec now, so the gate stopped.',
      settled:
        'The gate is OK again. The square block is next to its own hole, further down.',
      locked: 'The gate has stopped. Delete the deviation line to continue.',
      noBlock: 'No block fits this hole, because there is no test for it.',
      wrongHole: 'It does not fit this hole.',
      stuck: 'It is stuck. Try pulling harder.',
      loose: 'You can pick this up. There is a hole with the same shape.',
      oneMissing: 'One is missing. The square block is stuck in another hole.',
      oneLeft: 'One left. The square block is stuck in the logo.',
      strictOn: 'With --strict, uncovered stories stop the gate too.',
      strictOff: 'Without --strict, uncovered stories are only counted.',
      copy: 'Copy',
      copied: 'Copied',
      copyFailed: 'Copy failed',
      fitLabel: 'Fit the test for “{title}”',
      pullLabel: 'Pull the square block out of the second o',
      squareLabel: 'Square block',
    },
  },
  ja: {
    title: 'behoove — テストのない仕様を穴のまま見せる',
    description:
      'Vitest 向けの仕様カバレッジツール。守るべき振る舞いを先に宣言し、テストを紐づけて未テストの項目を数える。',
    tagline: 'Specification coverage for Vitest',
    docs: 'ドキュメント',
    mainNav: 'メイン',
    catch: ['テストのない仕様を', '穴のまま見せる。'],
    what: 'Vitest 向けの仕様カバレッジツール。守るべき振る舞いを先に宣言し、テストを紐づけて未テストの項目を数える。',
    now: 'いまは、',
    resolved: {
      title: '直ったのにゲートが止まった',
      body: 'o が仕様どおり丸くなり、四角いと書かれた記録と食い違っている。behoove は修正を見落とさないようゲートを止める。この記録を消せば通る。',
      remove: 'この行を消す',
    },
    rule: 'このページの主張にはそれぞれ穴が開いていて、このリポジトリで実際に流したテストだけがはまる。',
    claims: {
      staysUncovered:
        'コードカバレッジは実行されたコードしか測れないため、書き忘れた振る舞いは数字に出ない。behoove は先にストーリーを書いておくので、テストのない項目が穴として残る。',
      lostTestIsNotSuccess:
        'テスト名が変わって紐づけが外れると unknown、今回の実行に含まれないものは not-run になる。どちらも成功には数えない。',
      oneList:
        'Vitest と Playwright のテストには covers() を 1 行、Rust のテストにはコメントを 1 行足す。テストの中身は変えない。',
      removalStops:
        'behoove diff でベースブランチのレポートと比べる。ストーリーを黙って消すと CI が止まる。',
    },
    evidence: 'はめたテスト',
    missing:
      'この穴に入るブロックはここになく、ロゴの 2 つ目の o に刺さっている。',
    noTest:
      'この主張にはテストがないため、はめるブロックを用意できていない。主張を省くこともできたが、穴のまま残してある。',
    start: {
      title: '自分のコードで試す',
      steps: [
        {
          title: '入れる',
          body: 'Vitest 3・4・5 と Node.js 20.16 以上、git のリポジトリで動く。',
        },
        {
          title: 'ストーリーを書く',
          body: '<code>*.test-stories.ts</code> に守るべき振る舞いを 1 文ずつ書く。テストがまだなくても先に書いておく。',
        },
        {
          title: 'テストを紐づける',
          body: 'すでにあるテストに <code>covers()</code> を 1 行足す。',
        },
        {
          title: '数える',
          body: 'テストを流して照合する。結果は <code>.behoove/report.html</code> にも残る。',
        },
      ],
      code: {
        remote: '離島への送料は 1,500 円',
        empty: '空のカートでは購入に進めない',
        test: '離島は 1,500 円',
        rest: 'ここから下は、いままでのテストのまま',
      },
    },
    external:
      '使う人が Vitest の外で確かめるものなので、分母には入れず別に数えている。',
    docsNav: 'ドキュメント',
    pages: [
      ['getting-started', 'はじめに', '入れて、最初の結果を読むまで'],
      ['guide', '使い方', 'ストーリーの書き方、紐づけ、既知の仕様相違'],
      ['reference', 'リファレンス', 'コマンド、状態、ゲートの条件'],
      ['ci', 'CI で使う', 'GitHub Actions でベースと比べる'],
    ],
    remaining: 'このページの uncovered は残り {n} 件。',
    experimental: '実験段階',
    hud: 'このページの照合結果',
    fitAll: 'まとめてはめる',
    other: { label: 'English', lang: 'en' },
    stories: {
      'claims.staysUncovered': 'テストのないストーリーは uncovered として残る',
      'claims.lostTestIsNotSuccess': '見つからないテストを成功に数えない',
      'claims.oneList': 'Vitest、Playwright、Rust を同じ一覧で数える',
      'claims.removalStops': 'ストーリーの削除や状態の悪化があれば PR が止まる',
      'claims.fewerBugs': '導入するとバグが減る',
      'claims.worthIt': '入れてよかったと思える',
      'wordmark.firstO': '1 つ目の o は丸い',
      'wordmark.secondO': '2 つ目の o は丸い',
    },
    current: '四角いブロックが刺さっている',
    ui: {
      allFitted: 'はめられる穴は全部埋まった。残りの穴にはテストがない。',
      resolved: '仕様どおりに直ったのでゲートが止まった。',
      settled: '通った。四角いブロックは合う穴のそばに置いてある。',
      locked: 'ゲートで止まっている。deviation の行を消すと解除される。',
      noBlock: 'テストがないため、この穴に合うブロックはない。',
      wrongHole: 'この穴には合わない。',
      stuck: '刺さっている。引っ張れば抜けそう。',
      loose: 'つかめる。同じ形の穴がある。',
      oneMissing: '1 つ足りない。四角いブロックが別の穴に刺さっている。',
      oneLeft: 'あと 1 つ。四角いブロックがロゴの o に刺さっている。',
      strictOn: '--strict では uncovered でも止まる。',
      strictOff: '--strict なしでは uncovered は数えるだけで止めない。',
      copy: 'コピー',
      copied: 'コピーした',
      copyFailed: 'コピーできなかった',
      fitLabel: '「{title}」のテストをはめる',
      pullLabel: '2 つ目の o に刺さった四角いブロックを抜く',
      squareLabel: '四角いブロック',
    },
  },
}
