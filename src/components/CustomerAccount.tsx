import { useState, type FormEvent } from 'react'
import { ChevronDown, CircleAlert, Eye, EyeOff, LogOut, Mail, Smartphone, UserRound } from 'lucide-react'
import { catalogAuth, catalogPasswordRequest } from '@/integrations/supabase/client'
import { useCustomerAuth } from '@/context/CustomerAuthContext'
import { useToast } from '@/hooks/use-toast'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { toast } from '@/components/ui/sonner'
import CustomerRecentOrders from './CustomerRecentOrders'
import CampaignCoupon from './quote/CampaignCoupon'

const inputClass = 'h-11 rounded-xl border-slate-300 bg-background px-3 text-base dark:border-slate-600'
const labelClass = 'block space-y-1.5 text-sm font-medium'
const primaryClass = 'h-11 w-full rounded-xl bg-blue-700 font-semibold text-white hover:bg-blue-800 dark:bg-blue-500 dark:text-slate-950 dark:hover:bg-blue-400'

export default function CustomerAccount() {
  const { dismiss } = useToast()
  const { user, profile, signOut, loading, profileError } = useCustomerAuth()
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<'login' | 'signup'>('login')
  const [method, setMethod] = useState<'email' | 'phone'>('email')
  const [busy, setBusy] = useState(false)
  const [showHelp, setShowHelp] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [accountView, setAccountView] = useState<'summary' | 'orders'>('summary')
  const [error, setError] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    try {
      const tokens = await catalogPasswordRequest<{ access_token: string; refresh_token: string }>({
        action: mode, method, identifier: form.get('identifier'), password: form.get('password'),
        fullName: form.get('full_name'), contactPhone: form.get('contact_phone'), contactEmail: form.get('contact_email'), company: form.get('company'),
        city: form.get('city'), state: form.get('state'), address: form.get('address'),
      })
      const session = await catalogAuth.auth.setSession(tokens)
      if (session.error) throw new Error('Não foi possível salvar o acesso. Entre com sua senha novamente.')
      setShowPassword(false)
      if (mode === 'login') setOpen(false)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível concluir. Tente novamente.')
    } finally {
      setBusy(false)
    }
  }

  function changeMode(next: typeof mode) {
    setMode(next)
    setShowHelp(false)
    setShowPassword(false)
    setError('')
  }

  async function leaveAccount() {
    setBusy(true)
    setError('')
    try {
      await signOut()
      setOpen(false)
      changeMode('login')
    } catch {
      setError('Não foi possível sair. Tente novamente.')
    } finally {
      setBusy(false)
    }
  }

  const isSignup = mode === 'signup'
  const names = profile?.full_name?.trim().split(/\s+/).filter(Boolean) ?? []
  const initials = [names[0], names.length > 1 ? names[names.length - 1] : ''].map(word => Array.from(word || '')[0] || '').join('').toLocaleUpperCase('pt-BR')
  const accountLabel = user ? `Minha conta, ${names[0] || 'conta conectada'}` : loading ? 'Conectando à sua conta' : 'Entrar / cadastrar'
  const title = user ? 'Minha conta' : isSignup ? 'Crie sua conta' : 'Acesse sua conta'
  const errorMessage = error && <p role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
    <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
    {error}
  </p>

  return <Dialog open={open} onOpenChange={next => {
    setError('')
    setOpen(next)
    if (!next) {
      setShowPassword(false)
      setAccountView('summary')
    }
  }}>
    <DialogTrigger asChild>
      <Button
        size="sm"
        variant="outline"
        className="h-11 gap-2 rounded-full border-border bg-background px-3 text-foreground hover:bg-muted"
        aria-label={accountLabel}
        disabled={loading}
        onClick={() => {
          dismiss()
          toast.dismiss()
        }}
      >
        {user ? <>
          <span aria-hidden="true" className="relative grid size-7 shrink-0 place-items-center rounded-full bg-blue-700 text-xs font-bold text-white">
            {initials || <UserRound size={15} />}<span className="absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full border-2 border-background bg-emerald-500" />
          </span>
          <span className="max-w-[18vw] truncate text-sm font-semibold sm:max-w-36">{names[0] || 'Conectado'}</span>
          <ChevronDown size={14} aria-hidden="true" />
        </> : <><UserRound size={16} aria-hidden="true" />{loading ? 'Conectando…' : 'Entrar'}</>}
      </Button>
    </DialogTrigger>
    <DialogContent className="flex max-h-[92dvh] w-full max-w-[29rem] flex-col gap-0 overflow-hidden border-slate-200 p-0 shadow-2xl dark:border-slate-700 max-sm:bottom-0 max-sm:top-auto max-sm:translate-y-0 max-sm:rounded-t-3xl max-sm:data-[state=open]:slide-in-from-bottom-8 max-sm:data-[state=open]:slide-in-from-left-0 max-sm:data-[state=closed]:slide-out-to-bottom-8 max-sm:data-[state=closed]:slide-out-to-left-0 sm:w-[calc(100%-2rem)] sm:rounded-3xl [&>button]:right-3 [&>button]:top-3 [&>button]:grid [&>button]:h-11 [&>button]:w-11 [&>button]:place-items-center [&>button]:rounded-full">
      <DialogHeader className="shrink-0 space-y-1.5 border-b border-border px-5 py-5 pr-14 text-left sm:px-6 sm:pr-14">
        <DialogTitle className="text-2xl leading-tight tracking-tight">{title}</DialogTitle>
        <DialogDescription>
          {user
            ? profile?.full_name || 'Seus dados e pedidos.'
            : isSignup
              ? 'Use seu e-mail ou telefone e escolha uma senha.'
              : 'O login é opcional. Entre para consultar seus pedidos.'}
        </DialogDescription>
      </DialogHeader>
      <div className="min-h-0 space-y-4 overflow-y-auto overscroll-contain px-5 py-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:px-6">
        {user ? <div className="space-y-4">
          <div className="flex gap-5 border-b border-border" role="group" aria-label="Minha conta">
            <button type="button" aria-pressed={accountView === 'summary'} onClick={() => setAccountView('summary')} className="min-h-11 border-b-2 border-transparent text-sm font-medium text-muted-foreground aria-pressed:border-blue-700 aria-pressed:text-blue-800 dark:aria-pressed:border-blue-300 dark:aria-pressed:text-blue-200">Visão geral</button>
            <button type="button" aria-pressed={accountView === 'orders'} onClick={() => setAccountView('orders')} className="min-h-11 border-b-2 border-transparent text-sm font-medium text-muted-foreground aria-pressed:border-blue-700 aria-pressed:text-blue-800 dark:aria-pressed:border-blue-300 dark:aria-pressed:text-blue-200">Pedidos recentes</button>
          </div>
          {accountView === 'orders' ? <CustomerRecentOrders key={user.id + ':' + (profile?.account_version || profile?.customer_code || '')}
            accountId={user.id} profile={profile} /> : <>
          {profile && <>
            <div>
              <p className="text-xs font-medium text-muted-foreground">Contato cadastrado</p>
              <p className="break-all text-sm font-medium">{profile.email || profile.phone}</p>
            </div>
            {!profile.customer_code && <p className="text-sm text-muted-foreground">Já comprou na XP? Avise a equipe para vincular seus pedidos a esta conta.</p>}
          </>}
          <CampaignCoupon key={user.id} />
          {profileError && <p role="status" className="text-sm text-muted-foreground">{profileError}</p>}
          {errorMessage}
          <Button type="button" variant="outline" className="h-11 w-full justify-center gap-2 rounded-xl" disabled={busy} onClick={leaveAccount}>
            <LogOut className="h-4 w-4" aria-hidden="true" />
            Sair desta conta
          </Button>
          </>}
        </div> : <>
          <div className="flex gap-5 border-b border-border" role="group" aria-label="Entrar ou criar conta">
            <button type="button" disabled={busy} aria-pressed={!isSignup} onClick={() => changeMode('login')} className="min-h-11 border-b-2 border-transparent text-sm font-medium text-muted-foreground aria-pressed:border-blue-700 aria-pressed:text-blue-800 dark:aria-pressed:border-blue-300 dark:aria-pressed:text-blue-200">Já tenho conta</button>
            <button type="button" disabled={busy} aria-pressed={isSignup} onClick={() => changeMode('signup')} className="min-h-11 border-b-2 border-transparent text-sm font-medium text-muted-foreground aria-pressed:border-blue-700 aria-pressed:text-blue-800 dark:aria-pressed:border-blue-300 dark:aria-pressed:text-blue-200">Criar conta</button>
          </div>
          <form onSubmit={submit} className="space-y-4">
            <div role="group" aria-label="Forma de acesso" className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
              <Button
                type="button" variant="ghost" aria-pressed={method === 'email'} disabled={busy}
                className="h-10 gap-2 rounded-lg aria-pressed:bg-background aria-pressed:text-blue-800 aria-pressed:shadow-sm dark:aria-pressed:text-blue-200"
                onClick={() => { setMethod('email'); setError('') }}
              ><Mail className="h-4 w-4" aria-hidden="true" /> E-mail</Button>
              <Button
                type="button" variant="ghost" aria-pressed={method === 'phone'} disabled={busy}
                className="h-10 gap-2 rounded-lg aria-pressed:bg-background aria-pressed:text-blue-800 aria-pressed:shadow-sm dark:aria-pressed:text-blue-200"
                onClick={() => { setMethod('phone'); setError('') }}
              ><Smartphone className="h-4 w-4" aria-hidden="true" /> Telefone</Button>
            </div>
            <label className={labelClass}>
              <span>{method === 'email' ? 'E-mail' : 'Telefone com DDD'}</span>
              <Input key={method} className={inputClass} name="identifier" type={method === 'email' ? 'email' : 'tel'} autoComplete="username" maxLength={method === 'email' ? 254 : 20} required />
            </label>
            <div className="space-y-1.5">
              <label htmlFor="catalog-account-password" className="block text-sm font-medium">Senha</label>
              <div className="relative">
                <Input id="catalog-account-password" className={inputClass + ' pr-12'} name="password" type={showPassword ? 'text' : 'password'} autoComplete={isSignup ? 'new-password' : 'current-password'} minLength={8} maxLength={72} required />
                <Button type="button" variant="ghost" size="icon" className="absolute inset-y-0 right-0 h-11 w-11 rounded-xl" aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'} onClick={() => setShowPassword(!showPassword)}>
                  {showPassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
                </Button>
              </div>
              {isSignup
                ? <p className="text-xs text-muted-foreground">Use pelo menos 8 caracteres.</p>
                : <Button type="button" variant="link" className="h-auto px-0 py-2 text-blue-800 dark:text-blue-300" disabled={busy} aria-expanded={showHelp} onClick={() => setShowHelp(!showHelp)}>Esqueci minha senha</Button>}
              {showHelp && <p className="rounded-xl bg-muted p-3 text-sm">Fale com a equipe XP para recuperar seu acesso.</p>}
            </div>
            {isSignup && <>
              <label className={labelClass}>
                <span>Seu nome</span>
                <Input className={inputClass} name="full_name" autoComplete="name" minLength={2} maxLength={120} required />
              </label>
              {method === 'phone' && <label className={labelClass}>
                <span>E-mail para entrar na mesma conta</span>
                <Input className={inputClass} name="contact_email" type="email" autoComplete="email" maxLength={254} required />
              </label>}
              {method === 'email' && <label className={labelClass}>
                <span>WhatsApp com DDD</span>
                <Input className={inputClass} name="contact_phone" type="tel" autoComplete="tel" maxLength={20} required />
              </label>}
              <details className="group rounded-xl border border-border px-3">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-medium [&::-webkit-details-marker]:hidden">
                  Loja e endereço <span className="ml-auto text-xs font-normal text-muted-foreground">Opcional</span>
                  <ChevronDown className="h-4 w-4 group-open:rotate-180" aria-hidden="true" />
                </summary>
                <div className="space-y-3 pb-3">
                  <label className={labelClass}>
                    <span>Loja / empresa</span>
                    <Input className={inputClass} name="company" autoComplete="organization" maxLength={160} />
                  </label>
                  <div className="grid grid-cols-[minmax(0,1fr)_70px] gap-2">
                    <label className={labelClass}>
                      <span>Cidade</span>
                      <Input className={inputClass} name="city" autoComplete="address-level2" maxLength={100} />
                    </label>
                    <label className={labelClass}>
                      <span>UF</span>
                      <Input className={inputClass} name="state" autoComplete="address-level1" pattern="[A-Za-z]{2}" maxLength={2} onInvalid={event => event.currentTarget.closest('details')?.setAttribute('open', '')} />
                    </label>
                  </div>
                  <label className={labelClass}>
                    <span>Endereço</span>
                    <Input className={inputClass} name="address" autoComplete="street-address" maxLength={300} />
                  </label>
                </div>
              </details>
            </>}
            {errorMessage}
            <Button className={primaryClass} disabled={busy}>{busy ? 'Aguarde…' : isSignup ? 'Criar cadastro' : 'Entrar'}</Button>
          </form>
        </>}
      </div>
      {!user && <div className="shrink-0 border-t border-border px-5 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        <Button type="button" variant="ghost" className="h-11 w-full rounded-xl" disabled={busy} onClick={() => setOpen(false)}>Continuar como visitante</Button>
      </div>}
    </DialogContent>
  </Dialog>
}
