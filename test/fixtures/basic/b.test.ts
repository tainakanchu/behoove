import { covers } from '../../../src/index.ts'
import { fx } from './fx.test-stories.ts'

it('not run', () => {
  covers(fx.stories.notRun)
})
