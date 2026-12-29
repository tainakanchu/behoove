# Getting started

behoove is a specification coverage tool for Vitest. You list the behaviors your code ought to have (stories) up front, link tests to them, and see which ones are verified. Code coverage counts the code your tests ran. behoove counts the behaviors you promised, so a story with no test stays in the numbers as uncovered.

> **Status: experimental.** Works with Vitest 3, 4 and 5. Requires Node.js 20.16 or later (tested on 24).

## Install

```bash
pnpm add -D behoove
```

Your project needs `vitest` and must be inside a git repository.

## Declare stories

Write stories in a `*.test-stories.ts` file anywhere in the repository.

```ts
// excerpt from examples/shop/shop.test-stories.ts
import { defineStories } from 'behoove'

export const checkout = defineStories({
  id: 'checkout',
  title: 'Checkout',
  refs: ['REQ-12'], // optional references to requirements or tickets
  stories: {
    remoteSurcharge: {
      title: 'Shipping to remote islands costs 1,500',
    },
    emptyCartCannotCheckout: {
      title: 'An empty cart cannot proceed to checkout',
    },
    receiptLayout: {
      title: 'The receipt shows a breakdown per tax rate',
      verifiedBy: 'manual-qa', // verified outside Vitest
    },
  },
})
```

## Link tests with `covers()`

Call `covers()` inside a test. The test itself stays as it is.

```ts
import { expect, it } from 'vitest'
import { covers } from 'behoove'
import { checkout } from './shop.test-stories.ts'
import { shippingFee } from './shop.ts'

it('remote islands cost 1,500', () => {
  covers(checkout.stories.remoteSurcharge)
  expect(
    shippingFee({ items: [{ price: 1000, quantity: 1 }], region: 'remote' }),
  ).toBe(1500)
})
```

## Run

```bash
pnpm exec behoove run
```

This runs Vitest and matches the results with your stories. The result is printed to the terminal and written to `.behoove/report.json` and `.behoove/report.html`. Add `.behoove/` to `.gitignore`.

Running the full example in [examples/shop](../examples/shop) prints:

```
Checkout  [REQ-12]
  ✅ passed      The subtotal is the sum of unit price × quantity
      passed   examples/shop/shop.test.ts:13  subtotal > sums two items
  🔶 deviation  Shipping is free when the subtotal is 5,000 or more (including exactly 5,000)
      current: Shipping is still charged at exactly 5,000 (example#1)
      passed   examples/shop/shop.test.ts:28  shippingFee > 4,999 costs 500
      passed   [current] examples/shop/shop.test.ts:33  shippingFee > 5,000 costs 500
      passed   [spec, unmet] examples/shop/shop.test.ts:38  shippingFee > spec: 5,000 is free
      passed   examples/shop/shop.test.ts:43  shippingFee > 5,001 is free
  ✅ passed      Shipping to remote islands costs 1,500
      passed   examples/shop/shop.test.ts:48  shippingFee > remote islands cost 1,500
  ✅ passed      Only whole-number quantities from 1 to 99 are accepted
      passed   examples/shop/shop.test.ts:65  isValidQuantity > accepts only whole numbers from 1 to 99
  ⬜ uncovered   An empty cart cannot proceed to checkout
  ↗  external   The receipt shows a breakdown per tax rate (manual-qa)

stories 6 / passed 3 / uncovered 1 / deviation 1 / external 1
linked 4/5 (80%)  passed 3/5 (60%) (excluding external)
this run: 1 files / 12 tests, 5 not linked to any story

gate: OK
```

## Read the results

- **passed** means every linked test ran and passed. It does not judge whether the story is detailed enough or the assertions are strong enough; that is still up to review.
- **uncovered** (no linked test), **not-run** (linked tests were not part of this run) and **unknown** (a linked test could not be found in the results) are reported separately, so a partial run or a renamed test does not look like success.
- **deviation** is a story whose current behavior is recorded as different from the spec. **external** is a story verified outside Vitest.
- The gate exits with 1 on failed, unknown or deviation-resolved stories, on reported problems, or when Vitest fails. `--strict` also stops on uncovered, not-run and skipped.

All statuses and problem codes are listed in the [reference](./reference.md#story-statuses).

## Next steps

- [Guide](./guide.md): designing stories, linking tests, recording known deviations
- [Reference](./reference.md): commands, options, statuses, gates, how matching works
- [Using behoove in CI](./ci.md): a GitHub Actions example and comparing with the base branch
