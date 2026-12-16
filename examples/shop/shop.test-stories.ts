import { defineStories } from '../../src/index.ts'

export const checkout = defineStories({
  id: 'checkout',
  title: 'Checkout',
  refs: ['REQ-12'],
  stories: {
    subtotalSumsItems: {
      title: 'The subtotal is the sum of unit price × quantity',
    },
    freeShippingFromThreshold: {
      title:
        'Shipping is free when the subtotal is 5,000 or more (including exactly 5,000)',
      deviation: {
        current: 'Shipping is still charged at exactly 5,000',
        issue: 'example#1',
      },
    },
    remoteSurcharge: {
      title: 'Shipping to remote islands costs 1,500',
    },
    quantityRange: {
      title: 'Only whole-number quantities from 1 to 99 are accepted',
    },
    emptyCartCannotCheckout: {
      title: 'An empty cart cannot proceed to checkout',
    },
    receiptLayout: {
      title: 'The receipt shows a breakdown per tax rate',
      verifiedBy: 'manual-qa',
    },
  },
})
