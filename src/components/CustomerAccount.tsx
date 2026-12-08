import { useEffect, useState, type FormEvent } from 'react'
import { supabase } from '@/integrations/supabase/client'
import { useCustomerAuth } from '@/context/CustomerAuthContext'
import { normalizePhone } from '@/services/customerPricing'
import { useToast } from '@/hooks/use-toast'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'

export default function CustomerAccount() {
  const { dismiss } = useToast()
  const { user, profile, signOut, loading, recovery, finishRecovery } = useCustomerAuth()
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<'login' | 'signup' | 'forgot' | 'password'>('login')
  const [method, setMethod] = useState<'email' | 'phone'>('email')
  const [pendingPhone, setPendingPhone] = useState('')
  const [resetting, setResetting] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    if (recovery) { setMode('password'); setOpen(true) }
  }, [recovery])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy(true); setError(''); setMessage('')
    try {
      const password = String(form.get('password') || '')
      if (mode === 'password') {
        const { error } = await supabase.auth.updateUser({ password })
        if (error) throw error
        finishRecovery(); setMessage('Senha atualizada. Seu acesso está salvo neste navegador.'); setMode('login')
      } else if (pendingPhone) {
        const { error } = await supabase.auth.verifyOtp({ phone: pendingPhone, token: String(form.get('otp')), type: 'sms' })
        if (error) throw error
        setPendingPhone('')
        if (resetting) setMode('password')
        else setMessage('Telefone confirmado! Avise a equipe XP para vincular seu CL e sua tabela.')
      } else {
        const identifier = String(form.get('identifier') || '').trim()
        const credentials = method === 'email' ? { email: identifier } : { phone: normalizePhone(identifier) }
        if (mode === 'forgot') {
          if ('email' in credentials) {
            const { error } = await supabase.auth.resetPasswordForEmail(credentials.email, { redirectTo: window.location.origin })
            if (error) throw error
            setMessage('Se o e-mail estiver cadastrado, você receberá um link para criar uma nova senha.')
          } else {
            const { error } = await supabase.auth.signInWithOtp({ phone: credentials.phone, options: { shouldCreateUser: false } })
            if (error) throw error
            setResetting(true); setPendingPhone(credentials.phone)
          }
        } else if (mode === 'signup') {
          const { data, error } = await supabase.auth.signUp({ ...credentials, password, options: {
            emailRedirectTo: window.location.origin,
            data: { signup_source: 'orcamento_facil', full_name: String(form.get('full_name')).trim(), company: String(form.get('company') || '').trim(),
              contact_phone: method === 'phone' ? credentials.phone : normalizePhone(String(form.get('contact_phone'))),
              city: String(form.get('city') || '').trim(), state: String(form.get('state') || '').trim().toUpperCase(),
              address: String(form.get('address') || '').trim() },
          } })
          if (error) throw error
          if ('phone' in credentials && !data.session) { setResetting(false); setPendingPhone(credentials.phone) }
          setMessage(data.session ? 'Cadastro feito! Avise a equipe XP para vincular seu CL e sua tabela.' :
            method === 'phone' ? 'Enviamos um código por SMS para confirmar seu telefone.' : 'Confira seu e-mail para confirmar o cadastro. Depois avise a equipe XP para vincular seu CL.')
        } else {
          const { error } = await supabase.auth.signInWithPassword({ ...credentials, password })
          if (error) throw error
          setOpen(false)
        }
      }
    } catch (cause) {
      const text = cause instanceof Error ? cause.message : 'Não foi possível concluir. Tente novamente.'
      setError(/Invalid login credentials/i.test(text) ? 'E-mail ou telefone e senha incorretos.' :
        /phone_provider_disabled|phone provider|SMS provider|Unsupported phone/i.test(text) ? 'O cadastro por telefone ainda não está disponível. Use seu e-mail ou fale com a equipe XP.' : text)
    } finally { setBusy(false) }
  }
  function changeMode(next: typeof mode) { setMode(next); setPendingPhone(''); setError(''); setMessage('') }

  return <>
    <Button variant="outline" size="sm" disabled={loading} onClick={() => { dismiss(); setOpen(true) }}>{user ? 'Minha conta' : 'Entrar / cadastrar'}</Button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{mode === 'password' ? 'Criar nova senha' : user ? 'Minha conta' : mode === 'signup' ? 'Criar cadastro' : mode === 'forgot' ? 'Recuperar acesso' : 'Entrar no Orçamento Fácil'}</DialogTitle>
          <DialogDescription>O cadastro é opcional. Você pode consultar preços e montar orçamentos sem entrar.</DialogDescription>
        </DialogHeader>
        {user && mode !== 'password' && !pendingPhone ? <div className="space-y-3">
          <p className="font-medium">{profile?.full_name || user.email || user.phone}</p>
          <p className="text-sm text-muted-foreground">Cadastro: {user.email || user.phone}</p>
          <p className="text-sm">Avise a equipe XP que você se cadastrou para vincular seu CL e consultar sua condição comercial.</p>
          <p className="text-xs text-muted-foreground">Seu acesso permanece salvo neste navegador até você sair ou limpar os dados.</p>
          <Button variant="outline" disabled={busy} onClick={async () => {
            setBusy(true); setError('')
            try { await signOut(); setOpen(false); changeMode('login') } catch { setError('Não foi possível sair. Tente novamente.') } finally { setBusy(false) }
          }}>Sair desta conta</Button>
        </div> : <form onSubmit={submit} className="space-y-3">
          {!pendingPhone && mode !== 'password' && <>
            <div className="flex gap-2">
              <Button type="button" variant={method === 'email' ? 'default' : 'outline'} onClick={() => setMethod('email')}>E-mail</Button>
              <Button type="button" variant={method === 'phone' ? 'default' : 'outline'} onClick={() => setMethod('phone')}>Telefone</Button>
            </div>
            <label className="block text-sm">{method === 'email' ? 'E-mail' : 'Telefone com DDD'}<Input name="identifier" type={method === 'email' ? 'email' : 'tel'} autoComplete={method === 'email' ? 'email' : 'tel'} maxLength={254} required /></label>
          </>}
          {pendingPhone ? <>
            <p className="text-sm">Digite o código enviado por SMS para {pendingPhone}.</p>
            <label className="block text-sm">Código de confirmação<Input name="otp" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6,10}" required /></label>
            <Button type="button" variant="link" onClick={() => { setPendingPhone(''); setMessage(''); }}>Corrigir telefone / tentar novamente</Button>
          </> : mode !== 'forgot' && <label className="block text-sm">Senha<Input name="password" type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} minLength={8} maxLength={128} required /></label>}
          {!pendingPhone && mode === 'signup' && <>
            <label className="block text-sm">Seu nome<Input name="full_name" autoComplete="name" minLength={2} maxLength={120} required /></label>
            <label className="block text-sm">Loja / empresa (opcional)<Input name="company" autoComplete="organization" maxLength={160} /></label>
            {method === 'email' && <label className="block text-sm">WhatsApp com DDD<Input name="contact_phone" type="tel" autoComplete="tel" maxLength={20} required /></label>}
            <div className="grid grid-cols-[1fr_80px] gap-2">
              <label className="block text-sm">Cidade (opcional)<Input name="city" autoComplete="address-level2" maxLength={100} /></label>
              <label className="block text-sm">UF<Input name="state" autoComplete="address-level1" pattern="[A-Za-z]{2}" maxLength={2} /></label>
            </div>
            <label className="block text-sm">Endereço (opcional)<Input name="address" autoComplete="street-address" maxLength={300} /></label>
            <p className="text-xs text-muted-foreground">Usaremos estes dados para identificar seu cadastro, vincular ao cliente da XP e configurar seus preços.</p>
          </>}
          <Button className="w-full" disabled={busy}>{busy ? 'Aguarde...' : pendingPhone ? 'Confirmar código' : mode === 'signup' ? 'Criar cadastro' : mode === 'forgot' ? 'Recuperar acesso' : mode === 'password' ? 'Salvar senha' : 'Entrar'}</Button>
          {!pendingPhone && mode !== 'password' && <div className="flex flex-wrap gap-2">
            <Button type="button" variant="link" onClick={() => changeMode(mode === 'signup' ? 'login' : 'signup')}>{mode === 'signup' ? 'Já tenho cadastro' : 'Criar cadastro'}</Button>
            <Button type="button" variant="link" onClick={() => changeMode(mode === 'forgot' ? 'login' : 'forgot')}>{mode === 'forgot' ? 'Voltar ao login' : 'Esqueci minha senha'}</Button>
          </div>}
        </form>}
        {message && <p role="status" className="text-sm text-green-700">{message}</p>}
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      </DialogContent>
    </Dialog>
  </>
}
