# CI で使う

PR ごとに `behoove run` でストーリーを照合し、ベースブランチのレポートと `behoove diff` で比べる。結果は HTML レポートとして成果物に残し、差分はジョブのサマリーに出す。

## 何を止めるか

| 段階                  | 止めるもの                                                     | 設定                                   |
| --------------------- | -------------------------------------------------------------- | -------------------------------------- |
| 1. 見るだけ           | なし                                                           | 各ステップに `continue-on-error: true` |
| 2. 壊れたら止める     | failed・unknown・deviation-resolved・問題の報告・Vitest の失敗 | `behoove run`                          |
| 3. 悪くなったら止める | 2 に加えて、ストーリーの削除と状態の悪化                       | `behoove diff`                         |
| 4. 全部そろえる       | 3 に加えて、uncovered・not-run・skipped                        | `behoove run --strict`                 |

ストーリーが少ないうちは 1 か 2 から始める。`--strict` は、対象の領域のストーリーをひととおり埋めてからにする。

- `behoove run` は、Vitest の実行も兼ねる。既存の `vitest run` のステップを置き換えれば、テストを二重に流さずに済む。
- 部分実行（`behoove run -- <パス>`）では、対象外のストーリーが not-run になる。CI では全体を流すか、`--strict` を付けない。

## GitHub Actions の例

ベースブランチを別の場所に取り出してレポートを作り、PR のレポートと比べる。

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

      # ベースブランチのレポートを作り、作業ツリーの外へ移す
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

- ベースの取り出し先（`.base`）は、PR 側を実行する前に消す。残すと、PR 側の `behoove run` と Vitest がベースのファイルまで拾う。
- ベースのレポートは、テストが失敗していても作れるので `|| true` にしている。behoove をまだ入れていないベースでは、比較を飛ばす。
- `set -o pipefail` を付けているので、`tee` を通しても `behoove diff` の終了コード 1 でステップが失敗する（`shell` を指定しない `run` は `pipefail` なしで動くため）。
- 差分を PR のコメントに出したいときは、`--format markdown` の出力を、コメントを書くアクションに渡す（`pull-requests: write` の権限が要る）。

## Rust のテストも照合するとき

`cargo test` の出力を保存してから、`behoove run` に渡す。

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

- `Cargo.toml` がサブディレクトリにあるときは、そこで動かす: `(cd src-tauri && cargo test --no-fail-fast 2>&1) | tee .behoove/cargo-test.txt`
- ストーリーに紐づいていない Rust のテストが失敗しても、`behoove` は止めない。`cargo test` のステップが失敗するように、`set -o pipefail` を付ける。
- `--no-fail-fast` を付けないと、失敗した実行ファイルより後ろのテストが流れず、not-run になる。
- ベースのレポートを作るときも、同じように `cargo test` の結果を渡す。片方にだけ渡すと、Rust のテストに紐づいたストーリーの状態が変わったように見える。

## ベースのレポートを毎回作りたくないとき

ベースブランチへの push ごとに `behoove run` を流し、`.behoove/report.json` を成果物に保存しておく方法もある。PR 側では、その成果物を取ってきて `behoove diff` に渡す。テストを 2 回流さずに済むが、成果物の取得に別の権限や手順が要る。

## 終了コード

| コマンド                | 0                | 1                                                         | 2                                                                       |
| ----------------------- | ---------------- | --------------------------------------------------------- | ----------------------------------------------------------------------- |
| `behoove run` / `check` | ゲートを通った   | ゲートで止まった（[reference.md](./reference.md#ゲート)） | 使い方の誤り、Vitest が結果を書かなかった、結果ファイルがない・読めない |
| `behoove diff`          | 削除も悪化もない | 削除か悪化がある                                          | 使い方の誤り、レポートがない                                            |
