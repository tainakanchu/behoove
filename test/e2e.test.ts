import path from 'node:path'
import { claims } from '../specs/landing.test-stories.ts'
import { covers } from '../src/index.ts'
import { repo, runCli } from './helpers.ts'

// 実際に Vitest を動かして、静的に組み立てたタイトルと Vitest の結果が合うことを確かめる
const fixture = path.join(repo, 'test/fixtures/e2e')

it('実際の Vitest の結果と照合できる', { timeout: 60_000 }, () => {
  covers(claims.stories.oneList)
  const r = runCli('run', '--root', fixture, '--json')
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
    'e2e.nested': ['passed', [1]],
    'e2e.eachArray': ['passed', [2]],
    'e2e.eachObject': ['passed', [2]],
    'e2e.eachTagged': ['passed', [1]],
    'e2e.eachFailing': ['failed', [3]],
    'e2e.forRows': ['passed', [2]],
    'e2e.describeEach': ['passed', [2]],
    'e2e.template': ['passed', [1]],
    'e2e.failing': ['failed', [1]],
    'e2e.skipped': ['skipped', [1]],
    'e2e.alias': ['passed', [1]],
    'e2e.viaNamespace': ['passed', [1]],
    'e2e.viaDefault': ['passed', [1]],
    'e2e.dev': ['deviation', [1, 1]],
  })
  expect(report.problems).toEqual([])
  expect(report.summary.unlinkedTestsInRun).toBe(0)
  // failing のテストがあるので、Vitest もゲートも失敗する
  expect(r.status).toBe(1)
})
