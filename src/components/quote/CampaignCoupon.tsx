import { useEffect, useState } from 'react'
import { Ticket } from 'lucide-react'
import { availableCoupons, type AvailableCoupon } from '@/services/catalogAccount'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useCustomerAuth } from '../../context/CustomerAuthContext'

export default function CampaignCoupon({ quoteNumber, disabled = false }: { quoteNumber?: number; disabled?: boolean }) {
  const { user, activeCoupon, couponDeadline, couponBusy, changeCoupon, checkAccountPricing } = useCustomerAuth()
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [offers, setOffers] = useState<(AvailableCoupon & { deadline: number })[]>([])
  const accountId = user?.id
  const [, tick] = useState(0)
  useEffect(() => {
    if (!activeCoupon) return
    const timer = window.setInterval(() => tick(n => n + 1), 1000)
    return () => window.clearInterval(timer)
  }, [activeCoupon?.endsAt])
  const seconds = Math.max(0, Math.ceil((couponDeadline - Date.now()) / 1000))
  const busy = couponBusy || disabled
  useEffect(() => {
    if (!accountId || activeCoupon) {
      setOffers([])
      return
    }
    let active = true
    let request = 0
    const refresh = async () => {
      const version = ++request
      const started = Date.now()
      try {
        const { coupons, serverNow } = await availableCoupons(accountId)
        if (!active || version !== request) return
        const offset = serverNow ? Date.parse(serverNow) - started : 0
        setOffers(coupons.map(offer => ({ ...offer, deadline: Date.parse(offer.endsAt) - offset }))
          .filter(offer => offer.deadline > Date.now()))
      } catch { if (active && version === request) setOffers([]) }
    }
    const visible = () => { if (!document.hidden) void refresh() }
    void refresh()
    window.addEventListener('focus', visible)
    document.addEventListener('visibilitychange', visible)
    return () => {
      active = false
      window.removeEventListener('focus', visible)
      document.removeEventListener('visibilitychange', visible)
    }
  }, [accountId, activeCoupon?.code])
  useEffect(() => {
    if (!offers.length) return
    const remaining = Math.min(...offers.map(offer => offer.deadline)) - Date.now()
    const timer = window.setTimeout(() => setOffers(current => current.filter(offer => offer.deadline > Date.now())),
      Math.min(Math.max(0, remaining), 2_147_000_000))
    return () => window.clearTimeout(timer)
  }, [offers])
  async function change(action: 'select' | 'clear', value: string) {
    if (busy) return
    setError('')
    try {
      await changeCoupon(action, value)
      setCode('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível atualizar seu cupom.')
      void checkAccountPricing().catch(() => {})
    }
  }
  if (!accountId) return null
  const available = offers.filter(offer => offer.deadline > Date.now())

  return <section aria-label="Cupom de campanha" className="my-3 rounded-2xl border border-border bg-card p-4 sm:p-5">
    <h2 className="mb-3 flex items-center gap-2 font-semibold"><span className="grid size-8 place-items-center rounded-lg bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-300"><Ticket size={17} aria-hidden="true" /></span> Cupom de desconto</h2>
    {activeCoupon ? <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="text-sm"><p role="status"><strong>{activeCoupon.code}</strong>{quoteNumber ? ` aplicado ao orçamento #${quoteNumber}.` : ' ativo na sua conta.'}</p>
        <p className="text-muted-foreground">Restam {Math.floor(seconds / 3600)}h {Math.floor(seconds / 60) % 60}min {seconds % 60}s · Válido até {new Date(activeCoupon.endsAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}.</p></div>
      <Button variant="outline" disabled={busy} onClick={() => void change('clear', activeCoupon.code)}>Remover cupom</Button>
    </div> : <>
      <form onSubmit={event => { event.preventDefault(); if (code.trim()) void change('select', code.trim().toUpperCase()) }}
        className="flex flex-wrap items-end gap-2">
        <label className="min-w-[10rem] flex-1 text-sm font-medium">Código do cupom
          <Input placeholder="Digite seu código" autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={64}
            className="mt-1 h-11 text-base" value={code} onChange={event => setCode(event.target.value)} disabled={busy} />
        </label>
        <Button className="h-11" disabled={!code.trim() || busy}>Aplicar cupom</Button>
      </form>
      {available.length > 0 && <div className="mt-3">
        <p className="mb-1 text-sm text-muted-foreground">Cupons da sua conta</p>
        <div className="flex flex-wrap gap-2">{available.map(offer =>
          <Button key={offer.code} variant="outline" disabled={busy} onClick={() => { setCode(offer.code); void change('select', offer.code) }}>
            Usar cupom {offer.code}
          </Button>)}</div>
      </div>}
    </>}
    {couponBusy && <p role="status" className="mt-2 text-sm text-muted-foreground">Conferindo cupom…</p>}
    {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
  </section>
}
