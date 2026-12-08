import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isCatalogProductActive, parseCatalogCsv } from '../src/services/sheetService.ts'
import { orderQuantity } from '../src/services/catalogStock.ts'
import { priceProducts, quoteSavings, quoteTotal } from '../src/services/customerPricing.ts'

const header = 'SKU,MODELO,COR,QUALIDADE,,,Ativo,,1,2,3,4'
const source = [header,
  'REG,IP-REG,PRETO,ORI,"R$ 15,00",0,S,,11,12,13,14',
  'PROMO,IP-PROMO,PRETO,ORI,"R$ 25,00",0,S,"R$ 24,50",21,22,23,24',
  'BASE,IP-BASE,PRETO,ORI,"R$ 64,50",0,S,,,,,',
  'SEM,IP-SEM,PRETO,ORI,,0,S,,1,2,3,4',
].join('\n')

test('exportação real omite E e H: preço padrão e promoção vêm dessas posições', () => {
  const products = parseCatalogCsv(source)
  assert.deepEqual(products.map(({ sku, valor, promocao }) => [sku, valor, promocao]), [
    ['REG', 15, undefined], ['PROMO', 25, 24.5], ['BASE', 64.5, undefined],
  ])
})

test('carrinho misto +4 economiza só R$ 1 por unidade elegível', () => {
  const products = parseCatalogCsv(source)
  const [regular, promo, standard] = priceProducts(products, true, 4, 'VIP', { vip: '1' })
  const cart = [{ product: regular, quantity: 3 }, { product: promo, quantity: 2 }, { product: standard, quantity: 1 }]
  assert.equal(quoteTotal(cart), 155.5)
  assert.deepEqual(quoteSavings(cart, products), { standardTotal: 158.5, savings: 3 })
})

test('um carrinho que só tem promoção não atribui economia à tabela do cliente', () => {
  const products = parseCatalogCsv(source)
  const promo = priceProducts(products, true, 1, '', {})[1]
  assert.deepEqual(quoteSavings([{ product: promo, quantity: 3 }], products), { standardTotal: 73.5, savings: 0 })
})

test('decimal com ponto e moeda brasileira chegam com o valor correto e texto inválido não vira preço', () => {
  const [product] = parseCatalogCsv([header,
    'FORMATO,IP-TEST,PRETO,ORI,R$ 99.90,0,S,"R$ 78,50",11,12,13,14',
    'INVALIDO,IP-TEST,PRETO,ORI,"12 a consultar",0,S,,1,2,3,4',
  ].join('\n'))
  assert.equal(product.valor, 99.90)
  assert.equal(product.promocao, 78.50)
  assert.equal(parseCatalogCsv([header, 'INVALIDO,IP-TEST,PRETO,ORI,"12 a consultar",0,S,,1,2,3,4'].join('\n')).length, 0)
})

test('estoque real: status ativo não vende um item zerado e DOC exige múltiplos de cinco', () => {
  const products = parseCatalogCsv([header,
    'ZERADO,IP-ZERO,PRETO,ORI,15,0,S,,11,12,13,14',
    'INATIVO,IP-INATIVO,PRETO,ORI,15,18,N,,11,12,13,14',
    'ULTIMO,IP-ULTIMO,PRETO,ORI,15,1,Últimas Unidades,,11,12,13,14',
    'DOC-SEMLote,DOC DE CARGA IP-1,PRETO,ORI,15,4,S,,11,12,13,14',
    'DOC-LOTE,DOC DE CARGA IP-2,PRETO,ORI,15,9,S,,11,12,13,14',
  ].join('\n'))
  assert.deepEqual(products.filter(isCatalogProductActive).map(p => p.sku), ['ULTIMO', 'DOC-LOTE'])
})

test('quantidade disponível é respeitada sem quebrar a regra do DOC em lotes de cinco', () => {
  const [doc, tela] = parseCatalogCsv([header,
    'DOC,DOC DE CARGA IP-2,PRETO,ORI,15,9,S,,11,12,13,14',
    'TELA,IP-2,PRETO,ORI,15,2,S,,11,12,13,14',
  ].join('\n'))
  assert.equal(orderQuantity(doc, 1), 5)
  assert.equal(orderQuantity(doc, 10), 5)
  assert.equal(orderQuantity(doc, 0), 0)
  assert.equal(orderQuantity(tela, 5), 2)
})
