# はじめに

behoove は Vitest 向けの仕様カバレッジツールだ。コードがどう振る舞うべきか（ストーリー）を先に宣言し、テストを紐づけて、どれが検証できているかを調べる。実行されたコードを測るコードカバレッジと違い、宣言した振る舞いを基準に数えるため、テストのないストーリーも uncovered として集計に残る。

> **実験段階:** Vitest 3・4・5 に対応しており、Node.js 20.16 以上が必要だ（24 で確認済み）。

## インストール

```bash
pnpm add -D behoove
```

プロジェクトに `vitest` が導入されており、git リポジトリ内にある必要がある。

## ストーリーを宣言する

`*.test-stories.ts` をリポジトリの好きな場所に置いて、ストーリーを書く。

```ts
// examples/shop/shop.test-stories.ts から抜粋
import { defineStories } from 'behoove'

export const checkout = defineStories({
  id: 'checkout',
  title: 'Checkout',
  refs: ['REQ-12'], // 要求 ID やチケットへの任意の参照
  stories: {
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

## `covers()` で紐づける

テストの中で `covers()` を呼ぶ。テスト本体は変えなくてよい。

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

## 実行する

```bash
pnpm exec behoove run
```

Vitest を実行し、ストーリーと照合する。結果は端末に出力し、`.behoove/report.json` と `.behoove/report.html` にも書き出す。`.behoove/` は `.gitignore` に入れておく。

[examples/shop](../../examples/shop) 全体を実行すると、次のように出力される。

```
Checkout  [REQ-12]
  ✅ passed      The subtotal is the sum of unit price × quantity
      passed   examples/shop/shop.test.ts:13  subtotal > sums two items
  🔶 deviation  Shipping is free when the subtotal is 5,000 or more (including exactly 5,000)
      current: Shipping is still charged at exactly 5,000 (example#1)
      passed   examples/shop/shop.test.ts:28  shippingFee > 4,999 costs 500
      passed   [current] examples/shop/shop.test.ts:33  shippingFee > 5,000 costs 500
      passed   [spec, unmet] examples/shop/shop.test.ts:38  shippingFee > spec: 5,000 is free
      passed   examples/shop/shop.test.ts:43  shippingFee > 5,001 is free
  ✅ passed      Shipping to remote islands costs 1,500
      passed   examples/shop/shop.test.ts:48  shippingFee > remote islands cost 1,500
  ✅ passed      Only whole-number quantities from 1 to 99 are accepted
      passed   examples/shop/shop.test.ts:65  isValidQuantity > accepts only whole numbers from 1 to 99
  ⬜ uncovered   An empty cart cannot proceed to checkout
  ↗  external   The receipt shows a breakdown per tax rate (manual-qa)

stories 6 / passed 3 / uncovered 1 / deviation 1 / external 1
linked 4/5 (80%)  passed 3/5 (60%) (excluding external)
this run: 1 files / 12 tests, 5 not linked to any story

gate: OK
```

## 結果の読み方

- **passed** は、紐づいたテストがすべて実行されて通ったことを示す。ストーリーの粒度やアサーションの強さは判定しないため、レビューで確認する。
- **uncovered**（紐づくテストがない）、**not-run**（今回の実行に含まれていない）、**unknown**（紐づいたテストが結果に見つからない）は区別して表示される。部分実行やテスト名の変更で誤って成功扱いになることはない。
- **deviation** は仕様と異なる現状を記録したストーリー、**external** は Vitest の外で確かめるストーリーを表す。
- ゲートは、failed・unknown・deviation-resolved のストーリーがあるとき、問題が報告されたとき、または Vitest が失敗したときに終了コード 1 を返す。`--strict` を付けると、uncovered・not-run・skipped でも止まる。

すべての状態と問題のコードは[リファレンス](./reference.md#ストーリーの状態)にある。

## 次に読むもの

- [使い方](./guide.md): ストーリーの設計、テストの紐づけ、既知の仕様相違の書き方
- [リファレンス](./reference.md): コマンド、オプション、状態、ゲート、照合のしくみ
- [CI で使う](./ci.md): GitHub Actions の例と、ベースブランチとの比較
