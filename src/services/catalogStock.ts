import type { Product } from '../types'

export function orderStep(product: Product): number {
  return product.modelo.toUpperCase().includes('DOC DE CARGA') ? 5 : 1
}

export function availableQuantity(product: Product): number {
  const status = product.ativo?.normalize('NFD').replace(/\p{Diacritic}/gu, '').trim().toLowerCase().replace(/\s+/g, ' ')
  const stock = product.estoque ?? 0
  if ((status !== 's' && status !== 'ultimas unidades') || !Number.isSafeInteger(stock) || stock <= 0) return 0
  const step = orderStep(product)
  return Math.floor(stock / step) * step
}

export function isCatalogProductActive(product: Product): boolean {
  return availableQuantity(product) > 0
}

export function orderQuantity(product: Product, requested: number): number {
  if (!Number.isFinite(requested) || requested <= 0) return 0
  const step = orderStep(product)
  return Math.min(Math.ceil(requested / step) * step, availableQuantity(product))
}
