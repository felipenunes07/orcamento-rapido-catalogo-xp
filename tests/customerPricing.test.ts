import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyCustomerTier, priceProducts, normalizePhone, effectiveTier, quoteTotal } from '../src/services/customerPricing.ts'

const products = [{ id: 'a', sku: '1', modelo: 'Tela', cor: 'Preto', qualidade: 'ORI', valor: 15,
  allColumns: { '1': 'R$ 11,00', '2': 'R$ 12,00', '3': 'R$ 13,00', '4': 'R$ 14,00' } },
{ id: 'b', sku: '2', modelo: 'Bateria', cor: '-', qualidade: 'BATERIA', valor: 61, allColumns: { '1': '', '4': '' } }]

test('visitantes e novos cadastros usam mais 5 e conservam preços originais', () => {
  assert.equal(effectiveTier(false, 1), 5)
  assert.equal(effectiveTier(true), 5)
  assert.equal(applyCustomerTier(products, 5), products)
})
test('todas as tabelas do CRM usam a coluna exata e não alteram o catálogo base', () => {
  for (const tier of [1, 2, 3, 4] as const) {
    const result = applyCustomerTier(products, tier)
    assert.equal(result[0].valor, 10 + tier)
    assert.equal(result[1].valor, 61)
  }
  assert.equal(products[0].valor, 15)
})
test('a tabela do CRM tem prioridade sobre código salvo e sair restaura o padrão', () => {
  assert.equal(priceProducts(products, true, 4, 'VIP', { vip: '1' })[0].valor, 14)
  assert.equal(priceProducts(products, true, 5, 'VIP', { vip: '1' })[0].valor, 15)
  assert.equal(priceProducts(products, false, 5, '', { vip: '1' })[0].valor, 15)
  assert.equal(priceProducts(products, false, 5, 'VIP', { vip: '1' })[0].valor, 11)
})
test('colunas vazias, inválidas ou zeradas mantêm o preço normal', () => {
  for (const value of ['', 'texto', '0', '-1']) {
    assert.equal(applyCustomerTier([{ ...products[0], allColumns: { '1': value } }], 1)[0].valor, 15)
  }
})
test('telefone brasileiro aceita DDD e país sem duplicar +55', () => {
  assert.equal(normalizePhone('(11) 99999-9999'), '+5511999999999')
  assert.equal(normalizePhone('+55 11 99999-9999'), '+5511999999999')
  assert.equal(normalizePhone('(55) 99999-9999'), '+5555999999999')
  assert.throws(() => normalizePhone('1234'))
})

test('a tabela do CRM nunca reduz o preço de uma peça em promoção', () => {
  const onSale = { ...products[0], promocao: 13 }
  assert.deepEqual(applyCustomerTier([onSale], 1), [onSale])
})

test('o preço promocional prevalece até quando o +5 base ou o código resulta em valor inferior', () => {
  const promo = { ...products[0], valor: 12, promocao: 13 }
  for (const visible of [priceProducts([promo], true, 1, '', {}), priceProducts([promo], false, 5, 'VIP', { vip: '1' })]) {
    assert.equal(quoteTotal([{ product: visible[0], quantity: 2 }]), 26)
  }
})

test('código legado com coluna percentual vazia não inventa um preço', () => {
  const battery = { ...products[1], allColumns: { '5%': '' } }
  const [quoted] = priceProducts([battery], false, 5, 'VIP', { vip: '5%' })
  assert.equal(quoted.valor, 61)
})

test('colunas especiais usam o preço escrito, preservam promoções e voltam ao padrão se a célula estiver vazia', () => {
  const columns = { '0': '20', '-1': '19', '-2': '18', '3%': '22,31', '5%': '21,85' }
  const base = { ...products[0], valor: 25, allColumns: columns }
  for (const [ref, expected] of [['0', 20], ['-1', 19], ['-2', 18], ['3%', 22.31], ['5%', 21.85]] as const) {
    const [regular, sale, blank] = priceProducts([base, { ...base, promocao: 23 }, { ...base, allColumns: {} }], true, ref, '', {})
    assert.equal(regular.valor, expected)
    assert.equal(quoteTotal([{ product: sale, quantity: 1 }]), 23)
    assert.equal(blank.valor, 25)
    assert.equal(priceProducts([base], false, ref, '', {})[0].valor, 25)
  }
})
