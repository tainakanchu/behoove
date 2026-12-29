# Reference

This page lists the CLI commands and options, story statuses, gate conditions and reported problems, and explains how matching works and what its limitations are. For the workflow, see the [guide](./guide.md). For CI, see [Using behoove in CI](./ci.md).

## Commands

```bash
behoove run   [--strict] [--json] [--root <dir>] [--exclude <pathspec>]... [--results <file>]... [-- <vitest args>]
behoove check [--strict] [--json] [--root <dir>] [--exclude <pathspec>]... [--results <file>]...
behoove diff  <base report.json> [<head report.json>] [--root <dir>] [--format text|markdown|json] [--allow-removed]
```

| Command | What it does                                                                                                                                                               |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `run`   | Runs Vitest with the JSON reporter and matches the results with the stories. Deletes the previous results before running. Exits with 2 if Vitest did not write any results |
| `check` | Does not run tests. Matches again using the results given with `--results` (or the previous `.behoove/results.json` if omitted)                                            |
| `diff`  | Compares two reports. If the second one is omitted, compares with `.behoove/report.json` under `--root`                                                                    |

When to use `run` or `check`: use `run` to run Vitest. Use `check` when you have only edited stories, or when you want to match using only results files created separately (Playwright, e2e, `cargo test` and so on).

### Options

| Option                            | Commands         | Meaning                                                                                        |
| --------------------------------- | ---------------- | ---------------------------------------------------------------------------------------------- |
| `--strict`                        | run, check       | Also stop the gate on uncovered, not-run and skipped                                           |
| `--json`                          | run, check       | Print the report as JSON to stdout                                                             |
| `--root <dir>`                    | run, check, diff | Target directory (default: the git top level). `--root=<dir>` also works                       |
| `--exclude <pathspec>`            | run, check       | Path to exclude from scanning (a git pathspec). Can be repeated                                |
| `--results <file>`                | run, check       | Results file to match with. Can be repeated. With `run`, these are added to the Vitest results |
| `--format <text\|markdown\|json>` | diff             | Output format (default: text)                                                                  |
| `--allow-removed`                 | diff             | Do not stop the gate on removed stories                                                        |
| `-- <args>`                       | run              | Everything after this is passed to Vitest and not interpreted by behoove                       |

An unknown option, an option missing its value, or an option that does not apply to the command exits with 2.

### Output

| File                    | Contents                                                          |
| ----------------------- | ----------------------------------------------------------------- |
| `.behoove/results.json` | The Vitest JSON results written by `run`                          |
| `.behoove/report.json`  | The matching result. This is the input to `diff`                  |
| `.behoove/report.html`  | The same result as static HTML, with no scripts or external files |

`.behoove/` is created under `--root`. Add it to `.gitignore`.

## Story statuses

| Status             | Condition                                                                                                          | Check first                                                                |
| ------------------ | ------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------- |
| passed             | Every linked test ran and passed                                                                                   | -                                                                          |
| failed             | A linked test failed                                                                                               | The test and the implementation                                            |
| skipped            | A linked test is skip, todo or `#[ignore]`                                                                         | The conditions under which the test runs                                   |
| not-run            | The linked test's file is not in this run's results                                                                | The filters passed to Vitest and the target paths                          |
| unknown            | The file is in the results, but the matching test was not found                                                    | The test title, describe nesting, dynamic titles, a stale `cargo test` log |
| uncovered          | No linked test (`verifiedBy` is `vitest`)                                                                          | Whether `covers()` is there, and how it references the story               |
| external           | No linked test, and `verifiedBy` is something other than `vitest`                                                  | -                                                                          |
| deviation          | The story has a `deviation`, and every linked test behaved as expected                                             | Whether to fix the gap (issue)                                             |
| deviation-resolved | The story has a `deviation`, and its `it.fails` / `#[should_panic]` spec test failed (the code now meets the spec) | Remove the deviation and update the tests                                  |

- When a story has several linked tests, the worst status is used, in the order unknown → failed → not-run → skipped → passed.
- Even if `verifiedBy` is not `vitest`, a story with linked tests is judged as usual.
- The results of Rust tests do not include file names, so not-run and unknown are told apart slightly differently (see [Rust tests](#rust-tests) below).
- When several results match the same test (tests with the same name, or the rows of `it.each`), the worst result is used.

## Metrics

- Link rate = stories with a linked test / stories excluding external
- Pass rate = passed / stories excluding external (deviation does not count as passed)
- `this run: … not linked to any story` is the number of tests in this run that are not linked to any story. The gate does not use it.

## Gates

`run` and `check` exit with 1 in any of these cases:

- One or more problems (see the table below) were reported
- A story is failed, unknown or deviation-resolved
- With `run`, the Vitest exit code was not 0 (`check` does not run Vitest, so it does not look at this)
- With `--strict`, a story is uncovered, not-run or skipped

`diff` exits with 1 when a story was removed or its status got worse. `--allow-removed` allows removals only. Statuses are ordered from best to worst as follows:

```
passed < deviation < external < skipped < not-run < uncovered < deviation-resolved < unknown < failed
```

A change from passed to external also counts as worse, because it looks as if the test was removed and verification was moved outside Vitest. Changes to title, deviation or verifiedBy are listed separately as "spec changed" and are not used for the gate.

## Reported problems

| Code                 | Meaning                                                                                                                         | What to do                                                           |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| unknown-story        | An argument to `covers()` or an ID in `// covers:` does not resolve to a known story                                            | Check for a misspelled ID, the form of the import, or an extra comma |
| duplicate-id         | A story ID is used more than once                                                                                               | Change the group's `id` or the key                                   |
| covers-outside-test  | `covers()` is called outside `it` / `test`. In Rust, `// covers:` is neither directly above a test function nor inside its body | Move it into the test. In Rust, remove the blank line in between     |
| dynamic-title        | The test title is neither a string literal nor a template literal                                                               | Make the title a literal                                             |
| undeclared-deviation | A story without a deviation is linked with `pinsCurrent()` or `it.fails`                                                        | Add a deviation to the story, or fix the link                        |
| incomplete-deviation | A story with a deviation has linked tests, but none is an `it.fails` / `#[should_panic]` test with `covers()`                   | Add an `it.fails` / `#[should_panic]` test that checks the spec      |

behoove prints a warning in these cases (warnings are not used for the gate):

- None of the test files with links appear in the results (the paths may not match).
- The `cargo test` results could not be read completely, or behoove could not tell which file a test is in (see [Rust tests](#rust-tests) below).

## How matching works

`covers()` and `pinsCurrent()` calls are collected from the TypeScript AST before the tests run, so that skipped tests can be linked too. behoove lines up the titles of the enclosing `describe` / `it` calls from the outside in, and matches them with the test runner's results by the file's real path plus the array of titles.

- `%s`, `$name` and similar placeholders in `it.each` / `test.for` / `describe.each`, and `${...}` in template literals, match anything.
- `covers` and `pinsCurrent` are also found when imported under another name or through a namespace.
- `covers()` and `pinsCurrent()` do nothing at run time.
- Playwright's `test.describe` is treated as a describe. A `covers()` call inside `test.step` is linked to the enclosing test. A call inside a hook such as `test.beforeEach` is reported as covers-outside-test.
- `it.fails` (Vitest) and `test.fail` / `describe.fail` (Playwright and e2e) are treated as tests that expect the spec not to be met.

### Rust tests

From `.rs` files, behoove collects `covers:` and `pinsCurrent:` written in `//` and `///` line comments. It does not look at block comments or `//!`.

- A test function is a function with an attribute that ends in `test` (`#[test]`, `#[tokio::test]` and so on). Test functions inside `proptest!` or `cfg_if!` are found too.
- Write the comment directly above the test function (it can be mixed with attributes and other comments) or inside its body. The following are reported as covers-outside-test:
  - A comment with a blank line between it and the test function. This keeps a comment left over from a deleted test from being linked to the next test.
  - A comment on the same line as, and after, the `}` or `;` of the previous item. It is impossible to tell which item it belongs to.
- A `#[should_panic]` test is treated as a test that expects the spec not to be met only when it is linked to a story with a deviation.

The results of `cargo test` do not include file names. behoove starts from the file in each `Running …` line (such as `src/lib.rs`) and follows the `mod` declarations (including `#[path]`) to map test names to files. The status of a test that is not in the results is decided as follows:

| Why it is not in the results                                                                      | Status  |
| ------------------------------------------------------------------------------------------------- | ------- |
| The target that contains the file was not run (for example, `tests/` with `cargo test --lib`)     | not-run |
| The run was filtered by name (`N filtered out` is 1 or more)                                      | not-run |
| It was excluded by a `cfg` other than `cfg(test)` (on the test, an enclosing module, or the file) | not-run |
| Anything else                                                                                     | unknown |

The following are unknown, because behoove cannot be sure that the test did not run:

- Tests in a test binary that crashed partway, or whose results could not be read completely because of `--quiet` or similar. This includes tests with a cfg. If the binary crashed, it also includes the last test shown as `ok`, since the test itself may have printed that before the process ended.
- Tests whose name matches a result that cannot be traced to a file (for example, in a `mod` declared by a macro).

To decide which package a `Running …` line belongs to, behoove looks at each `Cargo.toml` whose package has that file and picks the one whose crate name matches the name of the test binary. It looks for `Cargo.toml` in the whole repository, regardless of `--root` and `--exclude`. In the following cases, the results are not used and a warning is printed:

- More than one package matches. If several packages have an integration test with the same name, such as `tests/e2e.rs`, the output of cargo 1.97 does not tell them apart (the output of 1.100 does). The linked tests become unknown, so add a `[[test]]` entry to `Cargo.toml` with a different `name` and `path = "tests/e2e.rs"`.
- No package matches (for example, `Cargo.toml` is not visible to git).
- There are tests with the same name switched by cfg, and behoove cannot tell which one ran (only a failure is counted, for both of them). Give the tests different names.

### Supported results files

The format is detected from the contents.

| Runner        | File                                                                                | How statuses are mapped                                                                                                                  |
| ------------- | ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Vitest        | Output of `--reporter=json` (the `.behoove/results.json` written by `run`)          | passed and failed stay as they are, anything else is skipped                                                                             |
| Playwright    | Output of the JSON reporter (written with `PLAYWRIGHT_JSON_OUTPUT_NAME` or similar) | expected and flaky are passed, unexpected is failed, skipped is skipped. Of the results for each project, the worst one is used          |
| e2e (e2e.com) | `.e2e/report.json`                                                                  | passed and skipped stay as they are; timed-out, interrupted and others are failed. Of the results for each target, the worst one is used |
| Rust          | Output of `cargo test` (text)                                                       | `ok` is passed, `FAILED` is failed, `ignored` is skipped. Doc test results are not counted                                               |

For `cargo test`, behoove reads a log with stdout and stderr saved together (`cargo test --no-fail-fast 2>&1 | tee <file>`). The log may contain colors. behoove exits with 2 on a log without `Running …` lines (only stdout was saved, or `cargo test` was given `--quiet` or `--verbose`) and on a log without results, for example because compilation failed. It prints a warning when the number of results it read does not match the `test result:` line (`cargo test -- --quiet`, a test process that crashed partway, and so on), and when part of a log made of several concatenated runs failed to compile.

Both Playwright and e2e report a `test.fail` test that failed as expected as passed, so it can be treated the same way as Vitest's `it.fails`. File paths in Playwright and e2e results are relative. Playwright paths are resolved from `config.rootDir` in the results. e2e paths, and Playwright paths not found there, are resolved from the location of the results file (for e2e, the parent of `.e2e/`) or from `--root`.

### Which files are scanned

Files are found with `git ls-files` (tracked files, and untracked files that are not ignored).

- Stories: `*.test-stories.{ts,mts,cts,tsx,js,mjs,cjs}`
- Tests: `*.{test,spec,e2e}.{ts,tsx,mts,cts,js,jsx,mjs,cjs}` files that contain `covers` or `pinsCurrent`
- Rust tests: `*.rs` files that contain `covers:` or `pinsCurrent:` in a line comment. When reading `cargo test` results, behoove also reads every `Cargo.toml` in the repository and the `.rs` files of those crates

## Limitations

- behoove only works inside a git repository.
- Stories must be referenced as `<import name>.stories.<key>` or `<namespace>.<export name>.stories.<key>`. Story files must be imported with relative paths (path aliases are not resolved).
- Story files, and the files they import, cannot use decorators on class properties, the `accessor` keyword, or `export let` inside a `namespace`. Import `.jsx` files with their extension.
- A test title passed as a plain variable (`it(name, ...)`) cannot be matched.
- For Rust, only the output of `cargo test` can be read (`cargo nextest` and JUnit XML cannot). Doc tests, tests whose names are generated by a macro (such as `rstest` and `test_case`), tests inside a `macro_rules!` definition, and tests in a `mod` declared by a macro (such as `automod::dir!`) or in a file loaded with `include!` cannot be linked.
- If a test runs `cargo test` and lets its output through without capturing it, the rest of the results from that test binary cannot be read (the linked tests become unknown).
- Tested with Vitest 3, 4 and 5, Playwright 1.66, e2e 0.26, and cargo 1.97 and 1.100.
