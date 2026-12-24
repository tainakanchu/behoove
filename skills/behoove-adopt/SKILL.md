---
name: behoove-adopt
license: MIT
description: Adopt behoove (specification coverage for Vitest) in an existing TypeScript project. Writes stories for the behaviors an area must guarantee, links existing tests with covers(), runs behoove, and works through uncovered, unknown and known-deviation results. Use when asked to set up behoove, write test stories, measure spec coverage, or link tests to specifications.
---

# Adopt behoove

behoove lists the behaviors a project must guarantee ("stories") and reports which ones are verified by Vitest tests. Most of the work is reading the code and writing good stories, not configuring the tool. This skill walks through adopting it for one area of a project.

Reference: https://github.com/tainakanchu/behoove (README, `docs/guide.md`, `docs/reference.md`).

## Before you start

- The project must be in a git repository and use Vitest 3, 4 or 5.
- Install behoove as a dev dependency with the project's package manager, for example `pnpm add -D behoove`.
- Add `.behoove/` to `.gitignore`.

## 1. Pick one area

Ask the user which area to start with, or propose one. Prefer a feature being built now, or an area whose rules are clear (pricing, permissions, validation, state transitions). Do not cover the whole project at once.

## 2. Write stories

Create a `*.test-stories.ts` file for the area. Read the code, any specs or issues the user points to, and the existing test names.

```ts
import { defineStories } from 'behoove'

export const checkout = defineStories({
  id: 'checkout',
  title: 'Checkout',
  refs: ['REQ-12'], // optional: requirement IDs, tickets
  stories: {
    remoteSurcharge: { title: 'Shipping to remote islands costs 1,500' },
    receiptLayout: {
      title: 'The receipt shows a breakdown per tax rate',
      verifiedBy: 'manual-qa', // only when you know where it is verified
    },
  },
})
```

- One story is one behavior you can state in a sentence ("when X, then Y"). Write boundaries explicitly ("including exactly 5,000").
- Write what the behavior ought to be, not what the code happens to do.
- When you cannot tell what the intended behavior is (the code allows two readings, a comment and the code disagree, a magic number has no explanation), do not guess. Collect these as questions for the user and leave the story out until they answer. Finding these is a main benefit of writing stories.
- Keys are permanent IDs (`<group id>.<key>`). Choose them carefully; renaming a key looks like a removed story plus an added one.
- Use `verifiedBy` only for behaviors you know are checked outside Vitest (manual QA, E2E, visual tests).

## 3. Link existing tests

Add one `covers()` call at the top of each test that verifies a story. Do not change the test's assertions.

```ts
import { covers } from 'behoove'
import { checkout } from './shop.test-stories.ts'

it('remote islands cost 1,500', () => {
  covers(checkout.stories.remoteSurcharge)
  // existing test body
})
```

- Import story files with relative paths, and reference stories as `<import>.stories.<key>`.
- Test titles must be string or template literals. `it.each`, `test.for` and `describe.each` titles are supported.
- A story can have many tests, and a test can cover several stories (`covers(a, b)`).

### Rust tests

If the area also has Rust tests run by `cargo test`, link them to the same stories with a line comment directly above the test function (no blank line in between) or inside its body. There is no crate or macro to add.

```rust
// covers: checkout.remoteSurcharge
#[test]
fn remote_islands_cost_1500() {
    // existing test body
}
```

Save the output of `cargo test` with stderr included, and pass it to behoove:

```bash
mkdir -p .behoove
cargo test --no-fail-fast 2>&1 | tee .behoove/cargo-test.txt
pnpm exec behoove run --results .behoove/cargo-test.txt
```

- If `Cargo.toml` is in a subdirectory, run cargo there and keep the log at the repository root: `(cd src-tauri && cargo test --no-fail-fast 2>&1) | tee .behoove/cargo-test.txt`.
- Run `cargo test` again after adding or renaming tests. `behoove run` only reruns Vitest, and a stale log makes the new tests `unknown`.
- Separate several IDs with commas. The compiler does not check them; behoove reports a typo as `unknown-story`.
- For a known deviation (step 5), use `// pinsCurrent: <story id>` and a `#[should_panic]` test in place of `pinsCurrent()` and `it.fails`.

## 4. Run and work through the results

Run `pnpm exec behoove run` (add `-- <vitest args>` to pass arguments to Vitest) and read the table.

| Status        | What to do                                                                                                                  |
| ------------- | --------------------------------------------------------------------------------------------------------------------------- |
| passed        | Check that the linked tests really exercise the story, including its boundaries. Passed only means the linked tests passed. |
| uncovered     | Write a test for the story, or ask the user whether it is verified elsewhere.                                               |
| unknown       | The linked test was not found in the results. Check the test title and describe nesting.                                    |
| not-run       | The test file was not part of this run. Expected for a partial run.                                                         |
| failed        | A linked test fails. Report it; do not weaken the assertion to make it pass.                                                |
| problem codes | See `docs/reference.md`. `unknown-story` usually means a typo in the story key.                                             |

Do not delete stories, change `verifiedBy`, or skip tests to make the numbers look better. If a story is wrong, say so and ask the user.

## 5. Record known deviations instead of fixing them

You will find tests that pin behavior that differs from the spec. Do not change those tests or the code on your own. Record the gap:

1. Keep the spec as the story title and add `deviation: { current: '<what the code does now>', issue: '<ticket, if any>' }`.
2. Mark the test that pins the current behavior with `pinsCurrent(story)`.
3. Add an `it.fails` test with `covers(story)` that asserts the spec. It fails today, which is expected.

The story is reported as `deviation`. When someone fixes the code, the `it.fails` test starts failing, the story becomes `deviation-resolved` and the gate stops, prompting them to remove the deviation. Whether to fix the gap is the user's decision.

## 6. Report

Summarize for the user:

- the stories you wrote and the tests you linked
- the result counts (passed, uncovered, deviation, external) and the gate result
- the questions you could not answer from the code, with the file and line that raised each one
- deviations you recorded

Suggest adding `behoove run` to CI only after the area's stories are in place; see `docs/ci.md`.
