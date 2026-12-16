import { covers } from '../../../src/index.ts'
import { fx } from './fx.test-stories.ts'

describe('group', () => {
  it('ok', () => {
    covers(fx.stories.ok)
  })
})
