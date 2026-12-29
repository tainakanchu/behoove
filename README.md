<h1>
  <a href="https://tainakanchu.github.io/behoove/"><img src="./.github/banner.png" alt="behoove" width="100%"></a>
</h1>

Specification coverage for Vitest. Declare the behaviors your code ought to have, link your existing tests to them, and see which ones are verified.

Code coverage counts the code your tests ran. behoove counts the behaviors you promised: each behavior (a "story") is listed up front, so one with no test shows up as `uncovered` instead of disappearing from the numbers. The name comes from the verb _behoove_: to be fitting or necessary, as in "it behooves you to test this".

> **Status: experimental.** Works with Vitest 3, 4 and 5. Requires Node.js 20.16 or later (tested on 24).

## Quick start

### Install

```bash
pnpm add -D behoove
```

Your project needs `vitest` and must be inside a git repository.

### Declare expected behaviors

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

### Link existing tests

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

### Run and inspect the results

```bash
pnpm exec behoove run
```

Running the full example in [examples/shop](./examples/shop) prints:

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

The same result is written to `.behoove/report.json` and a static `.behoove/report.html`.

## What the results mean

- **passed** means every linked test ran and passed. It does not judge whether the story is detailed enough or the assertions are strong enough; that is still up to review.
- **uncovered** (no linked test), **not-run** (linked tests were not part of this run) and **unknown** (a linked test could not be found in the results) are reported separately, so a partial run or a renamed test does not look like success.
- The gate exits with 1 on failed, unknown or deviation-resolved stories, on reported problems, or when Vitest fails. `--strict` also stops on uncovered, not-run and skipped.

All statuses and problem codes are listed in the [reference](./docs/reference.md).

## Track known deviations

When an existing test pins behavior that differs from the spec, you can record the gap instead of fixing it on the spot. Write the spec as the story title and the current behavior as `deviation`, then link an `it.fails` test that checks the spec. While the gap remains, the story is reported as `deviation`; once the code is fixed, the `it.fails` test starts failing and the story becomes `deviation-resolved`, which stops the gate. See the [guide](./docs/guide.md).

## Rust tests

Tests run by `cargo test` can be linked to the same stories. Write the story ID in a line comment directly above the test function (no blank line in between) or inside its body:

```rust
// covers: checkout.remoteSurcharge
#[test]
fn remote_islands_cost_1500() {
    assert_eq!(shipping_fee(1000, Region::Remote), 1500);
}
```

Save the output of `cargo test`, including stderr, and pass it with `--results`. behoove does not run cargo itself.

```bash
mkdir -p .behoove
cargo test --no-fail-fast 2>&1 | tee .behoove/cargo-test.txt
pnpm exec behoove run --results .behoove/cargo-test.txt
```

If `Cargo.toml` is in a subdirectory, run cargo there and keep the log at the repository root: `(cd src-tauri && cargo test --no-fail-fast 2>&1) | tee .behoove/cargo-test.txt`.

A misspelled ID still compiles, so behoove reports it as `unknown-story` and stops the gate. See the [guide](./docs/guide.md) for known deviations in Rust and the [reference](./docs/reference.md) for how tests are matched.

## Use in CI

`behoove diff <base report.json>` compares two reports and exits with 1 when a story was removed or its status got worse. `--format markdown` prints the result for a job summary or PR comment. See [CI](./docs/ci.md) for a GitHub Actions workflow.

## Requirements and limitations

- Vitest 3, 4 or 5, Node.js 20.16 or later, and a git repository (files are found with `git ls-files`).
- Results from Playwright (JSON reporter) and [e2e](https://e2e.com) (`.e2e/report.json`) can be matched too: pass them with `--results`, for example `behoove run --results playwright-results.json`, to count unit tests and end-to-end tests in one report.
- For Rust, only the text output of `cargo test` can be read (tested with cargo 1.97 and 1.100). Doc tests, `cargo nextest`, tests whose names are generated by a macro (such as `rstest`), and tests in modules declared by a macro cannot be linked.
- Links are found statically from the TypeScript AST, so a test title passed as a plain variable (`it(name, ...)`) cannot be matched. Titles from `it.each`, `test.for`, `describe.each` and template literals are supported.
- Story files must be imported with relative paths; path aliases are not resolved.

## Documentation

The documentation site is at <https://tainakanchu.github.io/behoove/>. English is the primary language; a Japanese translation is in [docs/ja](./docs/ja) and on the site under [/ja/](https://tainakanchu.github.io/behoove/ja/).

- [Getting started](./docs/getting-started.md): install, declare stories, link tests, run
- [Guide](./docs/guide.md): writing stories, linking tests, reading results, known deviations
- [Reference](./docs/reference.md): commands, options, statuses, gates, problem codes, how matching works
- [CI](./docs/ci.md): GitHub Actions, comparing with the base branch, exit codes

## License

MIT
