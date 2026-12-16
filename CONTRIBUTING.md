# Contributing

```bash
pnpm install
pnpm test        # unit tests, an end-to-end test that runs real Vitest, and the example
pnpm typecheck
pnpm stories     # run oughta against this repository's example
pnpm build       # emit JavaScript and type definitions to dist/
```

- `test/fixtures/` holds small projects used by the tests. They are excluded from the root Vitest config and from `pnpm stories`.
- CI runs the tests on Linux, macOS and Windows with Vitest 3 and 4.
- Please add a test that reproduces the problem when fixing a bug in matching or gating.
