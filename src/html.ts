// レポート JSON から、CI の成果物として置ける静的 HTML を作る（スクリプトなし・外部読み込みなし）

type HtmlLink = {
  file: string
  line: number
  fullName: string
  kind: 'spec' | 'current'
  expectsFail: boolean
  status: string
  matched: number
}

type HtmlStory = {
  id: string
  title: string
  group: string
  refs: string[]
  verifiedBy: string
  status: string
  deviation?: { current: string; issue?: string }
  links: HtmlLink[]
}

export type HtmlReport = {
  generatedAt: string
  run: { testFiles: number; tests: number }
  summary: {
    stories: number
    byStatus: Record<string, number>
    linkRate: string
    passRate: string
    unlinkedTestsInRun: number
  }
  problems: { code: string; message: string; at?: string }[]
  warnings: string[]
  stories: HtmlStory[]
}

const esc = (s: string) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

const LABEL: Record<string, string> = {
  'deviation-resolved': 'resolved?',
}

const chip = (status: string) =>
  `<span class="st st-${esc(status)}">${esc(LABEL[status] ?? status)}</span>`

const linkRow = (l: HtmlLink) => {
  const role =
    l.kind === 'current'
      ? '<span class="role">current</span>'
      : l.expectsFail
        ? '<span class="role">spec, unmet</span>'
        : ''
  const rows =
    l.matched > 1 ? ` <span class="muted">(${l.matched} rows)</span>` : ''
  return `<li>${chip(l.status)} ${role}<code>${esc(l.file)}:${l.line}</code> ${esc(l.fullName)}${rows}</li>`
}

const storyRow = (s: HtmlStory) => {
  const note =
    s.status === 'external'
      ? `<div class="muted">verified by ${esc(s.verifiedBy)}</div>`
      : ''
  const dev = s.deviation
    ? `<div class="dev">current: ${esc(s.deviation.current)}${s.deviation.issue ? ` (${esc(s.deviation.issue)})` : ''}</div>`
    : ''
  const links = s.links.length
    ? `<details><summary>${s.links.length} linked test${s.links.length > 1 ? 's' : ''}</summary><ul>${s.links.map(linkRow).join('')}</ul></details>`
    : ''
  return `<tr id="${esc(s.id)}"><td>${chip(s.status)}</td><td><div>${esc(s.title)}</div>${note}${dev}${links}</td><td><code>${esc(s.id)}</code></td></tr>`
}

export const renderHtml = (report: HtmlReport, gateFailed: boolean) => {
  const groups = new Map<string, HtmlStory[]>()
  for (const s of report.stories) {
    const list = groups.get(s.group) ?? []
    list.push(s)
    groups.set(s.group, list)
  }
  const counts = Object.entries(report.summary.byStatus)
    .filter(([, n]) => n)
    .map(([k, n]) => `${chip(k)} ${n}`)
    .join(' ')
  const sections = [...groups]
    .map(([group, stories]) => {
      const refs = stories[0].refs.length
        ? ` <span class="muted">${esc(stories[0].refs.join(', '))}</span>`
        : ''
      return `<section><h2>${esc(group)}${refs}</h2><table><thead><tr><th>status</th><th>story</th><th>id</th></tr></thead><tbody>${stories.map(storyRow).join('')}</tbody></table></section>`
    })
    .join('')
  const notices = [
    ...report.problems.map(
      (p) =>
        `<li><b>${esc(p.code)}</b>: ${esc(p.message)}${p.at ? ` <code>${esc(p.at)}</code>` : ''}</li>`,
    ),
    ...report.warnings.map((w) => `<li>${esc(w)}</li>`),
  ]
  const m = report.summary
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>behoove report</title>
<style>
:root{color-scheme:light dark;--fg:#1d1d1b;--bg:#fbfaf7;--muted:#6b675f;--rule:#e2ddd2;--code:#efebe2}
@media (prefers-color-scheme:dark){:root{--fg:#e9e6dd;--bg:#171716;--muted:#a19c90;--rule:#33322f;--code:#2a2926}}
body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.6 system-ui,"Hiragino Sans","Noto Sans JP",sans-serif}
main{max-width:1000px;margin:0 auto;padding:32px 20px 80px}
h1{font-size:22px;margin:0 0 6px}
h2{font-size:17px;margin:36px 0 8px}
.muted{color:var(--muted);font-size:13px}
code{font:12.5px ui-monospace,Menlo,Consolas,monospace;background:var(--code);padding:0 4px;border-radius:3px}
table{border-collapse:collapse;width:100%}
th,td{border-bottom:1px solid var(--rule);padding:8px;text-align:left;vertical-align:top}
th{font-size:12px;color:var(--muted);font-weight:600}
td:first-child{width:110px}
td:last-child{width:1%;white-space:nowrap}
ul{margin:6px 0 0;padding-left:18px}
li{margin:2px 0}
details summary{cursor:pointer;color:var(--muted);font-size:13px}
.dev{font-size:13px;color:#b4531a;margin-top:2px}
.role{font-size:12px;color:var(--muted);margin-right:4px}
.st{display:inline-block;font:600 11.5px ui-monospace,Menlo,Consolas,monospace;padding:0 6px;border:1px solid currentColor;border-radius:3px}
.st-passed{color:#1f8a46}.st-failed,.st-unknown{color:#c62f24}.st-skipped,.st-not-run{color:#a26a00}
.st-uncovered{color:#8a4fb3}.st-external{color:#6b675f}.st-deviation,.st-deviation-resolved{color:#c25a1c}
.gate{display:inline-block;font:700 13px ui-monospace,Menlo,Consolas,monospace;padding:2px 10px;border-radius:3px;color:#fff;background:${gateFailed ? '#c62f24' : '#1f8a46'}}
.summary{display:flex;flex-wrap:wrap;gap:6px 14px;align-items:center;margin:14px 0}
.notices li{font-size:14px}
</style>
</head>
<body>
<main>
<h1>behoove report</h1>
<div class="muted">${esc(report.generatedAt)} · ${report.run.testFiles} test files / ${report.run.tests} tests, ${m.unlinkedTestsInRun} not linked to any story</div>
<div class="summary"><span class="gate">gate: ${gateFailed ? 'FAIL' : 'OK'}</span> ${counts}</div>
<div>linked ${esc(m.linkRate)} · passed ${esc(m.passRate)} <span class="muted">(excluding external)</span></div>
${notices.length ? `<h2>Problems and warnings</h2><ul class="notices">${notices.join('')}</ul>` : ''}
${sections}
</main>
</body>
</html>
`
}
