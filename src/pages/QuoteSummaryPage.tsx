import React, { useState, useEffect } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import Layout from '../components/layout/Layout'
import QuoteSummary from '../components/quote/QuoteSummary'
import { useCart } from '../context/CartContext'
import { Button } from '@/components/ui/button'
import { shareCompleteQuoteWithSavedQuote } from '../utils/pdf/exportFunctions'
import { saveQuote } from '../services/quoteService'
import { priceProducts } from '../services/customerPricing'
import { useCustomerAuth } from '../context/CustomerAuthContext'
import { fetchCodePriceMapping, fetchProducts } from '../services/sheetService'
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
  const { cartItems, updateProductPrices } = useCart()
  const { user, tier, loading: authLoading } = useCustomerAuth()
  const navigate = useNavigate()
  const [savedQuote, setSavedQuote] = useState<QuoteData | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isSending, setIsSending] = useState(false)
  const [saveError, setSaveError] = useState(false)
  const [retrySave, setRetrySave] = useState(0)
  const [originalProducts, setOriginalProducts] = useState<Product[]>([])
  const [appliedCode, setAppliedCode] = useState<string>('')
  const { toast } = useToast()

  // Salvar orçamento no Supabase ao entrar na página
  useEffect(() => {
    if (authLoading) return
    let active = true
    setIsLoading(true)
    setSavedQuote(null)
    setSaveError(false)
    const saveQuoteOnLoad = async () => {
      if (!cartItems.length) return

      try {
        const [baseProducts, mapping] = await Promise.all([fetchProductsFn(), user ? Promise.resolve({}) : fetchCodePriceMapping()])
        if (!active) return
        const code = user ? '' : localStorage.getItem('appliedCode') || ''
        const products = priceProducts(baseProducts, Boolean(user), tier, code, mapping)
        const pricedItems = cartItems.map(item => {
          const product = products.find(p => p.sku === item.product.sku)
          if (!product) throw new Error('Produto indisponível. Volte ao catálogo para atualizar seu orçamento.')
          return { ...item, product }
        })
        updateProductPrices(products)
        const quote = await saveQuote(pricedItems)
        if (!active) return
        setSavedQuote(quote)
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

  // Carregar produtos originais para calcular desconto
  useEffect(() => {
    const loadOriginalProducts = async () => {
      try {
        const products = await fetchProductsFn()
        setOriginalProducts(products)

        // Verificar se há código aplicado no localStorage
        const savedCode = localStorage.getItem('appliedCode')
        if (savedCode) {
          setAppliedCode(savedCode)
        }
      } catch (error) {
        console.error('Error loading original products:', error)
      }
    }

    loadOriginalProducts()
  }, [])

  // Redirect to catalog if cart is empty
  useEffect(() => {
    if (cartItems.length === 0) {
      navigate(catalogPath)
    }
  }, [cartItems, navigate, catalogPath])

  const handleShareWhatsApp = async () => {
    if (!savedQuote) return
    try {
      setIsSending(true)
      await shareCompleteQuoteWithSavedQuote(savedQuote, savedQuote.items)
      navigate(thankYouPath)
    } catch (error) {
      console.error('Erro ao compartilhar orçamento:', error)
    } finally {
      setIsSending(false)
    }
  }

  // Calcular total original (sem desconto)
  const calculateOriginalTotal = () => {
    if (originalProducts.length === 0) return 0

    return cartItems.reduce((sum, item) => {
      // Encontrar o produto original
      const originalProduct = originalProducts.find(
        (p) => p.sku === item.product.sku
      )
      if (!originalProduct) return sum

      // Usar o preço original (sem desconto aplicado)
      const unitPrice =
        originalProduct.promocao && originalProduct.promocao > 0
          ? Math.min(originalProduct.valor, originalProduct.promocao)
          : originalProduct.valor

      return sum + unitPrice * item.quantity
    }, 0)
  }

  if (cartItems.length === 0) {
    return null // Will redirect via useEffect
  }

  if (authLoading || isLoading) {
    return (
      <Layout>
        <div className="container-custom py-8 text-center">
          <p>Salvando orçamento...</p>
        </div>
      </Layout>
    )
  }

  return (
    <Layout>
      <div className="container-custom py-8 bg-background">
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
            {isSending ? 'Enviando...' : 'Enviar via WhatsApp'}
          </Button>
        </div>

        <div className="mb-6">
          <h1 className="text-2xl font-bold">Orçamento #{savedQuote?.number}</h1>
          <p className="text-muted-foreground">
            Data: {new Date().toLocaleDateString('pt-BR')}
          </p>
        </div>

        <QuoteSummary
          items={savedQuote?.items || cartItems}
          appliedCode={user ? '' : appliedCode}
          originalTotal={calculateOriginalTotal()}
        />

        <div className="mt-8 flex justify-center">
          <Button
            onClick={handleShareWhatsApp}
            disabled={!savedQuote || isSending}
            className="btn-accent"
          >
            {isSending ? 'Enviando...' : 'Enviar via WhatsApp'}
          </Button>
        </div>
      </div>
    </Layout>
  )
}

export default QuoteSummaryPage

