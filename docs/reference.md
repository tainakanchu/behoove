# リファレンス

CLI のコマンドとオプション、ストーリーの状態、ゲートの条件、報告する問題、照合のしくみと制約をまとめる。使い方の流れは [guide.md](./guide.md)、CI での使い方は [ci.md](./ci.md) を参照。

## コマンド

```bash
behoove run   [--strict] [--json] [--root <dir>] [--exclude <pathspec>]... [--results <json>]... [-- <vitest の引数>]
behoove check [--strict] [--json] [--root <dir>] [--exclude <pathspec>]... [--results <json>]...
behoove diff  <base の report.json> [<head の report.json>] [--format text|markdown|json] [--allow-removed]
```

| コマンド | すること                                                                                                                                  |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `run`    | Vitest を JSON reporter つきで実行し、結果とストーリーを照合する。実行前に前回の結果を消す。Vitest が結果を書かなかったときは終了コード 2 |
| `check`  | テストは実行せず、`--results` の結果（省くと前回の `.behoove/results.json`）と照合し直す                                                  |
| `diff`   | 2 つのレポートを比べる。2 つ目を省くと `.behoove/report.json` と比べる                                                                    |

`run` と `check` の使い分け: Vitest を流すなら `run`。ストーリーだけを書き換えたときや、別に作った結果ファイル（Playwright・e2e など）だけで照合するときは `check`。

### オプション

| オプション                        | 使えるコマンド | 意味                                                                             |
| --------------------------------- | -------------- | -------------------------------------------------------------------------------- |
| `--strict`                        | run, check     | uncovered・not-run・skipped でもゲートを止める                                   |
| `--json`                          | run, check     | レポートの JSON を標準出力に出す                                                 |
| `--root <dir>`                    | run, check     | 対象のディレクトリ（既定は git のトップレベル）。`--root=<dir>` の形も使える     |
| `--exclude <pathspec>`            | run, check     | 走査から外すパス（git の pathspec）。複数指定できる                              |
| `--results <json>`                | run, check     | 照合に使う結果ファイル。複数指定できる。`run` では Vitest の結果に足して合わせる |
| `--format <text\|markdown\|json>` | diff           | 出力の形式（既定は text）                                                        |
| `--allow-removed`                 | diff           | ストーリーの削除ではゲートを止めない                                             |
| `-- <引数>`                       | run            | 後ろはすべて Vitest に渡し、behoove は解釈しない                                 |

知らないオプション、値のないオプション、コマンドに合わないオプションは終了コード 2。

### 出力

| ファイル                | 中身                                                    |
| ----------------------- | ------------------------------------------------------- |
| `.behoove/results.json` | `run` が書く Vitest の JSON 結果                        |
| `.behoove/report.json`  | 照合の結果。`diff` の入力になる                         |
| `.behoove/report.html`  | 同じ結果の静的 HTML。スクリプトも外部ファイルも使わない |

`.behoove/` は `--root` の下にできる。`.gitignore` に入れておく。

## ストーリーの状態

| 状態               | 判定                                                                              | 最初に確かめること                        |
| ------------------ | --------------------------------------------------------------------------------- | ----------------------------------------- |
| passed             | 紐づいたテストがすべて実行され、成功した                                          | —                                         |
| failed             | 紐づいたテストに失敗がある                                                        | テストと実装                              |
| skipped            | 紐づいたテストが skip / todo になっている                                         | テストの実行条件                          |
| not-run            | 紐づいたテストのファイルが、今回の結果にない                                      | Vitest に渡したフィルター・対象のパス     |
| unknown            | ファイルは結果にあるが、対応するテストが見つからない                              | テスト名、describe の階層、動的なタイトル |
| uncovered          | 紐づいたテストがない（`verifiedBy` が `vitest`）                                  | `covers()` の有無と参照の形               |
| external           | 紐づいたテストがなく、`verifiedBy` が `vitest` 以外                               | —                                         |
| deviation          | `deviation` があり、紐づいたテストがすべて期待どおり                              | 相違を直すかどうか（issue）               |
| deviation-resolved | `deviation` があり、`it.fails` の仕様テストが失敗した（仕様を満たすようになった） | deviation を外し、テストを直す            |

- 紐づいたテストが複数あるときは、unknown → failed → not-run → skipped → passed の順で、悪いほうを採る。
- `verifiedBy` が `vitest` 以外でも、テストを紐づければ通常どおり判定する。
- 同じテストに合う結果が複数あるとき（同名のテスト、`it.each` の各行）は、いちばん悪い結果を採る。

## 指標

- 紐づけ率 = テストが紐づいたストーリー / external を除いたストーリー
- 成功率 = passed / external を除いたストーリー（deviation は数えない）
- `this run: … not linked to any story` は、今回実行したテストのうち、どのストーリーにも紐づいていないものの件数。ゲートには使わない。

## ゲート

`run` と `check` は、次のどれかに当たると終了コード 1 を返す。

- 問題（下の表）を 1 つ以上報告した
- failed・unknown・deviation-resolved のストーリーがある
- `run` で、Vitest の終了コードが 0 でなかった（`check` は Vitest を実行しないので見ない）
- `--strict` のとき、uncovered・not-run・skipped のストーリーがある

`diff` は、ストーリーの削除か状態の悪化のどちらかがあると終了コード 1 を返す。`--allow-removed` を付けると、削除だけは許す。状態は次の順に悪くなるとみなす。

```
passed < deviation < external < skipped < not-run < uncovered < deviation-resolved < unknown < failed
```

passed から external への変更も悪化に数える。テストを外して検証を Vitest の外に移したように見えるため。title・deviation・verifiedBy の書き換えは「spec changed」として別に出し、ゲートには使わない。

## 報告する問題

| コード               | 内容                                                                                              | 対処                                          |
| -------------------- | ------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| unknown-story        | `covers()` の引数が、既知のストーリーに解決できない                                               | ID の打ち間違い、import の形を確かめる        |
| duplicate-id         | ストーリー ID が重複している                                                                      | グループの `id` かキーを変える                |
| covers-outside-test  | `it` / `test` の外で `covers()` を呼んでいる                                                      | テストの中に移す                              |
| dynamic-title        | テスト名が文字列でもテンプレート文字列でもない                                                    | タイトルをリテラルにする                      |
| undeclared-deviation | deviation のないストーリーを `pinsCurrent()` や `it.fails` で紐づけている                         | ストーリーに deviation を書くか、紐づけを直す |
| incomplete-deviation | deviation のあるストーリーにテストが紐づいているが、`covers()` を付けた `it.fails` のテストがない | 仕様を確かめる `it.fails` のテストを足す      |

紐づけのあるテストファイルが結果に 1 つも見つからないときは、パスの食い違いを疑う警告を出す（ゲートには使わない）。

## 照合のしくみ

テストを実行する前に、`covers()` / `pinsCurrent()` の呼び出しを TypeScript の AST から集める。skip されたテストも紐づけの対象にするため。囲んでいる `describe` / `it` のタイトルを外側から順に並べ、テストランナーの結果と、ファイルの実体のパス＋タイトルの配列で照合する。

- `it.each` / `test.for` / `describe.each` の `%s`・`$name` などと、テンプレート文字列の `${...}` は、何にでも合うものとして扱う。
- `covers` / `pinsCurrent` を別名や名前空間で import しても拾う。
- `covers()` と `pinsCurrent()` は実行時に何もしない。
- Playwright の `test.describe` は describe として扱う。`test.step` やフックの中で `covers()` を呼んでも、囲んでいるテストに紐づく。
- `it.fails`（Vitest）と `test.fail` / `describe.fail`（Playwright・e2e）は、仕様を満たさないことを期待するテストとして扱う。

### 読める結果ファイル

形式は中身から見分ける。

| ランナー       | ファイル                                                             | 状態の読み替え                                                                                                        |
| -------------- | -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Vitest         | `--reporter=json` の出力（`run` が書く `.behoove/results.json`）     | passed・failed はそのまま、それ以外は skipped                                                                         |
| Playwright     | JSON reporter の出力（`PLAYWRIGHT_JSON_OUTPUT_NAME` などで書き出す） | expected・flaky は passed、unexpected は failed、skipped は skipped。プロジェクトごとの結果は、いちばん悪いものを採る |
| e2e（e2e.com） | `.e2e/report.json`                                                   | passed・skipped はそのまま、timed-out・interrupted などは failed。ターゲットごとの結果は、いちばん悪いものを採る      |

`test.fail` が期待どおり失敗したテストは、Playwright・e2e とも passed として書き出されるので、Vitest の `it.fails` と同じように扱える。Playwright と e2e の結果は、ファイルのパスが相対で書かれている。Playwright は結果の `config.rootDir`、e2e は結果ファイルの置き場所（`.e2e/` の親）か `--root` を基準に解決する。

### 探すファイル

ファイルは `git ls-files` で探す（追跡済みのファイルと、無視されていない未追跡のファイル）。

- ストーリー: `*.test-stories.{ts,mts,cts,tsx,js,mjs,cjs}`
- テスト: `*.{test,spec,e2e}.{ts,tsx,mts,cts,js,jsx,mjs,cjs}` のうち、`covers` か `pinsCurrent` を含むもの

## 制約

- git リポジトリの中でだけ動く。
- ストーリーは `<import 名>.stories.<key>` か `<名前空間>.<export 名>.stories.<key>` の形で参照する。ストーリーファイルは相対パスで import する（パスの別名は解決しない）。
- ストーリーファイルと、そこから import するファイルでは、クラスのプロパティへのデコレーター、`accessor` キーワード、`namespace` の中の `export let` を使えない。`.jsx` のファイルは拡張子を付けて import する。
- 変数だけを渡したテスト名（`it(name, ...)`）は照合できない。
- Vitest 3・4・5、Playwright 1.66、e2e 0.26 で動作を確かめている。
