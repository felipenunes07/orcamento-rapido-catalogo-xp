import { createContext, useContext, useEffect, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import { catalogAuth, catalogPasswordRequest } from '@/integrations/supabase/client'
import type { Tables } from '@/integrations/supabase/types'
import { effectiveTier } from '@/services/customerPricing'

export const customerAccountsEnabled = import.meta.env.VITE_CATALOG_ACCOUNTS_ENABLED === 'true'
type Profile = Pick<Tables<'catalog_customers'>, 'id' | 'full_name' | 'email' | 'phone' | 'price_tier' | 'customer_code'>

const CustomerAuthContext = createContext<{
  user: User | null
  profile: Profile | null
  loading: boolean
  profileError: string
  tier: ReturnType<typeof effectiveTier>
  signOut: () => Promise<void>
} | null>(null)

export function CustomerAuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(customerAccountsEnabled)
  const [profileError, setProfileError] = useState('')

  useEffect(() => {
    if (!customerAccountsEnabled) return
    let mounted = true
    const { data: { subscription } } = catalogAuth.auth.onAuthStateChange((_event, session) => {
      if (!mounted) return
      setUser(session?.user.role === 'catalog_customer' ? session.user : null)
      setLoading(false)
    })
    catalogAuth.auth.getSession().then(({ data, error }) => {
      if (mounted) {
        if (!error) setUser(data.session?.user.role === 'catalog_customer' ? data.session.user : null)
        setLoading(false)
      }
    }).catch(() => { if (mounted) setLoading(false) })
    return () => { mounted = false; subscription.unsubscribe() }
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
      const controller = new AbortController()
      request = controller
      const timeout = window.setTimeout(() => controller.abort(), 8_000)
      const data = await catalogAuth.auth.getSession().then(({ data }) => {
        if (!data.session || data.session.user.id !== user.id) return null
        return catalogPasswordRequest<Profile>({ action: 'profile' }, { token: data.session.access_token, signal: controller.signal })
      }).catch(() => null)
      window.clearTimeout(timeout)
      request = undefined
      if (!active) return
      if (!data) {
        setProfile(null)
        setProfileError('Não foi possível consultar sua tabela. Usando os preços padrão até reconectar.')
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
  const ownProfile = profile?.id === user?.id ? profile : null
  return <CustomerAuthContext.Provider value={{ user, profile: ownProfile, loading: loading || Boolean(user && !ownProfile && !profileError), profileError,
    tier: effectiveTier(Boolean(user), ownProfile?.price_tier), signOut }}>
    {children}
  </CustomerAuthContext.Provider>
}

export function useCustomerAuth() {
  const context = useContext(CustomerAuthContext)
  if (!context) throw new Error('CustomerAuthProvider ausente')
  return context
}
