import { covers } from '../../../src/index.ts'
import { fx } from './fx.test-stories.ts'

describe('x y', () => {
  it('z', () => {
    covers(fx.stories.collide)
  })
})

describe('x', () => {
  it('y z', () => {
    covers(fx.stories.collide)
  })
})
