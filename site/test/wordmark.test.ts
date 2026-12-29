import { expect, it } from 'vitest'
import { wordmark } from '../../specs/landing.test-stories.ts'
import { covers, pinsCurrent } from '../../src/index.ts'
import { WORDMARK } from '../src/landing/wordmark.ts'

const os = WORDMARK.filter((letter) => letter.char === 'o')

it('1 つ目の o は丸い', () => {
  covers(wordmark.stories.firstO)
  expect(os[0].shape).toBe('circle')
})

it('2 つ目の o は四角い', () => {
  pinsCurrent(wordmark.stories.secondO)
  expect(os[1].shape).toBe('square')
})

it.fails('spec: 2 つ目の o は丸い', () => {
  covers(wordmark.stories.secondO)
  expect(os[1].shape).toBe('circle')
})
