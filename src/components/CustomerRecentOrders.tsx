import { useEffect, useState } from 'react'
import { ChevronDown, ReceiptText } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { getCatalogOrders, type CatalogOrder, type CatalogProfile } from '@/services/catalogAccount'
import { formatCurrency } from '@/utils/formatters'

const orderDate = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo' })
const quantityFormat = new Intl.NumberFormat('pt-BR')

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

  return <ul className="space-y-2">
    {orders.map(order => <li key={order.number}>
      <details className="group rounded-xl border border-border">
        <summary className="flex min-h-14 cursor-pointer list-none items-center gap-2 rounded-xl px-3 py-3 text-sm hover:bg-muted/50 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
          <ReceiptText className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <strong className="block break-words">Pedido {order.number}</strong>
            <span className="text-xs text-muted-foreground">{orderDate.format(new Date(order.date + 'T12:00:00-03:00'))}</span>
          </span>
          <span className="shrink-0 text-right">
            <strong className="block tabular-nums">{formatCurrency(order.totalCents / 100)}</strong>
            <span className="text-xs text-muted-foreground group-open:hidden">Ver itens</span>
            <span className="hidden text-xs text-muted-foreground group-open:inline">Recolher</span>
          </span>
          <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground group-open:rotate-180" aria-hidden="true" />
        </summary>
        {order.items?.length ? <ul aria-label={`Itens do pedido ${order.number}`} className="divide-y divide-border border-t border-border px-3">
          {order.items.map((item, index) => <li key={index} className="py-3 text-sm">
            <p className="break-words font-medium">{item.description.trim() || 'Produto sem descrição'}</p>
            {item.sku && <p className="break-all text-xs text-muted-foreground">SKU {item.sku}</p>}
            <div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-3">
              <span className="text-muted-foreground">Qtd. <strong className="text-foreground">{quantityFormat.format(item.quantity)}</strong> × {formatCurrency(item.unitPriceCents / 100)}</span>
              <strong className="tabular-nums"><span className="sr-only">Subtotal </span>{formatCurrency(item.lineTotalCents / 100)}</strong>
            </div>
          </li>)}
        </ul> : <p className="border-t border-border px-3 py-3 text-sm text-muted-foreground">O detalhamento dos itens deste pedido está indisponível.</p>}
      </details>
    </li>)}
  </ul>
}
