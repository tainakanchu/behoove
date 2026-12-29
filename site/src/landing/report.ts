import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

// リポジトリの直下で `pnpm stories` を実行して作ったレポートを、ビルド時に読む

export type Link = {
  file: string
  line: number
  fullName: string
  kind: 'spec' | 'current'
  expectsFail: boolean
  status: string
}

export type Story = {
  id: string
  title: string
  verifiedBy: string
  status: string
  deviation?: { current: string; issue?: string }
  links: Link[]
}

const candidates = ['../.behoove/report.json', '.behoove/report.json']

export const readStories = () => {
  const file = candidates
    .map((p) => path.resolve(process.cwd(), p))
    .find((p) => existsSync(p))
  if (!file)
    throw new Error(
      'The landing page needs .behoove/report.json. Run `pnpm stories` at the repository root first.',
    )
  const { stories } = JSON.parse(readFileSync(file, 'utf8')) as {
    stories: Story[]
  }
  return (id: string) => {
    const story = stories.find((s) => s.id === id)
    if (!story)
      throw new Error(`${id} is not in ${file}. Run \`pnpm stories\`.`)
    return story
  }
}
