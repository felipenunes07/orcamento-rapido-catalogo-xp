export const fetchCatalogAuth: typeof fetch = async (input, init) => {
  const response = await fetch(input, init)
  if (response.status === 408 || response.status === 429 || response.status >= 500) {
    const url = new URL(input instanceof Request ? input.url : String(input), globalThis.location?.origin)
    if (url.pathname === '/api/catalog-auth/auth/v1/token' && url.searchParams.get('grant_type') === 'refresh_token') {
      // O SDK preserva a sessão quando a renovação falha por um erro de transporte.
      throw new Error(`Renovação temporariamente indisponível (HTTP ${response.status}).`)
    }
  }
  return response
}
