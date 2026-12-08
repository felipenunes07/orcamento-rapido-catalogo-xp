import { useEffect, useState } from 'react'
import { ReceiptText } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { getCatalogOrders, type CatalogOrder, type CatalogProfile } from '@/services/catalogAccount'
import { formatCurrency } from '@/utils/formatters'

const orderDate = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo' })

export default function CustomerRecentOrders({ accountId, profile }: { accountId: string; profile: CatalogProfile | null }) {
  const [orders, setOrders] = useState<CatalogOrder[] | null>(null)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    if (!profile?.orders_available) return
    const controller = new AbortController()
    let active = true
    setOrders(null)
    setError('')
    const timeout = window.setTimeout(() => controller.abort(), 10_000)
    getCatalogOrders(accountId, controller.signal)
      .then(result => { if (active) setOrders(result.orders) })
      .catch(cause => {
        if (active) setError(controller.signal.aborted ? 'A consulta demorou mais que o esperado.' :
          cause instanceof Error ? cause.message : 'Não foi possível consultar seus pedidos.')
      })
      .finally(() => window.clearTimeout(timeout))
    return () => { active = false; controller.abort(); window.clearTimeout(timeout) }
  }, [accountId, profile?.orders_available, retry])

  if (!profile?.orders_available) {
    return <div className="rounded-2xl border border-border p-4">
      <h3 className="font-semibold">Histórico de pedidos</h3>
      <p className="mt-1 text-sm text-muted-foreground">{profile?.customer_code && profile.orders_available === undefined
        ? 'O histórico está indisponível agora. Tente em instantes.'
        : 'Avise a equipe XP para confirmar seu cadastro e liberar o histórico da loja.'}</p>
    </div>
  }
  if (error) return <div className="space-y-2 rounded-2xl border border-border p-4">
    <p role="alert" className="text-sm">{error}</p>
    <Button type="button" variant="outline" onClick={() => setRetry(value => value + 1)}>Tentar novamente</Button>
  </div>
  if (!orders) return <p role="status" className="p-4 text-sm text-muted-foreground">Buscando seus pedidos…</p>
  if (!orders.length) return <p className="rounded-2xl border border-border p-4 text-sm">Nenhuma compra concluída foi encontrada para este vínculo.</p>

  return <ul className="divide-y divide-border rounded-2xl border border-border">
    {orders.map(order => <li key={order.number} className="flex min-w-0 items-center gap-3 p-3.5">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground"><ReceiptText className="h-5 w-5" aria-hidden="true" /></span>
      <div className="min-w-0 flex-1">
        <p className="break-words text-sm font-semibold">Pedido {order.number}</p>
        <p className="text-xs text-muted-foreground">{orderDate.format(new Date(order.date + 'T12:00:00-03:00'))}</p>
      </div>
      <strong className="shrink-0 text-right text-sm tabular-nums">{formatCurrency(order.totalCents / 100)}</strong>
    </li>)}
  </ul>
}
