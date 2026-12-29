# Guide

This guide covers writing stories, linking tests to them, and reading the results. For exact definitions of commands and statuses, see the [reference](./reference.md). For CI, see [Using behoove in CI](./ci.md).

## Adopt behoove in an existing project

1. Pick one area, either a feature you are about to build or one whose spec is clear. You do not have to cover the whole project at once.
2. Write a `*.test-stories.ts` file for that area.
3. Add one `covers()` line to each existing test. Leave the test itself as it is.
4. Match them with `behoove run`, and add tests for the uncovered stories.

The gate does not have to be strict from the start. Begin by running without `--strict` and only reading the results. Add `--strict` once uncovered and not-run stories are no longer a concern.

## Design stories

Stories list what you guarantee, independently of the tests. Write one per behavior, regardless of how many tests or functions there are.

```ts
// examples/shop/shop.test-stories.ts
import { defineStories } from 'behoove'

export const checkout = defineStories({
  id: 'checkout',
  title: 'Checkout',
  refs: ['REQ-12'], // optional references to requirements or tickets
  stories: {
    subtotalSumsItems: {
      title: 'The subtotal is the sum of unit price × quantity',
    },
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

### Granularity

- One story is one behavior you can state in a sentence. "When X, then Y" is an easy form to write.
- If the spec has a boundary, write the boundary into the story ("including exactly 5,000"). Passed only means that every linked test passed, so a coarse story can be passed even when there are gaps.
- When you come across a behavior whose intent you cannot tell, that is where the spec needs to be decided. Decide first and then write the story, instead of writing it to match the tests.

### IDs

- A story's ID is `<group id>.<key>`, for example `checkout.remoteSurcharge`. Changing the title does not change the ID.
- `behoove diff` matches stories between two reports by ID. Renaming a key is treated as a removed story plus an added one.
- Group `id`s must be unique across the repository (a clash is reported as duplicate-id).

### Where to put story files

A story file can be anywhere git can see it. When one spec spans tests in several packages, it helps to collect the stories in one place, such as `specs/` at the repository root.

### Behaviors verified outside Vitest

For behaviors verified by Playwright or e2e (e2e.com) tests, add `covers()` to those tests and pass their results to behoove (see "Count Playwright and e2e tests" below). Rust tests can be linked too (see "Count Rust tests" below). For behaviors verified by looking at the screen or by manual testing, set `verifiedBy` to the way they are verified (`'manual-qa'`, `'vrt'` and so on). If no test is linked, the story is left out of the denominator and counted separately as external. Use `verifiedBy` only when you know where the behavior is actually verified.

## Link tests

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

- A story can have many tests, and a test can cover several stories (`covers(a, b)`).
- Titles from `it.each`, `test.for`, `describe.each` and template literals are supported. The `%s`, `$name` and `${...}` parts match anything, and the link is matched with every test that fits (if even one row fails, the story is failed).
- `covers` is also found when it is imported under another name (`import { covers as c }`) or through a namespace (`import * as o`). Stories can be imported as named, namespace or default imports.

## Run and read the results

```bash
behoove run              # run vitest and match the results
behoove run -- src/cart  # pass arguments to vitest (other stories become not-run)
behoove check            # match again using the previous results
```

The result is printed to the terminal as a table and written to `.behoove/report.json` and `.behoove/report.html`.

- uncovered: add a test.
- not-run: the test was not part of this run. Expected for a partial run.
- unknown: the test title or describe nesting has probably changed, so the link no longer matches.
- failed: fix the test or the implementation.

### Count Playwright and e2e tests

You can add `covers()` to Playwright and e2e tests the same way as in Vitest. Pass their results files with `--results` to combine them with the Vitest results in one report.

```ts
// checkout.spec.ts (Playwright)
import { expect, test } from '@playwright/test'
import { covers } from 'behoove'
import { checkout } from './shop.test-stories.ts'

test('remote islands cost 1,500', async ({ page }) => {
  covers(checkout.stories.remoteSurcharge)
  // ...
})
```

```bash
PLAYWRIGHT_JSON_OUTPUT_NAME=playwright-results.json npx playwright test --reporter=json
npx e2e run   # writes .e2e/report.json

behoove run --results playwright-results.json --results .e2e/report.json
```

- Calculations verified by unit tests and flows verified through the UI are counted against the same list of stories.
- The status does not show whether an e2e `agent.act` step passed by self-healing (it is still passed).

### Count Rust tests

Tests run by `cargo test` can be linked to the same stories. Write the story ID in a line comment directly above the test function or inside its body.

```rust
// covers: checkout.remoteSurcharge
#[test]
fn remote_islands_cost_1500() {
    assert_eq!(shipping_fee(1000, Region::Remote), 1500);
}

#[tokio::test]
async fn rejects_out_of_range_quantities() {
    // covers: checkout.quantityRange, checkout.emptyCartCannotCheckout
    // ...
}
```

- Separate several IDs with commas. If they do not fit on one line, use more than one `// covers:` line.
- The comment can go before or after attributes and other comments, and it can be a `///` line. Do not leave a blank line between it and the test function.
- Do not put it between `pub` or `async` and `fn`, because rustfmt deletes comments there.
- Since it is a comment, a misspelled ID still compiles. behoove reports it as unknown-story.

Save the output of `cargo test`, including stderr, and pass it with `--results`. behoove does not run cargo itself.

```bash
mkdir -p .behoove
cargo test --no-fail-fast 2>&1 | tee .behoove/cargo-test.txt
behoove run --results .behoove/cargo-test.txt
```

- If `Cargo.toml` is in a subdirectory, run cargo there and keep the log at the repository root: `(cd src-tauri && cargo test --no-fail-fast 2>&1) | tee .behoove/cargo-test.txt`
- behoove uses the `Running …` lines, which cargo prints to stderr, to tell which file a test is in. A log with only stdout cannot be read.
- Run `cargo test` again after adding or renaming tests. With a stale log, those tests become unknown (`behoove run` only reruns Vitest).
- If you filter by name, as in `cargo test shipping`, the tests that did not run become not-run.
- Tests excluded by cfg, such as `#[cfg(windows)]`, also become not-run. To match them all together, save a log on each OS and pass every log with its own `--results`.

### Use the JSON output

`--json` prints the same report to stdout. For example, you can extract only the uncovered stories to get a list of tests to add.

```bash
behoove check --json | jq '.stories[] | select(.status == "uncovered") | {id, title}'
```

## Track known deviations

While linking existing tests, you may find one that pins a current value that differs from the spec as if it were correct. You can record the gap first instead of fixing the test on the spot, and decide in an issue whether to fix it.

Write the spec (what the behavior ought to be) as the story title and the current behavior as `deviation`.

```ts
freeShippingFromThreshold: {
  title: 'Shipping is free when the subtotal is 5,000 or more (including exactly 5,000)',
  deviation: {
    current: 'Shipping is still charged at exactly 5,000',
    issue: 'example#1',
  },
},
```

Link two kinds of tests.

```ts
// Pins the current behavior (optional)
it('5,000 costs 500', () => {
  pinsCurrent(checkout.stories.freeShippingFromThreshold)
  expect(shippingFee(cart(5000))).toBe(500)
})

// Checks the spec (required). It should fail until the spec is met, so use it.fails
it.fails('spec: 5,000 is free', () => {
  covers(checkout.stories.freeShippingFromThreshold)
  expect(shippingFee(cart(5000))).toBe(0)
})
```

- The status is now deviation. It does not stop the gate, and it does not count toward the pass rate.
- Once the code is fixed to meet the spec, the `it.fails` test starts failing, the status becomes deviation-resolved and the gate stops. Remove `deviation`, change `it.fails` to `it`, and update or delete the `pinsCurrent()` test.
- Without an `it.fails` test that calls `covers()`, you would not notice when the gap is fixed. If the story has linked tests but none of this kind, behoove reports incomplete-deviation.
- Boundaries unrelated to the deviation (such as 4,999 costing 500) can be linked with `covers()` in a regular `it`.

There is a working example in [examples/shop](../examples/shop).

In Rust, put `// pinsCurrent:` on the test that pins the current behavior and `#[should_panic]` on the test that checks the spec.

```rust
#[test]
fn costs_500_at_5000() {
    // pinsCurrent: checkout.freeShippingFromThreshold
    assert_eq!(shipping_fee(5000, Region::Mainland), 500);
}

// covers: checkout.freeShippingFromThreshold
#[test]
#[should_panic]
fn spec_free_at_5000() {
    assert_eq!(shipping_fee(5000, Region::Mainland), 0);
}
```

`#[should_panic]` is treated like `it.fails` only when the test is linked to a story with a deviation. For other stories, it counts as a regular test that checks for a panic.
