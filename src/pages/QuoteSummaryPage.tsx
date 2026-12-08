import React, { useState, useEffect, useRef } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import Layout from '../components/layout/Layout'
import QuoteSummary from '../components/quote/QuoteSummary'
import { useCart } from '../context/CartContext'
import { Button } from '@/components/ui/button'
import { shareCompleteQuoteWithSavedQuote } from '../utils/pdf/exportFunctions'
import { saveQuote } from '../services/quoteService'
import { priceProducts, quoteSavings, unitPrice } from '../services/customerPricing'
import { useCustomerAuth } from '../context/CustomerAuthContext'
import { fetchCodePriceMapping, fetchProducts, isCatalogProductActive } from '../services/sheetService'
import { Product, QuoteData } from '../types'
import { useToast } from '@/hooks/use-toast'
import { CheckCircle } from 'lucide-react'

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
  const [isLoading, setIsLoading] = useState(true)
  const [isSending, setIsSending] = useState(false)
  const [shareReady, setShareReady] = useState<{ quote: QuoteData; until: number } | null>(null)
  const [saveError, setSaveError] = useState(false)
  const [unavailable, setUnavailable] = useState<string[]>([])
  const [retrySave, setRetrySave] = useState(0)
  const [originalProducts, setOriginalProducts] = useState<Product[]>([])
  const [appliedCode, setAppliedCode] = useState('')
  const pricingKey = `${user?.id ?? 'visitante'}:${tier}`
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
        toast({
          title: (
            <div className="flex items-center gap-2">
              <div className="flex items-center justify-center w-6 h-6 rounded-full bg-green-100/50 mr-1 shadow-inner">
                <CheckCircle className="h-4 w-4 text-green-600" />
              </div>
              <span className="text-slate-800 text-base font-semibold tracking-wide drop-shadow-sm">
                Orçamento Salvo!
              </span>
            </div>
          ),
          description: (
            <div className="mt-1 ml-9 text-slate-600 font-medium">
              Orçamento <span className="text-green-700 font-bold">#{quote.number}</span> foi salvo com sucesso. Agora envie pelo WhatsApp para XP.
            </div>
          ),
          className: "bg-white/40 backdrop-blur-xl border border-white/60 shadow-[0_8px_30px_rgb(0,0,0,0.12)] rounded-xl ring-1 ring-white/50",
        })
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
  }, [authLoading, user?.id, tier, retrySave])

  // Redirect to catalog if cart is empty
  useEffect(() => {
    if (cartItems.length === 0) {
      navigate(catalogPath)
    }
  }, [cartItems, navigate, catalogPath])

  const handleShareWhatsApp = async () => {
    if (isSending || !savedQuote || savedPricingKey !== pricingKey) return
    try {
      setIsSending(true)
      const recentlyChecked = shareReady?.quote === savedQuote && shareReady.until > Date.now()
      if (!recentlyChecked) {
        if (user && await checkPriceTier() !== tier) {
          toast({ title: 'Sua tabela foi atualizada', description: 'Confira o novo total antes de enviar.' })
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
          setSavedQuote(null)
          setRetrySave(value => value + 1)
          toast({ title: 'Os preços do catálogo foram atualizados', description: 'Confira o novo total antes de enviar.' })
          return
        }
        setOriginalProducts(baseProducts)
        // Alguns navegadores exigem um novo gesto após uma consulta à rede.
        if (!navigator.userActivation?.isActive) {
          setShareReady({ quote: savedQuote, until: Date.now() + 10_000 })
          return
        }
      }
      setShareReady(null)
      await shareCompleteQuoteWithSavedQuote(savedQuote, savedQuote.items)
      navigate(thankYouPath)
    } catch (error) {
      console.error('Erro ao compartilhar orçamento:', error)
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
            disabled={!savedQuote || isSending}
            className="btn-accent h-8 px-3 text-xs md:h-9 md:px-4 md:text-sm rounded-md"
          >
            {shareLabel}
          </Button>
        </div>

        {savedQuote && <>
          <div className="mb-6">
            <h1 className="text-2xl font-bold">Orçamento #{savedQuote.number}</h1>
            <p className="text-muted-foreground">Data: {new Date(savedQuote.date).toLocaleDateString('pt-BR')}</p>
          </div>
          <QuoteSummary
            items={savedQuote.items}
            comparison={(user ? tier < 5 : appliedCode) ? quoteSavings(savedQuote.items, originalProducts) : null}
            discountLabel={user ? 'Desconto da sua tabela' : 'Desconto do código'}
          />
        </>}

        <div className="mt-8 flex justify-center">
          <Button
            onClick={handleShareWhatsApp}
            disabled={!savedQuote || isSending}
            className="btn-accent"
          >
            {shareLabel}
          </Button>
        </div>
      </div>
    </Layout>
  )
}

export default QuoteSummaryPage

