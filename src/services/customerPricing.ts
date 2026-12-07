import type { Product } from '../types'

export type PriceTier = 1 | 2 | 3 | 4 | 5

// A planilha usa os cabeçalhos 1..4; mais 5 é o preço normal do catálogo.
export function applyCustomerTier(products: Product[], tier: PriceTier): Product[] {
  if (tier === 5) return products
  return products.map(product => {
    const columns = product.allColumns || {}
    const header = Object.keys(columns).find(key =>
      key.trim().toLowerCase().replace(/\s+/g, '') === String(tier) ||
      key.trim().toLowerCase().replace(/\s+/g, '') === `mais${tier}`)
    const cell = header ? columns[header] : ''
    const value = cell ? Number(cell.replace(/R\$/gi, '').replace(/\s/g, '').replace(/\./g, '').replace(',', '.')) : NaN
    // Baterias e produtos sem coluna diferenciada conservam o preço normal.
    if (!Number.isFinite(value) || value <= 0) return product
    return { ...product, valor: value }
  })
}

export function effectiveTier(authenticated: boolean, tier?: PriceTier): PriceTier {
  return authenticated ? tier || 5 : 5
}

export function applyPriceReference(products: Product[], ref?: string): Product[] {
  if (!ref) return products
  const normalize = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim()
  const percent = ref.match(/^\s*(-?\d+(?:[.,]\d+)?)\s*%\s*$/)
  return products.map(product => {
    const columns = product.allColumns || {}
    const headers = Object.keys(columns)
    const prices = headers.filter(h => /valor|preco/.test(normalize(h)))
    const exact = headers.find(h => normalize(h) === normalize(ref))
    const index = /^-?\d+$/.test(ref) ? Number(ref) : NaN
    const header = exact || (Number.isInteger(index) ? prices[index < 0 ? prices.length + index : index] :
      headers.find(h => normalize(h).includes(normalize(ref))))
    const parse = (cell?: string) => cell?.trim() ? Number(cell.replace(/R\$/gi, '').replace(/\s/g, '').replace(/\./g, '').replace(',', '.')) : NaN
    let value = header ? parse(columns[header]) : NaN
    if (!Number.isFinite(value) && percent) {
      const base = prices[0] ? parse(columns[prices[0]]) : product.valor
      value = Math.round(base * (1 - Number(percent[1].replace(',', '.')) / 100) * 100) / 100
    }
    return Number.isFinite(value) && value > 0 ? { ...product, valor: value } : product
  })
}

export function priceProducts(products: Product[], authenticated: boolean, tier: PriceTier, code: string, mapping: Record<string, string>) {
  if (authenticated) return applyCustomerTier(products, tier)
  const key = code.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim()
  return applyPriceReference(products, mapping[key])
}

export function normalizePhone(value: string): string {
  const digits = value.replace(/\D/g, '')
  const national = digits.startsWith('55') && digits.length > 11 ? digits.slice(2) : digits
  if (!/^\d{10,11}$/.test(national)) throw new Error('Informe o telefone com DDD, por exemplo (11) 99999-9999.')
  return `+55${national}`
}
