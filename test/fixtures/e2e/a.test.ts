import { describe, expect, it, test } from 'vitest'
import { covers as c, pinsCurrent } from '../../../src/index.ts'
import * as behoove from '../../../src/index.ts'
import { e2e } from './e2e.test-stories.ts'
import * as S from './e2e.test-stories.ts'
import group from './e2e.test-stories.ts'

const name = 'x'

describe('outer', () => {
  describe('inner', () => {
    it('leaf', () => {
      c(e2e.stories.nested)
    })
  })
})

it.each([1, 2])('array %s', (n) => {
  c(e2e.stories.eachArray)
  expect(n).toBeGreaterThan(0)
})

it.each([{ name: 'a' }, { name: 'b' }])('object $name', ({ name }) => {
  behoove.covers(e2e.stories.eachObject)
  expect(name).toBeTruthy()
})

it.each`
  a    | b
  ${1} | ${2}
`('tagged $a + $b', ({ a, b }) => {
  c(e2e.stories.eachTagged)
  expect(a + b).toBe(3)
})

it.each([1, 2, 3])('row %i', (n) => {
  c(e2e.stories.eachFailing)
  expect(n).not.toBe(2)
})

test.for([1, 2])('for %s', (n) => {
  c(e2e.stories.forRows)
  expect(n).toBeGreaterThan(0)
})

describe.each(['p', 'q'])('suite %s', () => {
  it('case', () => {
    c(e2e.stories.describeEach)
  })
})

it(`template ${name}`, () => {
  c(e2e.stories.template)
})

it('fails', () => {
  c(e2e.stories.failing)
  expect(1).toBe(2)
})

it.skip('skipped', () => {
  c(e2e.stories.skipped)
})

it('alias', () => {
  c(e2e.stories.alias)
})

it('namespace', () => {
  c(S.e2e.stories.viaNamespace)
})

it('default', () => {
  c(group.stories.viaDefault)
})

it('dev current', () => {
  pinsCurrent(e2e.stories.dev)
  expect(1).toBe(1)
})

it.fails('dev spec', () => {
  c(e2e.stories.dev)
  expect(1).toBe(2)
})
