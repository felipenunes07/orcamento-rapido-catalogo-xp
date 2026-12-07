import type { Product } from '../types'

// Spreadsheet ID from the provided URL
const SPREADSHEET_ID = '1qAuw2ebWPJmcy_gl4Qf48GfmnSGLZumDfs62fpG2BGA'
const SHEET_NAME = 'CATÁLOGO'
const CODE_PRICE_SHEET_NAME = 'CODIGOPREÇO'
// Aba de baterias (identificada pelo gid da URL da planilha)
const BATERIA_SHEET_GID = '1316894528'

// Using a public access approach instead of API key
export async function fetchProducts(): Promise<Product[]> {
  return fetchProductsFromSheet(
    `https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/gviz/tq?tqx=out:csv&sheet=${SHEET_NAME}`,
    'product'
  )
}

// Busca os produtos da aba de baterias
export async function fetchBateriaProducts(): Promise<Product[]> {
  return fetchProductsFromSheet(
    `https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/gviz/tq?tqx=out:csv&gid=${BATERIA_SHEET_GID}`,
    'bateria'
  )
}

async function fetchProductsFromSheet(
  requestUrl: string,
  idPrefix: string
): Promise<Product[]> {
  try {
    // Using the public export CSV approach which doesn't require API key
    console.log('Buscando dados de:', requestUrl)

    const response = await fetch(requestUrl)

    if (!response.ok) {
      throw new Error(
        `Falha ao buscar dados da planilha: ${response.status} ${response.statusText}`
      )
    }

    const csvText = await response.text()
    console.log('CSV texto recebido:', csvText.substring(0, 200)) // Log primeiros 200 caracteres

    const products = parseCatalogCsv(csvText, idPrefix)

    console.log('Produtos carregados:', products.length)
    return products
  } catch (error) {
    console.error('Erro ao buscar produtos:', error)
    throw error
  }
}

// O CSV publicado omite os nomes das colunas E e H em algumas abas.
export function parseCatalogCsv(csvText: string, idPrefix = 'product'): Product[] {
  const rows = csvText.split('\n').filter(row => row.trim())
  if (!rows.length) return []
  const headers = parseCSVRow(rows[0])
  const normalized = headers.map(normalizeKey)
  const skuIndex = normalized.indexOf('sku')
  const modelIndex = normalized.indexOf('modelo')
  const colorIndex = normalized.indexOf('cor')
  const qualityIndex = normalized.indexOf('qualidade')
  const activeIndex = normalized.indexOf('ativo')
  const imageIndex = normalized.indexOf('imagem')
  const knownLayout = skuIndex === 0 && modelIndex === 1 && qualityIndex === 3 && activeIndex === 6
  const namedBase = normalized.findIndex(header => ['valor', 'preco', 'valor +5', 'preco +5', 'mais 5', '+5'].includes(header))
  const baseIndex = namedBase >= 0 ? namedBase : knownLayout && !headers[4] ? 4 : -1
  if (skuIndex < 0 || modelIndex < 0 || baseIndex < 0) {
    throw new Error('A planilha do catálogo não contém a coluna de preço padrão +5.')
  }
  const namedPromo = normalized.findIndex(header => ['promocao', 'promo', 'parceiro', 'preco parceiro', 'preco de parceiro'].includes(header))
  const promoIndex = namedPromo >= 0 ? namedPromo : knownLayout && !headers[7] ? 7 : -1

  const products: Product[] = []
  for (let i = 1; i < rows.length; i++) {
    const row = parseCSVRow(rows[i])
    const sku = row[skuIndex]
    const modelo = row[modelIndex]
    const valor = normalizeCurrencyToNumber(row[baseIndex])
    if (!sku || !modelo || !valor || valor < 0) continue
    const promo = normalizeCurrencyToNumber(row[promoIndex])
    const allColumns = Object.fromEntries(headers.flatMap((header, column) => header ? [[header, row[column] ?? '']] : []))
    products.push({ id: `${idPrefix}-${i}`, sku, modelo, cor: row[colorIndex] || '-', qualidade: row[qualityIndex] || '-',
      valor, promocao: promo && promo > 0 ? promo : undefined, ativo: row[activeIndex], imagem: row[imageIndex], allColumns })
  }
  return products
}

// Lê a aba CODIGOPREÇO e retorna um mapa: código -> referência de coluna de preço
export async function fetchCodePriceMapping(): Promise<Record<string, string>> {
  const requestUrl = `https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/gviz/tq?tqx=out:csv&sheet=${CODE_PRICE_SHEET_NAME}`
  console.log('Buscando mapeamento de código/preço em:', requestUrl)

  const response = await fetch(requestUrl)
  if (!response.ok) {
    throw new Error(
      `Falha ao buscar CODIGOPREÇO: ${response.status} ${response.statusText}`
    )
  }

  const csvText = await response.text()
  const rows = csvText.split('\n').filter((row) => row.trim() !== '')
  if (rows.length <= 1) return {}

  const headers = parseCSVRow(rows[0])
  const indexCodigo = findHeaderIndex(headers, ['codigo', 'código'])
  const indexColunaPreco = findHeaderIndex(headers, ['coluna preço', 'coluna preco', 'preco', 'preço'])

  if (indexCodigo === -1 || indexColunaPreco === -1) {
    console.warn('Cabeçalhos de CODIGOPREÇO não encontrados:', headers)
    return {}
  }

  const mapping: Record<string, string> = {}
  for (let i = 1; i < rows.length; i++) {
    const row = parseCSVRow(rows[i])
    if (!row || row.length === 0) continue
    const code = (row[indexCodigo] || '').trim()
    const priceRef = (row[indexColunaPreco] || '').trim()
    if (!code || !priceRef) continue
    mapping[normalizeKey(code)] = priceRef
  }

  console.log('Total de códigos carregados:', Object.keys(mapping).length)
  return mapping
}

// Helpers adicionais usados no mapeamento de códigos
function normalizeKey(value: string): string {
  return removeDiacritics(value).toLowerCase().trim()
}

function findHeaderIndex(headers: string[], candidates: string[]): number {
  const normalizedCandidates = candidates.map((c) => normalizeKey(c))
  for (let i = 0; i < headers.length; i++) {
    const h = normalizeKey(headers[i])
    if (normalizedCandidates.some((c) => h.includes(c))) return i
  }
  return -1
}

function removeDiacritics(input: string): string {
  return input.normalize('NFD').replace(/\p{Diacritic}/gu, '')
}

// Helper function to parse CSV row with proper handling of quoted values
function parseCSVRow(row: string): string[] {
  const result = []
  let inQuotes = false
  let currentValue = ''

  for (let i = 0; i < row.length; i++) {
    const char = row[i]

    if (char === '"') {
      inQuotes = !inQuotes
    } else if (char === ',' && !inQuotes) {
      result.push(removeQuotes(currentValue))
      currentValue = ''
    } else {
      currentValue += char
    }
  }

  // Add the last value
  result.push(removeQuotes(currentValue))

  return result
}

// Helper to remove quotes from CSV values
function removeQuotes(value: string): string {
  return value.replace(/^"(.*)"$/, '$1').trim()
}

// Helper: normaliza texto monetário (ex.: "R$\u00A015,00") para número (15.00)
function normalizeCurrencyToNumber(
  input: string | undefined | null
): number | null {
  if (!input || typeof input !== 'string') return null
  const cleaned = input
    .replace(/R\$/gi, '') // remove R$
    .replace(/[\s\u00A0]/g, '') // remove espaços normais e NBSP
    .replace(/[A-Za-z]/g, '') // remove letras restantes
    .replace(/\./g, '') // remove pontos de milhar
    .replace(',', '.') // vírgula -> ponto
  const value = parseFloat(cleaned)
  return Number.isFinite(value) ? value : null
}
