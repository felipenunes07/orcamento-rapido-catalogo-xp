import { createContext, useContext, useEffect, useRef, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import { catalogAuth, hasSavedCatalogSession } from '@/integrations/supabase/client'
import { effectiveTier } from '@/services/customerPricing'
import { getCatalogProfile, type CatalogProfile } from '@/services/catalogAccount'

export const customerAccountsEnabled = import.meta.env.VITE_CATALOG_ACCOUNTS_ENABLED === 'true'

const CustomerAuthContext = createContext<{
  user: User | null
  profile: CatalogProfile | null
  loading: boolean
  profileError: string
  tier: ReturnType<typeof effectiveTier>
  signOut: () => Promise<void>
  checkPriceTier: () => Promise<ReturnType<typeof effectiveTier>>
} | null>(null)

export function CustomerAuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [profile, setProfile] = useState<CatalogProfile | null>(null)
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
      } else { setProfile(data); setProfileError('') }
    }
    void refresh()
    const interval = window.setInterval(() => void refresh(), 30_000)
    window.addEventListener('focus', refresh)
    return () => { active = false; request?.abort(); clearInterval(interval); window.removeEventListener('focus', refresh) }
  }, [user?.id])

  const signOut = async () => {
    const { error } = await catalogAuth.auth.signOut({ scope: 'local' })
    if (error) throw error
    setUser(null); setProfile(null)
    localStorage.removeItem('appliedCode')
  }
  const checkPriceTier = async () => {
    if (!user) return effectiveTier(false)
    const version = ++pricingRequest.current
    const data = await getCatalogProfile(user.id, AbortSignal.timeout(8_000), false)
    const { data: { session } } = await catalogAuth.auth.getSession()
    if (session?.user.id !== user.id) throw new Error('A sessão mudou. Confira os preços e tente novamente.')
    if (version === pricingRequest.current) {
      setProfile(data)
      setProfileError('')
    }
    return effectiveTier(true, data.price_column ?? data.price_tier)
  }
  const ownProfile = profile?.id === user?.id ? profile : null
  return <CustomerAuthContext.Provider value={{ user, profile: ownProfile, loading: loading || Boolean(user && !ownProfile && !profileError), profileError,
    tier: effectiveTier(Boolean(user), ownProfile?.price_column ?? ownProfile?.price_tier), signOut, checkPriceTier }}>
    {children}
  </CustomerAuthContext.Provider>
}

export function useCustomerAuth() {
  const context = useContext(CustomerAuthContext)
  if (!context) throw new Error('CustomerAuthProvider ausente')
  return context
}
