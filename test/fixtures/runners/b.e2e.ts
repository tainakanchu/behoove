import { describe, expect, test } from 'e2e'
import { covers } from '../../../src/index.ts'
import { fx } from './fx.test-stories.ts'

describe('outer', () => {
  describe('inner', () => {
    test('leaf', async () => {
      covers(fx.stories.e2eNested)
    })
  })
})

test.each([1, 2])('row %s', async (n) => {
  covers(fx.stories.e2eEach)
  expect(n).toBeGreaterThan(0)
})

test('slow', async () => {
  covers(fx.stories.e2eTimedOut)
})
