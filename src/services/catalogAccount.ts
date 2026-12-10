import { catalogAuth, catalogPasswordRequest } from '@/integrations/supabase/client'
import type { CouponColumn, SpecialPriceColumn } from './customerPricing'
import type { Tables } from '@/integrations/supabase/types'
import type { CartItem, QuoteCoupon, QuoteData } from '../types'

export interface ActiveCoupon { code: string; name: string; column: CouponColumn; endsAt: string }
export type CatalogProfile = Pick<Tables<'catalog_customers'>, 'id' | 'full_name' | 'email' | 'phone' | 'price_tier' | 'customer_code'> & {
  price_column?: SpecialPriceColumn | null
  pricing_source?: 'manual' | 'loyalty' | 'default'
  orders_available?: boolean
  account_version?: string
  active_coupon?: ActiveCoupon | null
  server_now?: string
}

export interface CatalogOrder {
  number: string
  date: string
  totalCents: number
  itemCount: number
  items?: {
    description: string
    sku: string | null
    quantity: number
    unitPriceCents: number
    lineTotalCents: number
  }[]
}

class CatalogAccountError extends Error {
  constructor(readonly status: number, message: string) {
    super(message)
  }
}

async function requestAccount<T>(path: 'profile' | 'orders', token: string, signal: AbortSignal): Promise<T> {
  const response = await fetch('/api/catalog-account/' + path, {
    headers: { Authorization: 'Bearer ' + token }, cache: 'no-store', signal,
  })
  const data = await response.json().catch(() => null)
  if (!response.ok || !data) {
    throw new CatalogAccountError(response.status, typeof data?.message === 'string'
      ? data.message : 'Não foi possível consultar sua conta.')
  }
  return data as T
}

async function tokenFor(accountId: string) {
  const { data: { session } } = await catalogAuth.auth.getSession()
  if (!session || session.user.id !== accountId) throw new Error('Entre na sua conta novamente.')
  return session.access_token
}

export async function getCatalogProfile(accountId: string, signal: AbortSignal, allowFallback = true): Promise<CatalogProfile> {
  const token = await tokenFor(accountId)
  try {
    const profile = await requestAccount<CatalogProfile>('profile', token, signal)
    if (profile.id !== accountId) throw new CatalogAccountError(403, 'Esta sessão não corresponde à conta.')
    return profile
  } catch (error) {
    if (!allowFallback || signal.aborted || (error instanceof CatalogAccountError && [401, 403, 409].includes(error.status))) throw error
    const legacy = await catalogPasswordRequest<CatalogProfile>({ action: 'profile' }, { token, signal })
    if (legacy.id !== accountId) throw new Error('Esta sessão não corresponde à conta.')
    return legacy
  }
}

export async function getCatalogOrders(accountId: string, signal: AbortSignal) {
  const token = await tokenFor(accountId)
  return requestAccount<{ orders: CatalogOrder[] }>('orders', token, signal)
}

export type CouponCatalog = 'telas' | 'baterias'
export interface AvailableCoupon { code: string; name: string; endsAt: string }

async function couponRequest<T>(accountId: string, action: 'available' | 'preview' | 'use' | 'select' | 'clear', body?: object): Promise<T> {
  const token = await tokenFor(accountId)
  const response = await fetch('/api/catalog-account/coupons/' + action, {
    method: body ? 'POST' : 'GET', cache: 'no-store', signal: AbortSignal.timeout(20_000),
    headers: { Authorization: 'Bearer ' + token, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  }).catch(() => { throw new Error('Confira a conexão e tente consultar o cupom novamente.') })
  const data = await response.json().catch(() => null)
  if (!response.ok || !data) throw new Error(data?.message || 'Não foi possível consultar o cupom. Tente novamente.')
  return data as T
}

export function availableCoupons(accountId: string) {
  return couponRequest<{ coupons: AvailableCoupon[]; serverNow?: string }>(accountId, 'available')
}

export function changeAccountCoupon(accountId: string, action: 'select' | 'clear', code: string) {
  return couponRequest<{ coupon: ActiveCoupon | null; serverNow: string }>(accountId, action, { code })
}

function couponCart(catalog: CouponCatalog, code: string, items: CartItem[]) {
  return { catalog, code, items: items.map(({ product, quantity }) => ({ sku: product.sku, quantity })) }
}

export function previewCoupon(accountId: string, catalog: CouponCatalog, code: string, items: CartItem[]) {
  return couponRequest<QuoteCoupon>(accountId, 'preview', couponCart(catalog, code, items))
}

export function recordCouponUse(accountId: string, catalog: CouponCatalog, quote: QuoteData, coupon: QuoteCoupon, shareRequested = false) {
  return couponRequest<QuoteCoupon & { useId: string }>(accountId, 'use', {
    ...couponCart(catalog, coupon.code, quote.items), quoteId: quote.id, quoteNumber: quote.number,
    ...(shareRequested ? { shareRequested } : {}), expectedDiscountCents: coupon.discountCents, expectedTotalCents: coupon.totalCents,
  })
}
