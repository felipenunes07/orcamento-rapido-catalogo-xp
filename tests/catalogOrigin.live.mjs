import assert from 'node:assert/strict'
import test from 'node:test'

const production = 'https://www.xpfactory.com.br'
const endpoint = `${production}/api/catalog-auth/functions/v1/catalog-password`

for (const origin of [production, 'https://xpfactory.com.br', 'https://orcamento-rapido-catalogo-xp.vercel.app', 'https://example.invalid']) {
  test(`origem do login publicado: ${origin}`, async () => {
    const allowed = origin !== 'https://example.invalid'
    const response = await fetch(endpoint, {
      method: 'OPTIONS',
      headers: { Origin: origin, 'Access-Control-Request-Method': 'POST' },
      signal: AbortSignal.timeout(10_000),
    })
    assert.equal(response.status, allowed ? 204 : 403)
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), allowed ? origin : null)
  })
}
