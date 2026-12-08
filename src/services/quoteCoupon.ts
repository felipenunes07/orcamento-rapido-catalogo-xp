import type { CartItem, QuoteCoupon } from '../types'
import { quoteTotal, unitPrice } from './customerPricing.ts'

export function verifyQuoteCoupon(items: CartItem[], coupon: QuoteCoupon, expectedCode: string) {
  const subtotal = Math.round(quoteTotal(items) * 100)
  const eligible = items.reduce((sum, { product, quantity }) =>
    product.promocao && product.promocao > 0 ? sum : sum + Math.round(unitPrice(product) * 100) * quantity, 0)
  if (!eligible || coupon.discountCents === 0) {
    throw new Error('Este cupom não gera desconto neste orçamento. Peças em promoção mantêm o preço anunciado.')
  }
  if (coupon.code !== expectedCode || typeof coupon.quoteProof !== 'string' || !coupon.quoteProof ||
      coupon.subtotalCents !== subtotal ||
      !Number.isSafeInteger(coupon.discountCents) || coupon.discountCents <= 0 ||
      coupon.discountCents > eligible || coupon.totalCents !== subtotal - coupon.discountCents) {
    throw new Error('Os preços mudaram. Atualize o orçamento antes de aplicar o cupom.')
  }
}
