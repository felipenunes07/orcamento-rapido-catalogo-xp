import React, { useState, useEffect, useRef } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import Layout from '../components/layout/Layout'
import QuoteSummary from '../components/quote/QuoteSummary'
import CampaignCoupon from '../components/quote/CampaignCoupon'
import { useCart } from '../context/CartContext'
import { Button } from '@/components/ui/button'
import { shareCompleteQuoteWithSavedQuote } from '../utils/pdf/exportFunctions'
import { pendingCampaignQuote, saveQuote } from '../services/quoteService'
import { priceProducts, quoteSavings, unitPrice } from '../services/customerPricing'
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
  const { user, tier, profileError, loading: authLoading, checkPriceTier } = useCustomerAuth()
  const navigate = useNavigate()
  const [savedQuote, setSavedQuote] = useState<QuoteData | null>(null)
  const [campaignQuote, setCampaignQuote] = useState<{ baseId: string; quote: QuoteData } | null>(null)
  const pendingCoupon = useRef<{ baseId: string; quote: QuoteData } | null>(null)
  const couponLock = useRef(false)
  const [couponBusy, setCouponBusy] = useState(false)
  const [couponError, setCouponError] = useState('')
  const catalog = catalogPath === '/baterias' ? 'baterias' : 'telas'
  const visibleQuote = campaignQuote && campaignQuote.baseId === savedQuote?.id ? campaignQuote.quote : savedQuote
  const [isLoading, setIsLoading] = useState(true)
  const [isSending, setIsSending] = useState(false)
  const [shareReady, setShareReady] = useState<{ quote: QuoteData; until: number } | null>(null)
  const [saveError, setSaveError] = useState(false)
  const [unavailable, setUnavailable] = useState<string[]>([])
  const [retrySave, setRetrySave] = useState(0)
  const [originalProducts, setOriginalProducts] = useState<Product[]>([])
  const [appliedCode, setAppliedCode] = useState('')
  const cartKey = JSON.stringify(cartItems.map(item => [item.product.sku, item.quantity]))
  const pricingKey = `${user?.id ?? 'visitante'}:${tier}:${cartKey}`
  const [savedPricingKey, setSavedPricingKey] = useState('')
  const { toast } = useToast()
  const activeQuote = useRef<QuoteData | null>(null)

  useEffect(() => {
    activeQuote.current = savedPricingKey === pricingKey ? savedQuote : null
    return () => { activeQuote.current = null }
  }, [pricingKey, savedPricingKey, savedQuote])

  const loadQuotePrices = async () => {
    const code = user ? '' : localStorage.getItem('appliedCode') || ''
    const [baseProducts, mapping] = await Promise.all([fetchProductsFn(), code ? fetchCodePriceMapping() : Promise.resolve({})])
    const products = priceProducts(baseProducts.filter(isCatalogProductActive), Boolean(user), tier, code, mapping)
    return { baseProducts, code, products, bySku: new Map(products.map(product => [product.sku, product])) }
  }

  // Salvar orçamento no Supabase ao entrar na página
  useEffect(() => {
    if (authLoading) return
    let active = true
    setIsLoading(true)
    setSavedQuote(null)
    setSaveError(false)
    setUnavailable([])
    const saveQuoteOnLoad = async () => {
      if (!cartItems.length) return

      try {
        const { baseProducts, code, products, bySku } = await loadQuotePrices()
        if (!active) return
        setOriginalProducts(baseProducts)
        setAppliedCode(code)
        const missing = cartItems.filter(item => !bySku.has(item.product.sku))
        if (missing.length) {
          setUnavailable(missing.map(item => item.product.id))
          return
        }
        const pricedItems = cartItems.map(item => ({ ...item, product: bySku.get(item.product.sku)! }))
        updateProductPrices(products)
        const quote = await saveQuote(pricedItems)
        if (!active) return
        setSavedQuote(quote)
        setSavedPricingKey(pricingKey)
      } catch (error) {
        if (!active) return
        console.error('[QuoteSummary] Error saving quote:', error)
        setSaveError(true)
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
  }, [authLoading, user?.id, tier, retrySave, cartKey])

  const applyCoupon = async (code: string) => {
    const base = savedQuote
    if (!user || !base || couponLock.current || isSending || base !== activeQuote.current) return
    couponLock.current = true
    setCouponBusy(true)
    setCouponError('')
    setShareReady(null)
    try {
      const offer = await previewCoupon(user.id, catalog, code, base.items)
      verifyQuoteCoupon(base.items, offer, code)
      if (base !== activeQuote.current) return
      const pending = pendingCoupon.current
      const sameOffer = pending?.baseId === base.id && pending.quote.coupon?.code === offer.code &&
        pending.quote.coupon.discountCents === offer.discountCents && pending.quote.coupon.quoteProof === offer.quoteProof
      const attempt = pendingCampaignQuote(user.id, catalog, base.items, offer)
      const quote = sameOffer ? pending.quote : attempt.restore() ?? await saveQuote(base.items, offer)
      if (base !== activeQuote.current) return
      attempt.remember(quote)
      pendingCoupon.current = { baseId: base.id, quote }
      const recorded = await recordCouponUse(user.id, catalog, quote, offer)
      verifyQuoteCoupon(quote.items, recorded, code)
      if (recorded.totalCents !== offer.totalCents || recorded.quoteProof !== offer.quoteProof || !recorded.useId) {
        throw new Error('Confira o cupom novamente antes de enviar.')
      }
      attempt.clear()
      if (base === activeQuote.current) setCampaignQuote({ baseId: base.id, quote })
    } catch (cause) {
      if (base === activeQuote.current) setCouponError(cause instanceof Error ? cause.message : 'Não foi possível aplicar o cupom.')
    } finally {
      couponLock.current = false
      setCouponBusy(false)
    }
  }

  // Redirect to catalog if cart is empty
  useEffect(() => {
    if (cartItems.length === 0) {
      navigate(catalogPath)
    }
  }, [cartItems, navigate, catalogPath])

  const handleShareWhatsApp = async () => {
    if (isSending || couponLock.current || couponError || !savedQuote || !visibleQuote || savedPricingKey !== pricingKey) return
    try {
      setIsSending(true)
      const recentlyChecked = !visibleQuote.coupon && shareReady?.quote === savedQuote && shareReady.until > Date.now()
      if (!recentlyChecked) {
        if (user && await checkPriceTier() !== tier) {
          toast({ title: 'Os preços foram atualizados', description: 'Confira o novo total antes de enviar.' })
          return
        }
        const { baseProducts, bySku, code } = await loadQuotePrices()
        if (activeQuote.current !== savedQuote) return
        const missing = cartItems.filter(item => !bySku.has(item.product.sku))
        if (missing.length) {
          setShareReady(null)
          setSavedQuote(null)
          setUnavailable(missing.map(item => item.product.id))
          return
        }
        if (code !== appliedCode || savedQuote.items.some(item => {
          const current = bySku.get(item.product.sku)
          return !current || unitPrice(current) !== unitPrice(item.product)
        })) {
          setShareReady(null)
          if (visibleQuote.coupon) setCouponError('Os preços mudaram. Aplique o cupom novamente para conferir o desconto.')
          setSavedQuote(null)
          setRetrySave(value => value + 1)
          toast({ title: 'Os preços do catálogo foram atualizados', description: 'Confira o novo total antes de enviar.' })
          return
        }
        setOriginalProducts(baseProducts)
        // Alguns navegadores exigem um novo gesto após uma consulta à rede.
        if (visibleQuote.coupon && user) {
          const current = await previewCoupon(user.id, catalog, visibleQuote.coupon.code, visibleQuote.items)
          verifyQuoteCoupon(visibleQuote.items, current, visibleQuote.coupon.code)
          if (current.totalCents !== visibleQuote.coupon.totalCents || current.quoteProof !== visibleQuote.coupon.quoteProof) {
            throw new Error('O benefício mudou. Confira o novo desconto antes de enviar.')
          }
          if (activeQuote.current !== savedQuote) return
        }
        if (!visibleQuote.coupon && !navigator.userActivation?.isActive) {
          setShareReady({ quote: savedQuote, until: Date.now() + 10_000 })
          return
        }
      }
      setShareReady(null)
      const shared = await shareCompleteQuoteWithSavedQuote(visibleQuote, visibleQuote.items)
      if (shared !== false) navigate(thankYouPath)
    } catch (error) {
      console.error('Erro ao compartilhar orçamento:', error)
      if (visibleQuote.coupon && activeQuote.current === savedQuote) setCouponError(error instanceof Error ? error.message : 'Não foi possível validar o cupom.')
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
        {saveError && <div role="alert" className="mb-4 text-red-600">
          Não foi possível atualizar os preços e salvar. Volte ao catálogo ou tente novamente.
          <Button variant="outline" onClick={() => setRetrySave(value => value + 1)}>Tentar novamente</Button>
        </div>}
        <div className="mb-6 flex items-center justify-between gap-3">
          <Link to={catalogPath} className="text-accent hover:underline">
            ← Voltar ao catálogo
          </Link>

          {/* Botão WhatsApp no topo para facilitar em orçamentos longos */}
          <Button
            onClick={handleShareWhatsApp}
            size="sm"
            disabled={!savedQuote || isSending || couponBusy || Boolean(couponError)}
            className="btn-accent h-8 px-3 text-xs md:h-9 md:px-4 md:text-sm rounded-md"
          >
            {shareLabel}
          </Button>
        </div>

        {visibleQuote && <>
          <div className="mb-6">
            <h1 className="text-2xl font-bold">Orçamento #{visibleQuote.number}</h1>
            <p className="text-muted-foreground">Salvo em {new Date(visibleQuote.date).toLocaleDateString('pt-BR')}</p>
          </div>
          {user && <CampaignCoupon key={user.id} accountId={user.id} coupon={visibleQuote.coupon} quoteNumber={visibleQuote.number}
            busy={couponBusy || isSending} error={couponError} onApply={applyCoupon}
            onRemove={() => { setCampaignQuote(null); setCouponError(''); setShareReady(null) }} />}
          <QuoteSummary
            items={visibleQuote.items}
            coupon={visibleQuote.coupon}
            comparison={(user ? tier !== 5 : appliedCode) ? quoteSavings(visibleQuote.items, originalProducts) : null}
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
  return <QuoteSummaryPage key={user?.id ?? 'visitante'} {...props} />
}

