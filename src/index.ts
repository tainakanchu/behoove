// ストーリー（保証すべき振る舞い）の宣言と、テストからの紐づけ。
// 紐づけは CLI が静的解析で拾うので、covers() と pinsCurrent() は実行時に何もしない。

/** 'vitest' 以外（例: 'manual-qa', 'e2e', 'vrt'）は Vitest の外で検証する項目として external に数える */
export type VerifiedBy = 'vitest' | (string & {})

export type StoryInput = {
  /** 仕様。deviation があるときは「あるべき姿」を書く */
  title: string
  given?: string
  when?: string
  then?: string
  verifiedBy?: VerifiedBy
  /** 既知の仕様相違。current に現状を書く */
  deviation?: { current: string; issue?: string }
}

export type Story = StoryInput & {
  /** `<group id>.<story key>` */
  id: string
}

export type StoryGroup<K extends string = string> = {
  id: string
  title: string
  /** 要求 ID やチケットなど、外部の識別子への任意の参照 */
  refs: string[]
  stories: Record<K, Story>
}

export const defineStories = <K extends string>(input: {
  id: string
  title: string
  refs?: string[]
  stories: Record<K, StoryInput>
}): StoryGroup<K> => {
  const stories = {} as Record<K, Story>
  for (const key of Object.keys(input.stories) as K[]) {
    stories[key] = { ...input.stories[key], id: `${input.id}.${key}` }
  }
  return { id: input.id, title: input.title, refs: input.refs ?? [], stories }
}

/** このテストがストーリーを検証することを宣言する */
export const covers = (..._stories: Story[]): void => {}

/** 仕様と食い違っている現状の振る舞いを、このテストが固定していることを宣言する */
export const pinsCurrent = (..._stories: Story[]): void => {}
