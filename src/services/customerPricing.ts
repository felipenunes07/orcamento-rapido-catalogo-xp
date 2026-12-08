import type { CartItem, Product } from '../types'

export type SpecialPriceColumn = '0' | '-1' | '-2' | '5%' | '3%'
export type PriceTier = 1 | 2 | 3 | 4 | 5 | SpecialPriceColumn
export type CouponColumn = '1' | '2' | '3' | '4' | SpecialPriceColumn

export function parseSheetPrice(cell?: string): number | null {
  const value = cell?.trim().replace(/^R\$\s*/i, '')
  if (!value) return null
  if (/^\d+(?:\.\d{1,2})?$/.test(value)) return Number(value)
  if (/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/.test(value)) {
    return Number(value.replace(/\./g, '').replace(',', '.'))
  }
  return null
}

// O CRM seleciona uma coluna da planilha. +5 usa o preço base.
export function applyCustomerTier(products: Product[], tier: PriceTier | CouponColumn): Product[] {
  if (tier === 5) return products
  return products.map(product => {
    if (product.promocao && product.promocao > 0) return product
    const columns = product.allColumns || {}
    const header = Object.keys(columns).find(key =>
      key.trim().toLowerCase().replace(/\s+/g, '') === String(tier) ||
      key.trim().toLowerCase().replace(/\s+/g, '') === `mais${tier}`)
    const cell = header ? columns[header] : ''
    const value = parseSheetPrice(cell)
    // Baterias e produtos sem coluna diferenciada conservam o preço normal.
    if (value === null || value <= 0) return product
    return { ...product, valor: value }
  })
}

export function effectiveTier(authenticated: boolean, tier?: PriceTier): PriceTier {
  return authenticated ? tier ?? 5 : 5
}

export function applyPriceReference(products: Product[], ref?: string): Product[] {
  if (!ref) return products
  const normalize = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim()
  const percent = ref.match(/^\s*(-?\d+(?:[.,]\d+)?)\s*%\s*$/)
  return products.map(product => {
    if (product.promocao && product.promocao > 0) return product
    const columns = product.allColumns || {}
    const headers = Object.keys(columns)
    const prices = headers.filter(h => /valor|preco/.test(normalize(h)))
    const exact = headers.find(h => normalize(h) === normalize(ref))
    const index = /^-?\d+$/.test(ref) ? Number(ref) : NaN
    const header = exact || (Number.isInteger(index) ? prices[index < 0 ? prices.length + index : index] :
      headers.find(h => normalize(h).includes(normalize(ref))))
    let value = header ? parseSheetPrice(columns[header]) : null
    if (!header && percent && prices[0]) {
      const base = parseSheetPrice(columns[prices[0]])
      if (base !== null) value = Math.round(base * (1 - Number(percent[1].replace(',', '.')) / 100) * 100) / 100
    }
    return value !== null && value > 0 ? { ...product, valor: value } : product
  })
}

export function priceProducts(products: Product[], authenticated: boolean, tier: PriceTier, code: string, mapping: Record<string, string>, couponColumn?: CouponColumn) {
  if (authenticated) {
    const regular = applyCustomerTier(products, tier)
    if (!couponColumn) return regular
    const campaign = applyCustomerTier(regular, couponColumn)
    return regular.map((product, i) => unitPrice(campaign[i]) < unitPrice(product) ? campaign[i] : product)
  }
  const key = code.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim()
  return applyPriceReference(products, mapping[key])
}

export function unitPrice(product: Product): number {
  return product.promocao && product.promocao > 0 ? product.promocao : product.valor
}

export function quoteTotal(items: CartItem[]): number {
  const totalCents = items.reduce((sum, { product, quantity }) => {
    return sum + Math.round(unitPrice(product) * 100) * quantity
  }, 0)
  return totalCents / 100
}

export function quoteSavings(items: CartItem[], standardProducts: Product[]) {
  const bySku = new Map(standardProducts.map(product => [product.sku, product]))
  const standardItems = items.flatMap(item => {
    const product = bySku.get(item.product.sku)
    return product ? [{ ...item, product }] : []
  })
  if (standardItems.length !== items.length) return null
  const standardTotal = quoteTotal(standardItems)
  const savings = Math.max(0, Math.round((standardTotal - quoteTotal(items)) * 100) / 100)
  return { standardTotal, savings }
}

export function normalizePhone(value: string): string {
  const digits = value.replace(/\D/g, '')
  const national = digits.startsWith('55') && digits.length > 11 ? digits.slice(2) : digits
  if (!/^\d{10,11}$/.test(national)) throw new Error('Informe o telefone com DDD, por exemplo (11) 99999-9999.')
  return `+55${national}`
}
