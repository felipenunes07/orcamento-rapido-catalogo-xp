import { useEffect, useState } from 'react'
import { Ticket } from 'lucide-react'
import { availableCoupons, type AvailableCoupon } from '@/services/catalogAccount'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { QuoteCoupon } from '../../types'

interface Props {
  accountId: string
  quoteNumber: number
  coupon?: QuoteCoupon
  busy: boolean
  error: string
  onApply: (code: string) => void
  onRemove: () => void
}

export default function CampaignCoupon({ accountId, coupon, quoteNumber, busy, error, onApply, onRemove }: Props) {
  const [code, setCode] = useState('')
  const [offers, setOffers] = useState<AvailableCoupon[]>([])
  useEffect(() => {
    let active = true
    void availableCoupons(accountId).then(({ coupons }) => { if (active) setOffers(coupons) }).catch(() => {})
    return () => { active = false }
  }, [accountId])
  const remove = () => { setCode(''); onRemove() }

  return <section aria-label="Cupom de campanha" className="mb-4 rounded-xl border border-border bg-card p-4 sm:p-5">
    <h2 className="mb-3 flex items-center gap-2 font-semibold"><Ticket size={18} aria-hidden="true" /> Cupom de campanha</h2>
    {coupon ? <div className="flex flex-wrap items-center justify-between gap-3">
      <p role="status" className="text-sm"><strong>{coupon.code}</strong> aplicado ao orçamento #{quoteNumber}.</p>
      <Button variant="outline" disabled={busy} onClick={remove}>Remover cupom</Button>
    </div> : <>
      <form onSubmit={event => { event.preventDefault(); if (code.trim() && !busy) onApply(code.trim().toUpperCase()) }}
        className="flex flex-wrap items-end gap-2">
        <label className="min-w-[10rem] flex-1 text-sm font-medium">Código do cupom
          <Input autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={64}
            className="mt-1 h-11 text-base" value={code} onChange={event => setCode(event.target.value)} disabled={busy} />
        </label>
        <Button className="h-11" disabled={!code.trim() || busy}>Aplicar cupom</Button>
      </form>
      {offers.length > 0 && <div className="mt-3">
        <p className="mb-1 text-sm text-muted-foreground">Cupons da sua conta</p>
        <div className="flex flex-wrap gap-2">{offers.map(offer =>
          <Button key={offer.code} variant="outline" disabled={busy} onClick={() => { setCode(offer.code); onApply(offer.code) }}>
            Usar cupom {offer.code}
          </Button>)}</div>
      </div>}
    </>}
    {busy && <p role="status" className="mt-2 text-sm text-muted-foreground">Conferindo cupom…</p>}
    {error && <div className="mt-3 space-y-2 text-sm">
      <p role="alert" className="text-destructive">{error}</p>
      {coupon ? <Button variant="outline" disabled={busy} onClick={() => onApply(coupon.code)}>Conferir cupom novamente</Button>
        : <Button variant="outline" disabled={busy} onClick={remove}>Continuar sem cupom</Button>}
    </div>}
  </section>
}
