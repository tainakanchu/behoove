# Contributing

```bash
pnpm install
pnpm test        # unit tests, an end-to-end test that runs real Vitest, and the example
pnpm typecheck
pnpm stories     # run behoove against this repository's example
pnpm build       # emit JavaScript and type definitions to dist/
```

- `test/fixtures/` holds small projects used by the tests. They are excluded from the root Vitest config and from `pnpm stories`.
- `test/cargo.test.ts` runs `cargo test` on `test/fixtures/cargo`. That test is skipped when cargo is not installed.
- CI runs the tests on Linux, macOS and Windows with Vitest 3, 4 and 5.
- Please add a test that reproduces the problem when fixing a bug in matching or gating.

## Documentation site

`site/` is an Astro + Starlight site published to <https://tainakanchu.github.io/behoove/>. It needs Node.js 22.23.4 or later.

```bash
pnpm stories                             # the landing page reads .behoove/report.json
pnpm --filter @behoove/site dev          # http://localhost:4321/behoove/
pnpm --filter @behoove/site build
pnpm --filter @behoove/site check:links  # after a build
pnpm --filter @behoove/site render:images  # redraw the README banner and OGP images (needs the dev server)
```

The documentation pages are generated from `docs/*.md` (English) and `docs/ja/*.md` (Japanese), so edit those files. When you change `docs/*.md`, update the matching file in `docs/ja/` too. Each file starts with an H1, which becomes the page title, and has no frontmatter. To add a page, create the file and add it to the sidebar in `site/astro.config.mjs`.

## Releasing

Releases are published to npm from GitHub Actions with [trusted publishing](https://docs.npmjs.com/trusted-publishers/) (OIDC). No npm token is stored in the repository.

1. Update `version` in `package.json` and commit it to `main`.
2. Create a GitHub Release with the tag `v<version>` targeting `main`.
3. The [Release workflow](./.github/workflows/release.yml) checks that the tag matches `package.json`, runs the tests, builds `dist/` and runs `npm publish`.

npm only lets you add a trusted publisher to a package that already exists, so the very first version has to be published by hand (`npm publish --access public` from a clean checkout of `main`). After that, add a trusted publisher on the package's settings page on npmjs.com with the repository `tainakanchu/behoove` and the workflow file `release.yml`. A new trusted publisher expires if it is not used for a successful publish within 2 days, so add it right before the next release.
