import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { CartItem, QuoteCoupon } from '../src/types/index.ts'
import { verifyQuoteCoupon } from '../src/services/quoteCoupon.ts'

const items: CartItem[] = [
  { product: { id: '1', sku: '1', modelo: 'Tela', cor: '', qualidade: '', valor: 60, promocao: 39.9 }, quantity: 2 },
  { product: { id: '2', sku: '2', modelo: 'Cabo', cor: '', qualidade: '', valor: 12.5 }, quantity: 3 },
]
const coupon: QuoteCoupon = { name: 'Live', code: 'LIVE', quoteProof: 'test-only', subtotalCents: 11730, discountCents: 3750, totalCents: 7980 }

test('aceita apenas o desconto sobre as três peças fora da promoção e mantém R$ 79,80 das telas', () => {
  assert.doesNotThrow(() => verifyQuoteCoupon(items, coupon, 'LIVE'))
  assert.throws(() => verifyQuoteCoupon(items, { ...coupon, discountCents: 3751, totalCents: 7979 }, 'LIVE'))
})

test('recusa cupom sem benefício, orçamento só com promoção, cupom trocado e totais divergentes', () => {
  assert.throws(() => verifyQuoteCoupon([items[0]], coupon, 'LIVE'), /promoção/)
  assert.throws(() => verifyQuoteCoupon(items, { ...coupon, discountCents: 0 }, 'LIVE'), /não gera desconto/)
  assert.throws(() => verifyQuoteCoupon(items, coupon, 'OUTRO'))
  assert.throws(() => verifyQuoteCoupon(items, { ...coupon, quoteProof: '' }, 'LIVE'))
  assert.throws(() => verifyQuoteCoupon(items, { ...coupon, totalCents: 8000 }, 'LIVE'))
  assert.throws(() => verifyQuoteCoupon(items, { ...coupon, subtotalCents: 12000 }, 'LIVE'))
})
