import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { claims } from '../specs/landing.test-stories.ts'
import { covers } from '../src/index.ts'
import {
  diffFails,
  diffReports,
  formatDiffMarkdown,
  formatDiffText,
  type ReportStory,
} from '../src/diff.ts'
import { runCli, tempFiles } from './helpers.ts'

const story = (
  id: string,
  status: string,
  extra: Partial<ReportStory> = {},
) => ({
  id,
  title: id,
  group: 'g',
  status,
  ...extra,
})

const base = {
  stories: [
    story('a', 'passed'),
    story('b', 'passed'),
    story('c', 'uncovered'),
    story('d', 'deviation', { deviation: { current: 'old' } }),
    story('gone', 'passed'),
  ],
}
const head = {
  stories: [
    story('a', 'passed'),
    story('b', 'external', { verifiedBy: 'manual-qa' }),
    story('c', 'passed'),
    story('d', 'deviation', { title: 'd2', deviation: { current: 'new' } }),
    story('new', 'uncovered'),
  ],
}

it('追加・削除・悪化・改善・仕様の書き換えを分ける', () => {
  const d = diffReports(base, head)
  expect(d.added.map((s) => s.id)).toEqual(['new'])
  expect(d.removed.map((s) => s.id)).toEqual(['gone'])
  // passed から external への変更は、テストを外して通したように見えるので悪化に数える
  expect(d.worse.map((c) => [c.story.id, c.from, c.to])).toEqual([
    ['b', 'passed', 'external'],
  ])
  expect(d.better.map((c) => c.story.id)).toEqual(['c'])
  expect(d.specChanged.map((c) => [c.story.id, c.fields])).toEqual([
    ['b', ['verifiedBy']],
    ['d', ['title', 'deviation']],
  ])
})

it('削除と悪化はゲートで止め、削除は --allow-removed で通せる', () => {
  covers(claims.stories.removalStops)
  const removedOnly = diffReports(base, {
    stories: base.stories.filter((s) => s.id !== 'gone'),
  })
  expect(diffFails(removedOnly, false)).toBe(true)
  expect(diffFails(removedOnly, true)).toBe(false)
  expect(diffFails(diffReports(base, base), false)).toBe(false)
})

it('テキストと Markdown で同じ件数を出す', () => {
  const d = diffReports(base, head)
  expect(formatDiffText(d)).toContain('spec changed (2)')
  expect(formatDiffMarkdown(d)).toContain('**Spec changed** (2)')
  expect(formatDiffText(diffReports(base, base))).toBe('no changes')
})

it('2 つ目のレポートを省くと、--root の下の report.json と比べる', () => {
  const root = tempFiles({
    'base.json': JSON.stringify(base),
    '.behoove/report.json': JSON.stringify(head),
  })
  const r = runCli(
    'diff',
    path.join(root, 'base.json'),
    '--root',
    root,
    '--format',
    'json',
  )
  expect(JSON.parse(r.stdout).worse).toHaveLength(1)
})

it('CLI は悪化があると終了コード 1 を返す', () => {
  covers(claims.stories.removalStops)
  const dir = mkdtempSync(path.join(tmpdir(), 'behoove-'))
  const write = (name: string, json: unknown) => {
    const f = path.join(dir, name)
    writeFileSync(f, JSON.stringify(json))
    return f
  }
  const r = runCli(
    'diff',
    write('base.json', base),
    write('head.json', head),
    '--format',
    'json',
  )
  expect(r.status).toBe(1)
  expect(JSON.parse(r.stdout).worse).toHaveLength(1)
})
