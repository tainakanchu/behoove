import { expect, test } from '@playwright/test'
import { covers, pinsCurrent } from '../../../src/index.ts'
import { pw } from './pw.test-stories.ts'

test.describe('outer', () => {
  test.describe('inner', () => {
    test('leaf', () => {
      covers(pw.stories.nested)
    })
  })

  test('with steps', async () => {
    await test.step('a step', () => {
      covers(pw.stories.step)
    })
  })
})

test('fails', () => {
  covers(pw.stories.failing)
  expect(1).toBe(2)
})

test.skip('skipped', () => {
  covers(pw.stories.skipped)
})

test('dev current', () => {
  pinsCurrent(pw.stories.dev)
  expect(1).toBe(1)
})

test.fail('dev spec', () => {
  covers(pw.stories.dev)
  expect(1).toBe(2)
})

for (const n of [1, 2]) {
  test(`row ${n}`, () => {
    covers(pw.stories.rows)
  })
}
