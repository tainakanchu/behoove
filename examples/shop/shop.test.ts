import { describe, expect, it } from 'vitest'
import { covers, pinsCurrent } from '../../src/index.ts'
import { checkout } from './shop.test-stories.ts'
import { isValidQuantity, shippingFee, subtotal, type Cart } from './shop.ts'

const cart = (price: number, region: Cart['region'] = 'mainland'): Cart => ({
  items: [{ price, quantity: 1 }],
  region,
})

describe('subtotal', () => {
  it('sums two items', () => {
    covers(checkout.stories.subtotalSumsItems)
    expect(
      subtotal({
        items: [
          { price: 300, quantity: 2 },
          { price: 1000, quantity: 1 },
        ],
        region: 'mainland',
      }),
    ).toBe(1600)
  })
})

describe('shippingFee', () => {
  it('4,999 costs 500', () => {
    covers(checkout.stories.freeShippingFromThreshold)
    expect(shippingFee(cart(4999))).toBe(500)
  })

  it('5,000 costs 500', () => {
    pinsCurrent(checkout.stories.freeShippingFromThreshold)
    expect(shippingFee(cart(5000))).toBe(500)
  })

  it.fails('spec: 5,000 is free', () => {
    covers(checkout.stories.freeShippingFromThreshold)
    expect(shippingFee(cart(5000))).toBe(0)
  })

  it('5,001 is free', () => {
    covers(checkout.stories.freeShippingFromThreshold)
    expect(shippingFee(cart(5001))).toBe(0)
  })

  it('remote islands cost 1,500', () => {
    covers(checkout.stories.remoteSurcharge)
    expect(shippingFee(cart(1000, 'remote'))).toBe(1500)
  })
})

describe('isValidQuantity', () => {
  it.each([
    [0, false],
    [1, true],
    [99, true],
    [100, false],
    [1.5, false],
  ])('%s → %s', (quantity, expected) => {
    expect(isValidQuantity(quantity)).toBe(expected)
  })

  it('accepts only whole numbers from 1 to 99', () => {
    covers(checkout.stories.quantityRange)
    expect([0, 1, 99, 100, 1.5].map(isValidQuantity)).toEqual([
      false,
      true,
      true,
      false,
      false,
    ])
  })
})
