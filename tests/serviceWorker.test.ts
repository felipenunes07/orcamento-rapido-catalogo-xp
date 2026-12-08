import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'

const source = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8')
const origin = 'https://catalogo.example'

function worker({
  cached,
  fetch = () => Promise.reject(new Error('offline')),
  cacheUnavailable = false,
}: {
  cached?: Response
  fetch?: () => Promise<Response>
  cacheUnavailable?: boolean
} = {}) {
  let listener: (event: unknown) => void
  runInNewContext(source, {
    self: {
      location: { origin },
      addEventListener(name: string, callback: typeof listener) {
        if (name === 'fetch') listener = callback
      },
    },
    URL, Response, fetch,
    caches: {
      async open() {
        if (cacheUnavailable) throw new Error('cache indisponível')
        return { match: async () => cached, put: async () => {} }
      },
    },
  })
  return (overrides = {}) => {
    let reply: Promise<Response> | undefined
    listener({
      request: {
        method: 'GET', url: origin + '/catalogo', headers: new Headers(),
        mode: 'navigate', destination: 'document', ...overrides,
      },
      respondWith: (response: Promise<Response>) => { reply = response },
      waitUntil: () => {},
    })
    return reply
  }
}

test('service worker deixa login, planilha, APIs e arquivos parciais seguirem pela rede', () => {
  const dispatch = worker()
  assert.equal(dispatch({ method: 'POST' }), undefined)
  assert.equal(dispatch({ url: 'https://docs.google.com/planilha.csv' }), undefined)
  assert.equal(dispatch({ mode: 'cors', destination: '', url: origin + '/api/conta' }), undefined)
  assert.equal(dispatch({ headers: new Headers({ Authorization: 'Bearer test' }) }), undefined)
  assert.equal(dispatch({ headers: new Headers({ Range: 'bytes=0-20' }) }), undefined)
})

test('navegação sem internet usa o cache ou exibe uma resposta 503 válida', async () => {
  const cached = new Response('catálogo salvo')
  assert.equal(await worker({ cached })(), cached)
  const reply = await worker()()
  assert.equal(reply?.status, 503)
  assert.match(await reply!.text(), /Sem conexão/)
})

test('cache indisponível não bloqueia arquivos que a rede entregou', async () => {
  const fetched = new Response('script carregado')
  const reply = await worker({ fetch: async () => fetched, cacheUnavailable: true })({
    mode: 'same-origin', destination: 'script',
  })
  assert.equal(reply, fetched)
  const failed = await worker({ cacheUnavailable: true })({ mode: 'same-origin', destination: 'style' })
  assert.equal(failed?.status, 503)
})
