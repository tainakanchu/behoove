// トップページの 3D のロゴから、README のバナーと OGP 画像を描き出す。
// 使い方: pnpm --filter @behoove/site dev を動かしておき、別の端末で
//   pnpm --filter @behoove/site render:images [http://localhost:4321/behoove/]
import path from 'node:path'
import { chromium } from '@playwright/test'

const url = process.argv[2] ?? 'http://localhost:4321/behoove/'
const root = path.resolve(import.meta.dirname, '../..')

// 画像に要らないものを消し、続きの内容を画面の外へ送る
const COMMON = `
  astro-dev-toolbar, .hud, .top, .rule, .what, .report dl { display: none !important }
  .claim-1 { margin-top: 1200px }
`

const IMAGES = [
  {
    file: '.github/banner.png',
    page: '',
    size: { width: 1280, height: 380 },
    scale: 2,
    css: `
      .hero { padding-top: 66px !important }
      .lead { visibility: hidden }
      .report { padding-top: 600px !important }
    `,
  },
  ...[
    ['site/public/og.png', ''],
    ['site/public/og-ja.png', 'ja/'],
  ].map(([file, page]) => ({
    file,
    page,
    size: { width: 1200, height: 630 },
    scale: 1,
    css: `
      .hero { padding-top: 70px !important; grid-template-columns: 1fr auto !important }
      .lead { padding-top: 62px !important }
      .catch { font-size: 66px !important }
      .report { padding-top: 40px !important }
    `,
  })),
]

const browser = await chromium.launch({
  // Playwright が入れたものとは別のブラウザを使うとき
  executablePath: process.env.CHROMIUM_PATH,
  // GPU のない環境でも WebGL を動かす
  args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
})
await Promise.all(
  IMAGES.map(async ({ file, page, size, scale, css }) => {
    const tab = await browser.newPage({
      viewport: size,
      deviceScaleFactor: scale,
      // 視点の動きを待たずに、止まった状態を撮る
      reducedMotion: 'reduce',
    })
    await tab.goto(new URL(page, url).href)
    await tab.waitForSelector('html.is-solid')
    await tab.addStyleTag({ content: COMMON + css })
    await tab.evaluate(() => document.fonts.ready)
    await tab.waitForTimeout(1500)
    await tab.screenshot({ path: path.join(root, file) })
    console.log(file)
  }),
)
await browser.close()
