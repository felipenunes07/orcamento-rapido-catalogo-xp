import { createClient } from 'npm:@supabase/supabase-js@2'

const url = Deno.env.get('SUPABASE_URL')!
const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const role = 'catalog_customer'
const options = { auth: { autoRefreshToken: false, persistSession: false } }
const admin = createClient(url, serviceKey, options)
const allowedOrigins = new Set([
  'https://www.xpfactory.com.br',
  'https://xpfactory.com.br',
  'https://orcamento-rapido-catalogo-xp.vercel.app',
])

function text(value: unknown, length: number) {
  return typeof value === 'string' ? value.trim().slice(0, length) : ''
}

function phone(value: unknown) {
  const normalized = text(value, 40).replace(/[^\d+]/g, '')
  const digits = normalized.replace(/^\+?55(?=\d{10,11}$)/, '')
  return /^[1-9]\d{9,10}$/.test(digits) ? digits : ''
}

async function digest(value: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('')
}

Deno.serve(async request => {
  const origin = request.headers.get('origin')
  const headers = {
    ...(origin && allowedOrigins.has(origin) ? { 'Access-Control-Allow-Origin': origin } : {}),
    'Vary': 'Origin',
    'Access-Control-Allow-Headers': 'apikey, authorization, content-type, x-client-info',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json',
  }
  const reply = (status: number, data: Record<string, unknown>) =>
    new Response(JSON.stringify(data), { status, headers })
  if (origin && !allowedOrigins.has(origin)) return reply(403, { error: 'Origem não permitida.' })
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
  if (request.method !== 'POST') return reply(405, { error: 'Método não permitido.' })
  const input = await request.json().catch(() => null)
  if (input?.action === 'profile') {
    const token = request.headers.get('Authorization')?.match(/^Bearer (.+)$/i)?.[1]
    if (!token) return reply(401, { error: 'Entre na sua conta novamente.' })
    const auth = createClient(url, anonKey, options)
    const { data: { user }, error } = await auth.auth.getUser(token)
    if (error || user?.role !== role) return reply(401, { error: 'Entre na sua conta novamente.' })
    const profile = await admin.from('catalog_customers')
      .select('id,full_name,email,phone,price_tier,price_column,customer_code').eq('id', user.id).single()
    if (profile.error) return reply(503, { error: 'Não foi possível consultar sua tabela.' })
    return reply(200, profile.data)
  }
  const { action, method, password } = input || {}
  const contact = method === 'phone' ? phone(input?.identifier) : text(input?.identifier, 255).toLowerCase()
  if ((action !== 'signup' && action !== 'login') || (method !== 'email' && method !== 'phone')
    || !contact || (method === 'email' && (contact.length > 254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(contact)))
    || typeof password !== 'string' || new TextEncoder().encode(password).length > 72 || password.length < 8) {
    return reply(400, { error: 'Confira o e-mail ou telefone e use uma senha de 8 a 72 bytes.' })
  }
  const secondaryEmail = method === 'phone' ? text(input.contactEmail,255).toLowerCase() : ''
  if (action === 'signup' && secondaryEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(secondaryEmail)) return reply(400,{error:'Confira seu e-mail.'})
  const fullName = text(input.fullName, 120)
  const secondaryPhone = method === 'email' ? phone(input.contactPhone) : ''
  if (action === 'signup' && (fullName.length < 2 || (method === 'email' && !secondaryPhone))) {
    return reply(400, { error: 'Preencha seu nome e telefone com DDD.' })
  }

  const signInError = { error: 'Contato ou senha incorretos.' }
  const signupError = { error: 'Não foi possível criar o cadastro. Se já tiver uma conta, entre com sua senha.' }
  const unavailable = { error: 'O acesso está indisponível no momento. Tente novamente em instantes.' }
  try {
    const source = request.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim().slice(0, 64) || 'unknown'
    const [sourceKey, contactKey] = await Promise.all([digest(source), digest(method + ':' + contact)])
    const rate = await admin.rpc('catalog_password_rate_limit', {
      source_key: sourceKey, contact_key: contactKey, operation: action,
    })
    if (rate.error) return reply(503, unavailable)
    if (!rate.data) return reply(429, { error: 'Muitas tentativas. Tente novamente em 15 minutos.' })

    const existing = await admin.from('catalog_login_identifiers').select('customer_id')
      .eq('method', method).eq('contact', contact).maybeSingle()
    if (existing.error) return reply(503, unavailable)
    let account: { customer_id: string; auth_email: string } | null = null
    if (existing.data) {
      const identity = await admin.from('catalog_password_accounts').select('customer_id,auth_email').eq('customer_id',existing.data.customer_id).single()
      if (identity.error) return reply(503, unavailable)
      account = identity.data
    }
    if (action === 'signup') {
      if (account) return reply(409, signupError)
      const email = crypto.randomUUID() + '@catalogo-xp.invalid'
      const { data, error } = await admin.auth.admin.createUser({
        email, password, email_confirm: true, role,
        app_metadata: { catalog_password_method: method },
        user_metadata: {
          catalog_password_contact: contact, full_name: fullName, company: text(input.company, 160), contact_phone: secondaryPhone, contact_email: secondaryEmail,
          city: text(input.city, 100), state: text(input.state, 2), address: text(input.address, 300),
        },
      })
      if (error || !data.user) return reply(409, signupError)
      account = { customer_id: data.user.id, auth_email: email }
    }
    if (!account) return reply(401, signInError)

    const auth = createClient(url, anonKey, options)
    const { data, error } = await auth.auth.signInWithPassword({ email: account.auth_email, password })
    if (error || !data.session || data.session.user.id !== account.customer_id || data.session.user.role !== role) {
      return action === 'signup'
        ? reply(503, { error: 'Cadastro criado. Entre com a senha que você acabou de escolher.' })
        : reply(401, signInError)
    }
    return reply(200, { access_token: data.session.access_token, refresh_token: data.session.refresh_token })
  } catch {
    return reply(503, unavailable)
  }
})
