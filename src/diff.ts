// 2 つのレポート（ベースと今回）を比べる。
// ストーリーの削除や状態の悪化を見える形にし、見かけ上の改善を防ぐ。

export type ReportStory = {
  id: string
  title: string
  group: string
  status: string
  verifiedBy?: string
  deviation?: { current: string; issue?: string }
}

export type ReportLike = { stories: ReportStory[] }

// 左ほど良い。deviation-resolved は対応が要るので悪い側に置く
const ORDER = [
  'passed',
  'deviation',
  'external',
  'skipped',
  'not-run',
  'uncovered',
  'deviation-resolved',
  'unknown',
  'failed',
]
const rank = (status: string) => {
  const i = ORDER.indexOf(status)
  return i === -1 ? ORDER.length : i
}

export type StatusChange = {
  story: ReportStory
  from: string
  to: string
}

export type SpecChange = {
  story: ReportStory
  fields: ('title' | 'deviation' | 'verifiedBy')[]
  before: ReportStory
}

export type Diff = {
  added: ReportStory[]
  removed: ReportStory[]
  worse: StatusChange[]
  better: StatusChange[]
  /** 仕様の書き換え。テストより先にレビューしたい変更 */
  specChanged: SpecChange[]
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

export const diffReports = (base: ReportLike, head: ReportLike): Diff => {
  const before = new Map(base.stories.map((s) => [s.id, s]))
  const after = new Map(head.stories.map((s) => [s.id, s]))
  const d: Diff = {
    added: [],
    removed: [],
    worse: [],
    better: [],
    specChanged: [],
  }
  for (const s of head.stories) {
    const b = before.get(s.id)
    if (!b) {
      d.added.push(s)
      continue
    }
    if (rank(s.status) > rank(b.status))
      d.worse.push({ story: s, from: b.status, to: s.status })
    else if (rank(s.status) < rank(b.status))
      d.better.push({ story: s, from: b.status, to: s.status })
    const fields: SpecChange['fields'] = []
    if (s.title !== b.title) fields.push('title')
    if (!same(s.deviation, b.deviation)) fields.push('deviation')
    if ((s.verifiedBy ?? 'vitest') !== (b.verifiedBy ?? 'vitest'))
      fields.push('verifiedBy')
    if (fields.length) d.specChanged.push({ story: s, fields, before: b })
  }
  for (const s of base.stories) if (!after.has(s.id)) d.removed.push(s)
  return d
}

/** 削除と悪化はゲートで止める。削除が意図どおりなら allowRemoved で通す */
export const diffFails = (d: Diff, allowRemoved: boolean) =>
  d.worse.length > 0 || (!allowRemoved && d.removed.length > 0)

const deviationText = (s: ReportStory) =>
  s.deviation ? `deviation: ${s.deviation.current}` : 'no deviation'

const specChangeLines = (c: SpecChange) =>
  c.fields.map((f) =>
    f === 'title'
      ? `title: ${c.before.title} -> ${c.story.title}`
      : f === 'deviation'
        ? `${deviationText(c.before)} -> ${deviationText(c.story)}`
        : `verifiedBy: ${c.before.verifiedBy ?? 'vitest'} -> ${c.story.verifiedBy ?? 'vitest'}`,
  )

export const formatDiffText = (d: Diff) => {
  const out: string[] = []
  const section = (title: string, count: number, lines: string[]) => {
    if (!count) return
    out.push(`${title} (${count})`)
    for (const l of lines) out.push(`  ${l}`)
  }
  const change = (c: StatusChange) =>
    `${c.story.id}  ${c.from} -> ${c.to}  ${c.story.title}`
  section(
    'removed',
    d.removed.length,
    d.removed.map((s) => `${s.id}  ${s.title}`),
  )
  section('worse', d.worse.length, d.worse.map(change))
  section(
    'spec changed',
    d.specChanged.length,
    d.specChanged.flatMap((c) => [
      c.story.id,
      ...specChangeLines(c).map((l) => `  ${l}`),
    ]),
  )
  section(
    'added',
    d.added.length,
    d.added.map((s) => `${s.id}  ${s.status}  ${s.title}`),
  )
  section('better', d.better.length, d.better.map(change))
  if (!out.length) out.push('no changes')
  return out.join('\n')
}

const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\n/g, ' ')

export const formatDiffMarkdown = (d: Diff) => {
  const out: string[] = ['### behoove: spec changes', '']
  const table = (title: string, head: string[], rows: string[][]) => {
    if (!rows.length) return
    out.push(`**${title}** (${rows.length})`, '')
    out.push(
      `| ${head.join(' | ')} |`,
      `| ${head.map(() => '---').join(' | ')} |`,
    )
    for (const r of rows) out.push(`| ${r.map(cell).join(' | ')} |`)
    out.push('')
  }
  table(
    'Removed',
    ['story', 'title'],
    d.removed.map((s) => [`\`${s.id}\``, s.title]),
  )
  table(
    'Worse',
    ['story', 'status', 'title'],
    d.worse.map((c) => [
      `\`${c.story.id}\``,
      `${c.from} → ${c.to}`,
      c.story.title,
    ]),
  )
  table(
    'Spec changed',
    ['story', 'change'],
    d.specChanged.map((c) => [
      `\`${c.story.id}\``,
      specChangeLines(c).join('<br>'),
    ]),
  )
  table(
    'Added',
    ['story', 'status', 'title'],
    d.added.map((s) => [`\`${s.id}\``, s.status, s.title]),
  )
  table(
    'Better',
    ['story', 'status', 'title'],
    d.better.map((c) => [
      `\`${c.story.id}\``,
      `${c.from} → ${c.to}`,
      c.story.title,
    ]),
  )
  if (out.length === 2) out.push('No changes.')
  return out.join('\n').trimEnd() + '\n'
}
