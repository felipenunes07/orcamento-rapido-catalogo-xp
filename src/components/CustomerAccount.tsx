import { useState, type FormEvent } from 'react'
import { catalogAuth, catalogPasswordRequest } from '@/integrations/supabase/client'
import { useCustomerAuth } from '@/context/CustomerAuthContext'
import { useToast } from '@/hooks/use-toast'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'

export default function CustomerAccount() {
  const { dismiss } = useToast()
  const { user, profile, signOut, loading } = useCustomerAuth()
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<'login' | 'signup'>('login')
  const [method, setMethod] = useState<'email' | 'phone'>('email')
  const [busy, setBusy] = useState(false)
  const [showHelp, setShowHelp] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    try {
      const tokens = await catalogPasswordRequest<{ access_token: string; refresh_token: string }>({
        action: mode, method, identifier: form.get('identifier'), password: form.get('password'),
        fullName: form.get('full_name'), contactPhone: form.get('contact_phone'), company: form.get('company'),
        city: form.get('city'), state: form.get('state'), address: form.get('address'),
      })
      const session = await catalogAuth.auth.setSession(tokens)
      if (session.error) throw new Error('Não foi possível salvar o acesso. Entre com sua senha novamente.')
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
    setError('')
  }

  return <>
    <Button variant="outline" size="sm" disabled={loading} onClick={() => { dismiss(); setOpen(true) }}>{user ? 'Minha conta' : 'Entrar / cadastrar'}</Button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{user ? 'Minha conta' : mode === 'signup' ? 'Criar cadastro' : 'Entrar no Orçamento Fácil'}</DialogTitle>
          <DialogDescription>O cadastro é opcional. Você pode consultar preços e montar orçamentos sem entrar.</DialogDescription>
        </DialogHeader>
        {user ? <div className="space-y-3">
          <p className="font-medium">{profile?.full_name || 'Seu cadastro'}</p>
          {profile && <p className="text-sm">Cadastro: {profile.email || profile.phone}</p>}
          {!profile?.customer_code && <p className="text-sm">Avise a equipe XP que você se cadastrou para vincular seu CL e consultar sua condição comercial.</p>}
          <p className="text-xs text-muted-foreground">Seu acesso permanece salvo neste navegador até você sair ou limpar os dados.</p>
          <Button variant="outline" disabled={busy} onClick={async () => {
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
          }}>Sair desta conta</Button>
        </div> : <form onSubmit={submit} className="space-y-3">
          <div className="flex gap-2">
            <Button type="button" aria-pressed={method === 'email'} disabled={busy} variant={method === 'email' ? 'default' : 'outline'} onClick={() => { setMethod('email'); setError('') }}>E-mail</Button>
            <Button type="button" aria-pressed={method === 'phone'} disabled={busy} variant={method === 'phone' ? 'default' : 'outline'} onClick={() => { setMethod('phone'); setError('') }}>Telefone</Button>
          </div>
          <label className="block text-sm">{method === 'email' ? 'E-mail' : 'Telefone com DDD'}<Input key={method} name="identifier" type={method === 'email' ? 'email' : 'tel'} autoComplete="username" maxLength={method === 'email' ? 254 : 20} required /></label>
          <label className="block text-sm">Senha<Input name="password" type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} minLength={8} maxLength={72} required /></label>
          {mode === 'signup' && <>
            <label className="block text-sm">Seu nome<Input name="full_name" autoComplete="name" minLength={2} maxLength={120} required /></label>
            <label className="block text-sm">Loja / empresa (opcional)<Input name="company" autoComplete="organization" maxLength={160} /></label>
            {method === 'email' && <label className="block text-sm">WhatsApp com DDD<Input name="contact_phone" type="tel" autoComplete="tel" maxLength={20} required /></label>}
            <div className="grid grid-cols-[1fr_80px] gap-2">
              <label className="block text-sm">Cidade (opcional)<Input name="city" autoComplete="address-level2" maxLength={100} /></label>
              <label className="block text-sm">UF<Input name="state" autoComplete="address-level1" pattern="[A-Za-z]{2}" maxLength={2} /></label>
            </div>
            <label className="block text-sm">Endereço (opcional)<Input name="address" autoComplete="street-address" maxLength={300} /></label>
            <p className="text-xs text-muted-foreground">Depois de criar sua conta, avise a equipe XP para vincular seu cadastro.</p>
          </>}
          <Button className="w-full" disabled={busy}>{busy ? 'Aguarde...' : mode === 'signup' ? 'Criar cadastro' : 'Entrar'}</Button>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="link" disabled={busy} onClick={() => changeMode(mode === 'signup' ? 'login' : 'signup')}>{mode === 'signup' ? 'Já tenho cadastro' : 'Criar cadastro'}</Button>
            {mode === 'login' && <Button type="button" variant="link" disabled={busy} aria-expanded={showHelp} onClick={() => setShowHelp(!showHelp)}>Esqueci minha senha</Button>}
          </div>
          {showHelp && <p className="text-sm">Fale com a equipe XP para recuperar seu acesso.</p>}
        </form>}
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      </DialogContent>
    </Dialog>
  </>
}
