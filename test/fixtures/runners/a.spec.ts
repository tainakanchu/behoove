import { expect, test } from '@playwright/test'
import { covers } from '../../../src/index.ts'
import { fx } from './fx.test-stories.ts'

test.describe('outer', () => {
  test.describe('inner', () => {
    test('leaf', () => {
      covers(fx.stories.pwNested)
    })
  })

  test('with steps', async () => {
    await test.step('first step', () => {
      covers(fx.stories.pwStep)
    })
  })

  test.fail('spec', () => {
    covers(fx.stories.pwFail)
    expect(1).toBe(2)
  })
})

test('on every project', () => {
  covers(fx.stories.pwProjects)
})
