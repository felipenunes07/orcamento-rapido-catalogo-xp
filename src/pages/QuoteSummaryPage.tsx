import React, { useState, useEffect, useRef } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Bell, BellRing } from 'lucide-react'
import Layout from '../components/layout/Layout'
import QuoteSummary from '../components/quote/QuoteSummary'
import CampaignCoupon from '../components/quote/CampaignCoupon'
import { useCart } from '../context/CartContext'
import { Button } from '@/components/ui/button'
import { shareCompleteQuoteWithSavedQuote } from '../utils/pdf/exportFunctions'
import { pendingCampaignQuote, saveQuote } from '../services/quoteService'
import { priceProducts, quoteSavings, quoteTotal, unitPrice } from '../services/customerPricing'
import { useCustomerAuth } from '../context/CustomerAuthContext'
import { fetchCodePriceMapping, fetchProducts, isCatalogProductActive } from '../services/sheetService'
import { Product, QuoteData } from '../types'
import { previewCoupon, recordCouponUse } from '../services/catalogAccount'
import { verifyQuoteCoupon } from '../services/quoteCoupon'
import { useToast } from '@/hooks/use-toast'

interface QuoteSummaryPageProps {
  // Função que busca os produtos originais (catálogo de telas/doc ou de baterias)
  fetchProductsFn?: () => Promise<Product[]>
  // Caminho do catálogo de origem (para voltar/redirecionar)
  catalogPath?: string
  // Caminho da página de agradecimento
  thankYouPath?: string
}

const QuoteSummaryPage: React.FC<QuoteSummaryPageProps> = ({
  fetchProductsFn = fetchProducts,
  catalogPath = '/catalogo',
  thankYouPath = '/obrigado',
}) => {
  const { cartItems, updateProductPrices, removeFromCart } = useCart()
  const { user, tier, profileError, activeCoupon, couponBusy, loading: authLoading, checkAccountPricing } = useCustomerAuth()
  const navigate = useNavigate()
  const [savedQuote, setSavedQuote] = useState<QuoteData | null>(null)
  const catalog = catalogPath === '/baterias' ? 'baterias' : 'telas'
  const [couponError, setCouponError] = useState('')
  const [couponNotice, setCouponNotice] = useState('')
  const previousCoupon = useRef(activeCoupon?.code)
  const [isLoading, setIsLoading] = useState(true)
  const [urgent, setUrgent] = useState(false)
  const [isSending, setIsSending] = useState(false)
  const [shareReady, setShareReady] = useState<{ quote: QuoteData; until: number } | null>(null)
  const [saveError, setSaveError] = useState(false)
  const [unavailable, setUnavailable] = useState<string[]>([])
  const [retrySave, setRetrySave] = useState(0)
  const [originalProducts, setOriginalProducts] = useState<Product[]>([])
  const [appliedCode, setAppliedCode] = useState('')
  const cartKey = JSON.stringify(cartItems.map(item => [item.product.sku, item.quantity]))
  const selectionKey = activeCoupon ? JSON.stringify([activeCoupon.code, activeCoupon.column, activeCoupon.endsAt]) : ''
  const pricingKey = `${user?.id ?? 'visitante'}:${tier}:${cartKey}:${selectionKey}`
  const [savedPricingKey, setSavedPricingKey] = useState('')
  const { toast } = useToast()
  const activeQuote = useRef<QuoteData | null>(null)

  useEffect(() => {
    if (previousCoupon.current && previousCoupon.current !== activeCoupon?.code) {
      setCouponNotice(`O cupom ${previousCoupon.current} deixou de valer neste orçamento. Confira o total atualizado.`)
    } else if (activeCoupon) setCouponNotice('')
    previousCoupon.current = activeCoupon?.code
  }, [activeCoupon?.code])

  useEffect(() => {
    activeQuote.current = savedPricingKey === pricingKey ? savedQuote : null
    return () => { activeQuote.current = null }
  }, [pricingKey, savedPricingKey, savedQuote])

  const loadQuotePrices = async () => {
    const code = user ? '' : localStorage.getItem('appliedCode') || ''
    const [baseProducts, mapping] = await Promise.all([fetchProductsFn(), code ? fetchCodePriceMapping() : Promise.resolve({})])
    const available = baseProducts.filter(isCatalogProductActive)
    const products = priceProducts(available, Boolean(user), tier, code, mapping)
    const catalogProducts = activeCoupon ? priceProducts(available, true, tier, '', {}, activeCoupon.column) : products
    const bySku = new Map(products.map(product => [product.sku, product]))
    const catalogPrices = new Map(catalogProducts.map(product => [product.sku, product]))
    const missing = cartItems.filter(item => !bySku.has(item.product.sku))
    const pricedItems = cartItems.flatMap(item => {
      const product = bySku.get(item.product.sku)
      return product ? [{ ...item, product }] : []
    })
    const netItems = pricedItems.map(item => ({ ...item, product: catalogPrices.get(item.product.sku)! }))
    return { baseProducts, code, bySku, catalogProducts, pricedItems, missing, expectedCents: Math.round(quoteTotal(netItems) * 100) }
  }

  // O resumo parte dos preços permanentes. O servidor confirma a economia da tabela do cupom.
  useEffect(() => {
    if (authLoading) return
    let active = true
    setIsLoading(true)
    setSavedQuote(null)
    setSaveError(false)
    setCouponError('')
    setUnavailable([])
    const saveQuoteOnLoad = async () => {
      if (!cartItems.length) return

      try {
        const { baseProducts, code, catalogProducts, pricedItems, missing, expectedCents } = await loadQuotePrices()
        if (!active) return
        setOriginalProducts(baseProducts)
        setAppliedCode(code)
        if (missing.length) {
          setUnavailable(missing.map(item => item.product.id))
          return
        }
        let quote: QuoteData
        updateProductPrices(catalogProducts)
        if (user && activeCoupon) {
          const offer = await previewCoupon(user.id, catalog, activeCoupon.code, pricedItems)
          if (!active) return
          verifyQuoteCoupon(pricedItems, offer, activeCoupon.code)
          if (offer.totalCents !== expectedCents) throw new Error('A tabela mudou. Atualize o orçamento para conferir os preços.')
          const attempt = pendingCampaignQuote(user.id, catalog, pricedItems, offer)
          quote = attempt.restore() ?? await saveQuote(pricedItems, offer)
          if (!active) return
          attempt.remember(quote)
          const recorded = await recordCouponUse(user.id, catalog, quote, offer)
          verifyQuoteCoupon(quote.items, recorded, activeCoupon.code)
          if (!recorded.useId || recorded.quoteProof !== offer.quoteProof || recorded.totalCents !== expectedCents) {
            throw new Error('Confira o cupom novamente antes de enviar.')
          }
          attempt.clear()
        } else {
          quote = await saveQuote(pricedItems)
        }
        if (!active) return
        setSavedQuote(quote)
        setSavedPricingKey(pricingKey)
      } catch (error) {
        if (!active) return
        console.error('[QuoteSummary] Error saving quote:', error)
        setSaveError(true)
        if (activeCoupon) setCouponError(error instanceof Error ? error.message : 'Não foi possível validar o cupom.')
        toast({
          title: 'Erro ao salvar orçamento',
          description: 'Não foi possível salvar o orçamento. Tente novamente.',
          variant: 'destructive',
        })
      } finally {
        if (active) setIsLoading(false)
      }
    }

    void saveQuoteOnLoad()
    return () => { active = false }
  }, [authLoading, pricingKey, retrySave])

  // Redirect to catalog if cart is empty
  useEffect(() => {
    if (cartItems.length === 0) {
      navigate(catalogPath)
    }
  }, [cartItems, navigate, catalogPath])

  const handleShareWhatsApp = async () => {
    if (isSending || couponBusy || couponError || !savedQuote || savedPricingKey !== pricingKey) return
    try {
      setIsSending(true)
      const recentlyChecked = !user && shareReady?.quote === savedQuote && shareReady.until > Date.now()
      if (!recentlyChecked) {
        if (user) {
          const current = await checkAccountPricing()
          const currentKey = current.coupon ? JSON.stringify([current.coupon.code, current.coupon.column, current.coupon.endsAt]) : ''
          if (current.tier !== tier || currentKey !== selectionKey) {
            toast({ title: 'Os preços foram atualizados', description: 'Confira o novo total antes de enviar.' })
            return
          }
        }
        const { baseProducts, bySku, code, missing, expectedCents } = await loadQuotePrices()
        if (activeQuote.current !== savedQuote) return
        if (missing.length) {
          setShareReady(null)
          setSavedQuote(null)
          setUnavailable(missing.map(item => item.product.id))
          return
        }
        if (code !== appliedCode || expectedCents !== Math.round(savedQuote.total * 100) || savedQuote.items.some(item => {
          const current = bySku.get(item.product.sku)
          return !current || unitPrice(current) !== unitPrice(item.product)
        })) {
          setShareReady(null)
          setCouponNotice('Os preços mudaram. Confira o novo total antes de enviar.')
          setSavedQuote(null)
          setRetrySave(value => value + 1)
          toast({ title: 'Os preços do catálogo foram atualizados', description: 'Confira o novo total antes de enviar.' })
          return
        }
        setOriginalProducts(baseProducts)
        // Alguns navegadores exigem um novo gesto após uma consulta à rede.
        if (savedQuote.coupon && user) {
          const current = await recordCouponUse(user.id, catalog, savedQuote, savedQuote.coupon, true)
          verifyQuoteCoupon(savedQuote.items, current, savedQuote.coupon.code)
          if (current.totalCents !== savedQuote.coupon.totalCents || current.quoteProof !== savedQuote.coupon.quoteProof) {
            throw new Error('O benefício mudou. Confira o novo desconto antes de enviar.')
          }
          if (activeQuote.current !== savedQuote) return
        }
        if (!user && !navigator.userActivation?.isActive) {
          setShareReady({ quote: savedQuote, until: Date.now() + 10_000 })
          return
        }
      }
      setShareReady(null)
      const shared = await shareCompleteQuoteWithSavedQuote(savedQuote, savedQuote.items, Boolean(user), urgent)
      if (shared !== false) navigate(thankYouPath)
    } catch (error) {
      console.error('Erro ao compartilhar orçamento:', error)
      if (user && savedQuote.coupon && activeQuote.current === savedQuote) {
        pendingCampaignQuote(user.id, catalog, savedQuote.items, savedQuote.coupon).remember(savedQuote)
        setCouponError(error instanceof Error ? error.message : 'Não foi possível validar o cupom.')
      }
      toast({ title: 'Orçamento não enviado', description: 'Confira a conexão e tente novamente.', variant: 'destructive' })
    } finally {
      setIsSending(false)
    }
  }

  if (cartItems.length === 0) {
    return null // Will redirect via useEffect
  }

  if (authLoading || isLoading || (savedQuote && savedPricingKey !== pricingKey)) {
    return (
      <Layout>
        <div className="container-custom py-8 text-center">
          <p>Salvando orçamento...</p>
        </div>
      </Layout>
    )
  }

  const shareLabel = isSending ? 'Preparando…' : shareReady?.quote === savedQuote ? 'Abrir WhatsApp' : 'Enviar via WhatsApp'

  return (
    <Layout>
      <div className="container-custom py-8 bg-background">
        {profileError && <p role="status" className="mb-3 text-sm text-amber-700">{profileError}</p>}
        {unavailable.length > 0 && <div role="alert" className="mb-4 rounded-lg border border-amber-300 p-3">
          <p>Estes itens não estão mais disponíveis para orçamento: {cartItems.filter(item => unavailable.includes(item.product.id)).map(item => item.product.modelo).join(', ')}.</p>
          <Button variant="outline" onClick={() => {
            unavailable.forEach(removeFromCart)
            setRetrySave(value => value + 1)
          }}>Remover itens indisponíveis e atualizar orçamento</Button>
        </div>}
        {saveError && <div role="status" className="mb-4 text-red-600">
          Não foi possível atualizar os preços e salvar. Volte ao catálogo ou tente novamente.
          <Button variant="outline" onClick={() => setRetrySave(value => value + 1)}>Tentar novamente</Button>
        </div>}
        {user && <CampaignCoupon key={user.id} quoteNumber={savedQuote?.coupon ? savedQuote.number : undefined} disabled={isSending} />}
        <label className={`mb-4 flex cursor-pointer items-center gap-3 rounded-2xl border p-3.5 sm:p-4 ${urgent ? 'border-amber-400 bg-amber-50 dark:bg-amber-950/40' : 'border-border bg-card'}`}>
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300" aria-hidden="true">
            {urgent ? <BellRing size={20} /> : <Bell size={20} />}
          </span>
          <span className="min-w-0 flex-1"><strong className="block text-sm">Preciso de envio hoje</strong>
            <span className="block text-xs leading-relaxed text-muted-foreground sm:text-sm">{urgent ? 'Urgência marcada. A equipe confirma o despacho.' : 'Peça prioridade na separação. O despacho depende de confirmação.'}</span></span>
          <input type="checkbox" aria-label="Preciso de envio hoje" checked={urgent} disabled={isSending} onChange={event => setUrgent(event.target.checked)} className="peer sr-only" />
          <span aria-hidden="true" className="relative h-6 w-11 shrink-0 rounded-full bg-slate-400 after:absolute after:left-1 after:top-1 after:size-4 after:rounded-full after:bg-white after:shadow-sm after:transition-transform peer-checked:bg-amber-700 peer-checked:after:translate-x-5 peer-focus-visible:ring-2 peer-focus-visible:ring-blue-600 peer-focus-visible:ring-offset-2" />
        </label>
        <div className="mb-6 flex items-center justify-between gap-3">
          <Link to={catalogPath} className="text-accent hover:underline">
            ← Voltar ao catálogo
          </Link>

          {/* Botão WhatsApp no topo para facilitar em orçamentos longos */}
          <Button
            onClick={handleShareWhatsApp}
            size="sm"
            disabled={!savedQuote || isSending || couponBusy || Boolean(couponError)}
            className="btn-accent min-h-11 rounded-xl px-4 text-sm font-semibold"
          >
            {shareLabel}
          </Button>
        </div>


        {couponNotice && <p role="status" className="mb-3 text-sm text-amber-700">{couponNotice}</p>}
        {couponError && <div role="alert" className="mb-3 flex flex-wrap items-center gap-3 text-sm text-destructive">
          {couponError}
          {!saveError && <Button variant="outline" onClick={() => setRetrySave(value => value + 1)}>Conferir orçamento novamente</Button>}
        </div>}

        {savedQuote && <>
          <div className="mb-6">
            <h1 className="text-2xl font-bold">Orçamento #{savedQuote.number}</h1>
            <p className="text-muted-foreground">Salvo em {new Date(savedQuote.date).toLocaleDateString('pt-BR')}</p>
          </div>
          <QuoteSummary
            items={savedQuote.items}
            coupon={savedQuote.coupon}
            comparison={(user ? tier !== 5 : appliedCode) ? quoteSavings(savedQuote.items, originalProducts) : null}
            discountLabel={user ? 'Seu desconto' : 'Desconto do código'}
          />
        </>}

        <div className="mt-8 flex justify-center">
          <Button
            onClick={handleShareWhatsApp}
            disabled={!savedQuote || isSending || couponBusy || Boolean(couponError)}
            className="btn-accent"
          >
            {shareLabel}
          </Button>
        </div>
      </div>
    </Layout>
  )
}

export default function QuoteSummaryRoute(props: QuoteSummaryPageProps) {
  const { user } = useCustomerAuth()
  return <QuoteSummaryPage key={`${user?.id ?? 'visitante'}:${props.catalogPath ?? '/catalogo'}`} {...props} />
}

