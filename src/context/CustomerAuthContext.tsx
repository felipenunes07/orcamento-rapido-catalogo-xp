import { createContext, useContext, useEffect, useRef, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import { catalogAuth, hasSavedCatalogSession } from '@/integrations/supabase/client'
import { effectiveTier } from '@/services/customerPricing'
import { changeAccountCoupon, getCatalogProfile, type ActiveCoupon, type CatalogProfile } from '@/services/catalogAccount'

export const customerAccountsEnabled = import.meta.env.VITE_CATALOG_ACCOUNTS_ENABLED === 'true'
const syncKey = 'xp-catalog-coupon-refresh'

function timedProfile(data: CatalogProfile, requestStarted: number) {
  const remaining = Date.parse(data.active_coupon?.endsAt ?? '') - Date.parse(data.server_now ?? '')
  const couponDeadline = Number.isFinite(remaining) ? requestStarted + remaining : 0
  return { ...data, active_coupon: couponDeadline > Date.now() ? data.active_coupon ?? null : null, couponDeadline }
}

const CustomerAuthContext = createContext<{
  user: User | null
  profile: CatalogProfile | null
  loading: boolean
  profileError: string
  tier: ReturnType<typeof effectiveTier>
  signOut: () => Promise<void>
  activeCoupon: ActiveCoupon | null
  couponDeadline: number
  couponBusy: boolean
  changeCoupon: (action: 'select' | 'clear', code: string) => Promise<void>
  checkAccountPricing: () => Promise<{ tier: ReturnType<typeof effectiveTier>; coupon: ActiveCoupon | null }>
} | null>(null)

export function CustomerAuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [profile, setProfile] = useState<ReturnType<typeof timedProfile> | null>(null)
  const [couponBusy, setCouponBusy] = useState(false)
  const couponMutation = useRef(false)
  const pricingRequest = useRef(0)
  const [loading, setLoading] = useState(customerAccountsEnabled)
  const [profileError, setProfileError] = useState('')

  useEffect(() => {
    if (!customerAccountsEnabled) return
    let mounted = true
    const { data: { subscription } } = catalogAuth.auth.onAuthStateChange((event, session) => {
      if (!mounted) return
      setUser(session?.user.role === 'catalog_customer' ? session.user : null)
      setLoading(event === 'INITIAL_SESSION' && !session && hasSavedCatalogSession())
    })
    const restore = async () => {
      try {
        const { data, error } = await catalogAuth.auth.getSession()
        if (!mounted) return
        if (!error) setUser(data.session?.user.role === 'catalog_customer' ? data.session.user : null)
        setLoading(Boolean(error) && hasSavedCatalogSession())
      } catch {
        if (mounted) setLoading(hasSavedCatalogSession())
      }
    }
    void restore()
    window.addEventListener('online', restore)
    return () => { mounted = false; window.removeEventListener('online', restore); subscription.unsubscribe() }
  }, [])

  // Cada troca de conta descarta a tabela anterior. Nunca guardar autorização no localStorage.
  useEffect(() => {
    setProfile(null)
    setProfileError('')
    if (!user) return
    let active = true
    let request: AbortController | undefined
    const refresh = async () => {
      if (request) return
      const version = ++pricingRequest.current
      const started = Date.now()
      const controller = new AbortController()
      request = controller
      const timeout = window.setTimeout(() => controller.abort(), 8_000)
      const data = await getCatalogProfile(user.id, controller.signal).catch(() => null)
      window.clearTimeout(timeout)
      request = undefined
      if (!active || version !== pricingRequest.current) return
      if (!data) {
        setProfile(null)
        setProfileError('Não foi possível carregar os preços da sua conta. Você está vendo os preços padrão.')
      } else { setProfile(timedProfile(data, started)); setProfileError('') }
    }
    void refresh()
    const interval = window.setInterval(() => void refresh(), 30_000)
    const visible = () => { if (!document.hidden) void refresh() }
    const storage = (event: StorageEvent) => { if (event.key === syncKey) void refresh() }
    document.addEventListener('visibilitychange', visible)
    window.addEventListener('storage', storage)
    window.addEventListener('focus', refresh)
    return () => {
      active = false; request?.abort(); clearInterval(interval)
      window.removeEventListener('focus', refresh); window.removeEventListener('storage', storage)
      document.removeEventListener('visibilitychange', visible)
    }
  }, [user?.id])

  const signOut = async () => {
    const { error } = await catalogAuth.auth.signOut({ scope: 'local' })
    if (error) throw error
    setUser(null); setProfile(null)
    localStorage.removeItem('appliedCode')
  }
  useEffect(() => {
    if (!profile?.active_coupon) return
    let timer: number
    const checkExpiry = () => {
      window.clearTimeout(timer)
      const remaining = profile.couponDeadline - Date.now()
      if (remaining > 0) timer = window.setTimeout(checkExpiry, Math.min(remaining, 2_147_000_000))
      else setProfile(current => current === profile ? { ...current, active_coupon: null } : current)
    }
    checkExpiry()
    document.addEventListener('visibilitychange', checkExpiry)
    return () => { window.clearTimeout(timer); document.removeEventListener('visibilitychange', checkExpiry) }
  }, [profile])

  const checkAccountPricing = async () => {
    if (!user) return { tier: effectiveTier(false), coupon: null }
    const version = ++pricingRequest.current
    const started = Date.now()
    const data = timedProfile(await getCatalogProfile(user.id, AbortSignal.timeout(8_000), false), started)
    const { data: { session } } = await catalogAuth.auth.getSession()
    if (session?.user.id !== user.id) throw new Error('A sessão mudou. Confira os preços e tente novamente.')
    if (version === pricingRequest.current) {
      setProfile(data)
      setProfileError('')
    }
    return { tier: effectiveTier(true, data.price_column ?? data.price_tier), coupon: data.active_coupon }
  }
  const changeCoupon = async (action: 'select' | 'clear', code: string) => {
    if (!user || couponMutation.current) throw new Error('Aguarde a confirmação do cupom.')
    couponMutation.current = true
    setCouponBusy(true)
    try {
      const started = Date.now()
      const result = await changeAccountCoupon(user.id, action, code)
      ++pricingRequest.current
      setProfile(previous => previous?.id === user.id
        ? timedProfile({ ...previous, active_coupon: result.coupon, server_now: result.serverNow }, started) : previous)
      if (!profile || profile.id !== user.id) await checkAccountPricing()
      try { localStorage.setItem(syncKey, crypto.randomUUID()) } catch { /* A próxima consulta também sincroniza. */ }
    } finally { couponMutation.current = false; setCouponBusy(false) }
  }
  const ownProfile = profile?.id === user?.id ? profile : null
  const activeCoupon = ownProfile && ownProfile.couponDeadline > Date.now() ? ownProfile.active_coupon : null
  return <CustomerAuthContext.Provider value={{ user, profile: ownProfile, loading: loading || Boolean(user && !ownProfile && !profileError), profileError,
    tier: effectiveTier(Boolean(user), ownProfile?.price_column ?? ownProfile?.price_tier), signOut,
    activeCoupon, couponDeadline: ownProfile?.couponDeadline ?? 0, couponBusy, changeCoupon, checkAccountPricing }}>
    {children}
  </CustomerAuthContext.Provider>
}

export function useCustomerAuth() {
  const context = useContext(CustomerAuthContext)
  if (!context) throw new Error('CustomerAuthProvider ausente')
  return context
}
