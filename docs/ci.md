# CI で使う

PR ごとに `oughta run` でストーリーを照合し、ベースブランチのレポートと `oughta diff` で比べる。結果は HTML レポートとして成果物に残し、差分はジョブのサマリーに出す。

## 何を止めるか

| 段階                  | 止めるもの                                                     | 設定                                   |
| --------------------- | -------------------------------------------------------------- | -------------------------------------- |
| 1. 見るだけ           | なし                                                           | 各ステップに `continue-on-error: true` |
| 2. 壊れたら止める     | failed・unknown・deviation-resolved・問題の報告・Vitest の失敗 | `oughta run`                           |
| 3. 悪くなったら止める | 2 に加えて、ストーリーの削除と状態の悪化                       | `oughta diff`                          |
| 4. 全部そろえる       | 3 に加えて、uncovered・not-run・skipped                        | `oughta run --strict`                  |

ストーリーが少ないうちは 1 か 2 から始める。`--strict` は、対象の領域のストーリーをひととおり埋めてからにする。

- `oughta run` は、Vitest の実行も兼ねる。既存の `vitest run` のステップを置き換えれば、テストを二重に流さずに済む。
- 部分実行（`oughta run -- <パス>`）では、対象外のストーリーが not-run になる。CI では全体を流すか、`--strict` を付けない。

## GitHub Actions の例

ベースブランチを別の場所に取り出してレポートを作り、PR のレポートと比べる。

```yaml
name: spec coverage

on: pull_request

permissions:
  contents: read

jobs:
  oughta:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 24
          cache: pnpm

      # ベースブランチのレポートを作り、作業ツリーの外へ移す
      - uses: actions/checkout@v4
        with:
          ref: ${{ github.event.pull_request.base.sha }}
          path: .base
      - name: Base report
        run: |
          cd .base
          pnpm install --frozen-lockfile
          pnpm exec oughta run || true
          if [ -f .oughta/report.json ]; then cp .oughta/report.json "$RUNNER_TEMP/base-report.json"; fi
          cd .. && rm -rf .base

      - run: pnpm install --frozen-lockfile

      - name: Spec coverage
        run: pnpm exec oughta run

      - name: Compare with base
        if: ${{ !cancelled() }}
        run: |
          set -o pipefail
          if [ ! -f "$RUNNER_TEMP/base-report.json" ]; then
            echo "No base report (oughta is not set up on the base branch yet)." >> "$GITHUB_STEP_SUMMARY"
            exit 0
          fi
          pnpm exec oughta diff "$RUNNER_TEMP/base-report.json" --format markdown | tee -a "$GITHUB_STEP_SUMMARY"

      - uses: actions/upload-artifact@v4
        if: ${{ !cancelled() }}
        with:
          name: oughta-report
          path: .oughta/report.html
```

- ベースの取り出し先（`.base`）は、PR 側を実行する前に消す。残すと、PR 側の `oughta run` と Vitest がベースのファイルまで拾う。
- ベースのレポートは、テストが失敗していても作れるので `|| true` にしている。oughta をまだ入れていないベースでは、比較を飛ばす。
- `set -o pipefail` を付けているので、`tee` を通しても `oughta diff` の終了コード 1 でステップが失敗する（`shell` を指定しない `run` は `pipefail` なしで動くため）。
- 差分を PR のコメントに出したいときは、`--format markdown` の出力を、コメントを書くアクションに渡す（`pull-requests: write` の権限が要る）。

## ベースのレポートを毎回作りたくないとき

ベースブランチへの push ごとに `oughta run` を流し、`.oughta/report.json` を成果物に保存しておく方法もある。PR 側では、その成果物を取ってきて `oughta diff` に渡す。テストを 2 回流さずに済むが、成果物の取得に別の権限や手順が要る。

## 終了コード

| コマンド               | 0                | 1                                                         | 2                                                             |
| ---------------------- | ---------------- | --------------------------------------------------------- | ------------------------------------------------------------- |
| `oughta run` / `check` | ゲートを通った   | ゲートで止まった（[reference.md](./reference.md#ゲート)） | 使い方の誤り、Vitest が結果を書かなかった、結果ファイルがない |
| `oughta diff`          | 削除も悪化もない | 削除か悪化がある                                          | 使い方の誤り、レポートがない                                  |
