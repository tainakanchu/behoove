import { covers, pinsCurrent } from '../../../src/index.ts'
import { fx } from './fx.test-stories.ts'

describe('group', () => {
  it('plain spec', () => {
    covers(fx.stories.plainOnly)
  })
  it('pinned current', () => {
    pinsCurrent(fx.stories.pinOnly)
  })
})
