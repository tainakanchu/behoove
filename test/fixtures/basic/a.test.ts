import { covers, pinsCurrent } from '../../../src/index.ts'
import { fx } from './fx.test-stories.ts'

describe('group', () => {
  it('ok', () => {
    covers(fx.stories.ok)
  })
  it('broken', () => {
    covers(fx.stories.broken)
  })
  it.skip('skipped', () => {
    covers(fx.stories.skippedOne)
  })
  it('dev current', () => {
    pinsCurrent(fx.stories.dev)
  })
  it.fails('dev spec', () => {
    covers(fx.stories.dev)
  })
  it.fails('devFixed spec', () => {
    covers(fx.stories.devFixed)
  })
  it('typo', () => {
    // @ts-expect-error 存在しないストーリー
    covers(fx.stories.typo)
  })
})
