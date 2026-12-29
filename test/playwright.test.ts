import { spawnSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { claims } from '../specs/landing.test-stories.ts'
import { covers } from '../src/index.ts'
import { repo, runCli } from './helpers.ts'

// 実際に Playwright を動かして、その JSON 結果と照合できることを確かめる（ブラウザは使わない）
const fixture = path.join(repo, 'test/fixtures/playwright')
const playwrightCli = createRequire(import.meta.url).resolve(
  '@playwright/test/cli',
)

it('実際の Playwright の結果と照合できる', { timeout: 120_000 }, () => {
  covers(claims.stories.oneList)
  const results = path.join(
    mkdtempSync(path.join(tmpdir(), 'behoove-')),
    'results.json',
  )
  spawnSync(process.execPath, [playwrightCli, 'test'], {
    cwd: fixture,
    env: { ...process.env, PLAYWRIGHT_JSON_OUTPUT_NAME: results },
    encoding: 'utf8',
  })
  const r = runCli('check', '--root', fixture, '--results', results, '--json')
  const report = JSON.parse(r.stdout)
  const stories = Object.fromEntries(
    report.stories.map(
      (s: { id: string; status: string; links: { matched: number }[] }) => [
        s.id,
        [s.status, s.links.map((l) => l.matched)],
      ],
    ),
  )
  expect(stories).toEqual({
    'pw.nested': ['passed', [1]],
    'pw.step': ['passed', [1]],
    'pw.failing': ['failed', [1]],
    'pw.skipped': ['skipped', [1]],
    'pw.dev': ['deviation', [1, 1]],
    'pw.rows': ['passed', [2]],
  })
  expect(report.problems).toEqual([])
  expect(report.run.sources[0].runner).toBe('playwright')
})
