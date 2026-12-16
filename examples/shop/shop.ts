export type Region = 'mainland' | 'remote'

export type Cart = {
  items: { price: number; quantity: number }[]
  region: Region
}

export const FREE_SHIPPING_THRESHOLD = 5000

export const subtotal = (cart: Cart): number =>
  cart.items.reduce((sum, item) => sum + item.price * item.quantity, 0)

// A known deviation for the example: the spec says free from 5,000, but exactly 5,000 is excluded
export const shippingFee = (cart: Cart): number => {
  if (subtotal(cart) > FREE_SHIPPING_THRESHOLD) return 0
  return cart.region === 'remote' ? 1500 : 500
}

export const isValidQuantity = (quantity: number): boolean =>
  Number.isInteger(quantity) && quantity >= 1 && quantity <= 99
