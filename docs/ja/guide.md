# 使い方

ストーリーを書いてテストを紐づけ、結果を読むまでの流れ。コマンドや状態の細かい定義は [reference.md](./reference.md)、CI での使い方は [ci.md](./ci.md) を参照。

## 既存のプロジェクトに入れる

1. 新しく作る機能か、仕様がはっきりしている領域を 1 つ選ぶ。全体に一度に入れる必要はない。
2. その領域の `*.test-stories.ts` を書く。
3. 既存のテストに `covers()` を 1 行ずつ足す。テストの本体は変えない。
4. `behoove run` で照合し、uncovered のストーリーにテストを足す。

ゲートは最初から止める必要はない。はじめは `--strict` を付けずに流し、結果を読むだけにする。uncovered や not-run が気にならなくなったら `--strict` を足す。

## ストーリーを設計する

ストーリーは、テストと独立に「何を保証するか」を並べたもの。テストの件数や関数の数ではなく、振る舞いの単位で書く。

```ts
// examples/shop/shop.test-stories.ts
import { defineStories } from 'behoove'

export const checkout = defineStories({
  id: 'checkout',
  title: 'Checkout',
  refs: ['REQ-12'], // 要求 ID やチケットへの任意の参照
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
      verifiedBy: 'manual-qa', // Vitest の外で確かめる
    },
  },
})
```

### 粒度

- 1 つのストーリーは、1 文で言い切れる振る舞いにする。「〜のときは〜する」の形が書きやすい。
- 境界がある仕様は、境界そのものをストーリーに書く（「5,000 円ちょうども含む」など）。passed は「紐づいたテストがすべて通った」という意味でしかないので、ストーリーが粗いと、穴があっても passed になる。
- 書いていて意図が分からない振る舞いが出てきたら、そこが仕様を決め直す場所になる。テストに合わせて書かず、決めてから書く。

### ID

- ストーリーの ID は `<group の id>.<キー>`（例: `checkout.remoteSurcharge`）。title を変えても ID は変わらない。
- `behoove diff` は ID で前後を対応させる。キーを変えると、削除と追加として扱われる。
- グループの `id` は、リポジトリ全体で重ならないようにする（重なると duplicate-id）。

### 置き場所

ストーリーファイルは、git の管理下ならどこに置いてもよい。1 つの仕様が複数のパッケージのテストにまたがるときは、リポジトリ直下の `specs/` などにまとめるとよい。

### Vitest の外で確かめるもの

Playwright や e2e（e2e.com）のテストで確かめる項目は、そのテストに `covers()` を付けて結果を読ませればよい（下の「Playwright・e2e のテストも数える」）。Rust のテストも紐づけられる（下の「Rust のテストも数える」）。画面の見た目や手動の試験で確かめる項目は、`verifiedBy` に検証の手段（`'manual-qa'`・`'vrt'` など）を書く。テストが紐づいていなければ external として分母から外し、別に数える。実際に確かめている場所が分かっているものだけに付ける。

## テストを紐づける

テストの中で `covers()` を呼ぶ。テストの本体はそのまま。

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

- 1 つのストーリーに複数のテストを、1 つのテストに複数のストーリー（`covers(a, b)`）を紐づけられる。
- `it.each` / `test.for` / `describe.each` やテンプレート文字列のタイトルでも紐づけられる。`%s`・`$name`・`${...}` の部分は何にでも合うものとして扱い、合ったテストすべてと照合する（1 行でも失敗すれば failed）。
- `covers` を別名（`import { covers as c }`）や名前空間（`import * as o`）で import しても拾う。ストーリーも、名前つき・名前空間・default のどの形で import してもよい。

## 実行して結果を読む

```bash
behoove run              # vitest を実行して照合する
behoove run -- src/cart  # vitest に引数を渡す（ほかのストーリーは not-run になる）
behoove check            # 前回の結果で照合し直す
```

結果は端末に表で出し、`.behoove/report.json` と `.behoove/report.html` にも書き出す。

- uncovered: テストを足す。
- not-run: 今回の実行に含まれていない。部分実行なら想定どおり。
- unknown: テスト名や describe の階層が変わって、紐づけがずれている可能性が高い。
- failed: テストか実装を直す。

### Playwright・e2e のテストも数える

Playwright や e2e のテストにも、Vitest と同じように `covers()` を付けられる。結果ファイルを `--results` で渡すと、Vitest の結果と合わせて 1 つのレポートにする。

```ts
// checkout.spec.ts（Playwright）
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
npx e2e run   # .e2e/report.json を書く

behoove run --results playwright-results.json --results .e2e/report.json
```

- 単体テストで確かめる計算と、画面を通して確かめる流れを、同じストーリーの一覧で数えられる。
- e2e の `agent.act` が自己修復で通ったかどうかは、結果の状態には出ない（passed のまま）。

### Rust のテストも数える

`cargo test` で動かすテストも、同じストーリーに紐づけられる。テスト関数のすぐ上か本体の中に、ストーリーの ID を行コメントで書く。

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

- 複数の ID はカンマで区切る。1 行に収まらなければ、`// covers:` の行を分ける。
- 属性やほかのコメントの前後どちらに書いてもよい。`///` の行に書いてもよい。ただし、テスト関数との間に空行を入れない。
- `pub` や `async` と `fn` の間には書かない。rustfmt がコメントを消す。
- コメントなので、ID を打ち間違えてもコンパイルは通る。behoove が unknown-story で知らせる。

`cargo test` の出力を stderr も合わせて保存し、`--results` で渡す。behoove は cargo を起動しない。

```bash
mkdir -p .behoove
cargo test --no-fail-fast 2>&1 | tee .behoove/cargo-test.txt
behoove run --results .behoove/cargo-test.txt
```

- `Cargo.toml` がサブディレクトリにあるときは、そこで cargo を動かし、記録はリポジトリの直下に保存する: `(cd src-tauri && cargo test --no-fail-fast 2>&1) | tee .behoove/cargo-test.txt`
- どのファイルのテストかは、stderr に出る `Running …` の行で決める。stdout だけを保存した記録は読めない。
- テストを足したり名前を変えたりしたら、`cargo test` を流し直す。古い記録のままだと、そのテストは unknown になる（`behoove run` が流し直すのは Vitest だけ）。
- `cargo test shipping` のように名前で絞ると、流していないテストは not-run になる。
- `#[cfg(windows)]` のように cfg で外れたテストも not-run になる。OS ごとに保存した記録を `--results` で重ねて渡せば、まとめて照合できる。

### JSON を使う

`--json` で同じレポートを標準出力に出せる。たとえば uncovered のストーリーだけを取り出して、テストを足す作業の一覧にできる。

```bash
behoove check --json | jq '.stories[] | select(.status == "uncovered") | {id, title}'
```

## 既知の仕様相違を書く

既存のテストを紐づけていくと、仕様と違う現状の値を正解として固定しているテストが見つかることがある。その場でテストを直さず、まず相違として記録できる。直すかどうかは issue で決める。

ストーリーの title には仕様（あるべき姿）を書き、`deviation` に現状を書く。

```ts
freeShippingFromThreshold: {
  title: 'Shipping is free when the subtotal is 5,000 or more (including exactly 5,000)',
  deviation: {
    current: 'Shipping is still charged at exactly 5,000',
    issue: 'example#1',
  },
},
```

テストは 2 種類を紐づける。

```ts
// 現状を固定しているテスト（任意）
it('5,000 costs 500', () => {
  pinsCurrent(checkout.stories.freeShippingFromThreshold)
  expect(shippingFee(cart(5000))).toBe(500)
})

// 仕様のテスト（必須）。仕様を満たさない間は失敗するのが正しいので it.fails で書く
it.fails('spec: 5,000 is free', () => {
  covers(checkout.stories.freeShippingFromThreshold)
  expect(shippingFee(cart(5000))).toBe(0)
})
```

- いまの状態は deviation。ゲートは止めず、成功率にも数えない。
- 実装を仕様どおりに直すと、`it.fails` のテストが失敗に変わり、状態は deviation-resolved になってゲートが止まる。deviation を消し、`it.fails` を `it` に変え、`pinsCurrent()` のテストを直すか消す。
- `covers()` を付けた `it.fails` のテストがないと、直ったときに気づけない。テストが紐づいているのにこれがなければ incomplete-deviation を報告する。
- deviation と関係のない境界（4,999 は 500、など）は、ふつうの `it` に `covers()` を付けて紐づけてよい。

動く例は [examples/shop](../../examples/shop) にある。

Rust では、現状を固定しているテストに `// pinsCurrent:` を、仕様のテストに `#[should_panic]` を付ける。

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

`#[should_panic]` を `it.fails` と同じに扱うのは、deviation のあるストーリーに紐づけたときだけ。ほかのストーリーでは、panic することを確かめるふつうのテストとして数える。
