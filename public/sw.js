// Atualize a versão quando a estratégia de cache ou os arquivos iniciais mudarem.
const CACHE_PREFIX = 'orcamento-facil-xp-'
const CACHE_NAME = CACHE_PREFIX + 'v8'
const urlsToCache = ['/', '/index.html', '/manifest.json', '/icon-192x192.png', '/icon-512x512.png', '/favicon.ico']
const staticDestinations = new Set(['script', 'style', 'image', 'font', 'manifest'])

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => Promise.allSettled(urlsToCache.map(url => cache.add(url))))
      .catch(() => {})
      .then(() => self.skipWaiting())
  )
})

async function readCache(request) {
  try {
    return await (await caches.open(CACHE_NAME)).match(request)
  } catch {
    return undefined
  }
}

function fetchAndCache(event) {
  return fetch(event.request).then(response => {
    if (response.status === 200 && response.type === 'basic' && !response.redirected &&
        !/\bno-store\b/i.test(response.headers.get('Cache-Control') || '')) {
      const copy = response.clone()
      event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.put(event.request, copy)).catch(() => {}))
    }
    return response
  })
}

function offlinePage() {
  return new Response(`<!doctype html>
<html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Sem conexão · Orçamento Fácil</title>
<style>body{margin:0;padding:48px 24px;background:#f8fafc;color:#172554;font:16px/1.6 system-ui}main{max-width:30rem;margin:10vh auto}h1{line-height:1.2}button{background:#1d4ed8;color:#fff;border:0;border-radius:8px;padding:10px 18px;font:inherit;cursor:pointer}</style>
<main><h1>Sem conexão</h1><p>Conecte-se à internet para consultar preços ou acessar sua conta.</p><form method="get"><button>Tentar novamente</button></form></main></html>`, {
    status: 503,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
  })
}

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin ||
      request.headers.has('Authorization') || request.headers.has('Range')) return

  if (request.mode === 'navigate') {
    event.respondWith(fetchAndCache(event).catch(async () => (await readCache(request)) ?? offlinePage()))
  } else if (staticDestinations.has(request.destination)) {
    event.respondWith((async () => (await readCache(request)) ??
      fetchAndCache(event).catch(() => new Response(null, { status: 503 })))())
  }
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
        .map(key => caches.delete(key))))
      .catch(() => {})
      .then(() => self.clients.claim())
  )
})

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting()
})
