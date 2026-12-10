import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { CartItem, QuoteCoupon } from '../src/types/index.ts'
import { verifyQuoteCoupon } from '../src/services/quoteCoupon.ts'
import { applyCustomerTier, priceProducts, quoteTotal, unitPrice } from '../src/services/customerPricing.ts'

const items: CartItem[] = [
  { product: { id: '1', sku: '1', modelo: 'Tela', cor: '', qualidade: '', valor: 60, promocao: 39.9, allColumns: { '4': '59,00' } }, quantity: 2 },
  { product: { id: '2', sku: '2', modelo: 'Cabo', cor: '', qualidade: '', valor: 12.5, allColumns: { '4': '11,50' } }, quantity: 3 },
]
const coupon: QuoteCoupon = { name: 'Live', code: 'LIVE', quoteProof: 'test-only', subtotalCents: 11730, discountCents: 300, totalCents: 11430 }

test('a economia do cupom corresponde à tabela +4 para três cabos e mantém R$ 79,80 das telas em promoção', () => {
  const products = applyCustomerTier(items.map(item => item.product), 4)
  const tableTotal = quoteTotal(items.map((item, index) => ({ product: products[index], quantity: item.quantity })))
  assert.equal(Math.round(tableTotal * 100), coupon.totalCents)
  assert.doesNotThrow(() => verifyQuoteCoupon(items, coupon, 'LIVE'))
  assert.throws(() => verifyQuoteCoupon(items, { ...coupon, discountCents: 3751, totalCents: 7979 }, 'LIVE'))
})

test('recusa cupom sem benefício, orçamento só com promoção, cupom trocado e totais divergentes', () => {
  assert.throws(() => verifyQuoteCoupon([items[0]], coupon, 'LIVE'))
  assert.throws(() => verifyQuoteCoupon(items, { ...coupon, discountCents: 0 }, 'LIVE'))
  verifyQuoteCoupon([items[0]], { ...coupon, subtotalCents: 7980, totalCents: 7980, discountCents: 0 }, 'LIVE')
  assert.throws(() => verifyQuoteCoupon(items, coupon, 'OUTRO'))
  assert.throws(() => verifyQuoteCoupon(items, { ...coupon, quoteProof: '' }, 'LIVE'))
  assert.throws(() => verifyQuoteCoupon(items, { ...coupon, totalCents: 8000 }, 'LIVE'))
  assert.throws(() => verifyQuoteCoupon(items, { ...coupon, subtotalCents: 12000 }, 'LIVE'))
})

test('escolhe a melhor coluna por SKU durante o cupom e volta à conta após o vencimento', () => {
  const products = [
    { ...items[0].product, allColumns: { '2': '29', '4': '21' } },
    { ...items[1].product, allColumns: { '2': '8', '4': '9' } },
    { ...items[1].product, sku: '3', allColumns: { '2': '11', '4': '9' } },
    { ...items[1].product, sku: '4', allColumns: { '2': '14', '4': '' } },
  ]
  const prices = (active: boolean, signedIn = true) => priceProducts(products, signedIn, 2, '', {}, active ? '4' : undefined).map(unitPrice)
  assert.deepEqual(prices(true), [39.9, 8, 9, 14])
  assert.deepEqual(prices(false), [39.9, 8, 11, 14])
  assert.deepEqual(prices(true, false), [39.9, 12.5, 12.5, 12.5])
})
