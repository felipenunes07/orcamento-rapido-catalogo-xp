import assert from 'node:assert/strict'
import test from 'node:test'
import { fetchCatalogAuth } from '../src/integrations/supabase/sessionFetch.ts'

const tokenUrl = 'https://catalogo.invalid/api/catalog-auth/auth/v1/token'

test('a renovação trata falhas temporárias como recuperáveis e preserva a rejeição de uma sessão revogada', async t => {
  const refresh = new Request(tokenUrl + '?grant_type=refresh_token', { method: 'POST' })
  let status = 200
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status }))
  for (status of [408, 429, 500, 502, 503, 504]) {
    await assert.rejects(fetchCatalogAuth(refresh), /temporariamente indisponível/)
  }
  for (status of [200, 400, 401, 403]) {
    assert.equal((await fetchCatalogAuth(refresh)).status, status)
  }
  status = 429
  assert.equal((await fetchCatalogAuth(tokenUrl + '?grant_type=password')).status, 429)
})
