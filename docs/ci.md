# Using behoove in CI

For each PR, run `behoove run` to match tests with stories, then use `behoove diff` to compare the report with the one from the base branch. The HTML report is kept as an artifact, and the diff goes to the job summary.

## What to stop on

| Stage                      | Stops on                                                                | Setup                                  |
| -------------------------- | ----------------------------------------------------------------------- | -------------------------------------- |
| 1. Only look               | Nothing                                                                 | `continue-on-error: true` on each step |
| 2. Stop when it breaks     | failed, unknown, deviation-resolved, reported problems, Vitest failures | `behoove run`                          |
| 3. Stop when it gets worse | Everything in 2, plus removed stories and worse statuses                | `behoove diff`                         |
| 4. Require everything      | Everything in 3, plus uncovered, not-run and skipped                    | `behoove run --strict`                 |

While you have only a few stories, start with stage 1 or 2. Add `--strict` after the stories for the area you are covering are in place.

- `behoove run` also runs Vitest. Replace your existing `vitest run` step with it to avoid running the tests twice.
- In a partial run (`behoove run -- <path>`), stories outside the path become not-run. In CI, run everything or leave out `--strict`.

## GitHub Actions example

This workflow checks out the base branch into a separate directory, creates a report there, and compares it with the PR's report.

```yaml
name: spec coverage

on: pull_request

permissions:
  contents: read

jobs:
  behoove:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
      - uses: pnpm/action-setup@73e46992e05b19abd31f2f3c20e0e7370d762115 # v6.1.1
      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
        with:
          node-version: 24
          cache: pnpm

      # Create the base branch's report and move it out of the working tree
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          ref: ${{ github.event.pull_request.base.sha }}
          path: .base
      - name: Base report
        run: |
          cd .base
          pnpm install --frozen-lockfile
          pnpm exec behoove run || true
          if [ -f .behoove/report.json ]; then cp .behoove/report.json "$RUNNER_TEMP/base-report.json"; fi
          cd .. && rm -rf .base

      - run: pnpm install --frozen-lockfile

      - name: Spec coverage
        run: pnpm exec behoove run

      - name: Compare with base
        if: ${{ !cancelled() }}
        run: |
          set -o pipefail
          if [ ! -f "$RUNNER_TEMP/base-report.json" ]; then
            echo "No base report (behoove is not set up on the base branch yet)." >> "$GITHUB_STEP_SUMMARY"
            exit 0
          fi
          pnpm exec behoove diff "$RUNNER_TEMP/base-report.json" --format markdown | tee -a "$GITHUB_STEP_SUMMARY"

      - uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2
        if: ${{ !cancelled() }}
        with:
          name: behoove-report
          path: .behoove/report.html
```

- The base checkout (`.base`) is deleted before anything runs on the PR side. If it stayed, the PR's `behoove run` and Vitest would pick up the base files too.
- `|| true` is there because a base report can be created even when tests fail. If behoove is not set up on the base branch yet, the comparison is skipped.
- With `set -o pipefail`, exit code 1 from `behoove diff` fails the step even though the output goes through `tee` (a `run` step without `shell` runs without `pipefail`).
- To post the diff as a PR comment, pass the `--format markdown` output to an action that writes comments (this needs the `pull-requests: write` permission).

## Matching Rust tests too

Save the output of `cargo test`, then pass it to `behoove run`.

```yaml
- name: Rust tests
  run: |
    set -o pipefail
    mkdir -p .behoove
    cargo test --no-fail-fast 2>&1 | tee .behoove/cargo-test.txt

- name: Spec coverage
  if: ${{ !cancelled() }}
  run: pnpm exec behoove run --results .behoove/cargo-test.txt
```

- If `Cargo.toml` is in a subdirectory, run cargo there: `(cd src-tauri && cargo test --no-fail-fast 2>&1) | tee .behoove/cargo-test.txt`
- `behoove` does not stop when a Rust test that is not linked to any story fails. Use `set -o pipefail` so that the `cargo test` step itself fails.
- Without `--no-fail-fast`, the tests after the first failing test binary do not run and become not-run.
- Pass the `cargo test` results in the same way when you create the base report. If only one side has them, the stories linked to Rust tests look as if their status changed.

## Avoiding a base report on every run

You can also run `behoove run` on every push to the base branch and save `.behoove/report.json` as an artifact. The PR job then downloads that artifact and passes it to `behoove diff`. This avoids running the tests twice, but downloading the artifact needs extra permissions or steps.

## Exit codes

| Command                 | 0                        | 1                                                            | 2                                                                                         |
| ----------------------- | ------------------------ | ------------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| `behoove run` / `check` | The gate passed          | The gate stopped (see the [reference](./reference.md#gates)) | Incorrect usage, Vitest did not write results, or a results file is missing or unreadable |
| `behoove diff`          | Nothing removed or worse | Something was removed or got worse                           | Incorrect usage, or a report is missing                                                   |
