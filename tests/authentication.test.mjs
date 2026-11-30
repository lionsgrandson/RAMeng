import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import worker from '../worker/src/index.js'
import { publicAuthConfigurationError } from '../shared/authConfiguration.js'
import { observeKv, sharedRead, failureCategory } from '../worker/src/kvDiagnostics.js'

const server = await createServer({ configFile: false, envDir: 'tests/fixtures', optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true } })
after(() => server.close())
const runtime = await server.ssrLoadModule('/src/lib/runtime.ts')
const backend = await server.ssrLoadModule('/src/lib/backend.ts')
const { authenticationError } = await server.ssrLoadModule('/src/lib/authErrors.ts')
const config = { configured: true, apiBase: '', supabaseUrl: 'https://qa.supabase.co', supabaseAnonKey: 'qa-public', developerEmails: ['developer@example.test'] }
const jwt = value => `e30.${Buffer.from(JSON.stringify(value)).toString('base64url')}.signature`

test('an abandoned invocation cannot leave later configuration reads waiting on its I/O', async () => {
  let reads = 0, finishFirst
  const env = { CONFIG: { get: () => ++reads === 1 ? new Promise(resolve => { finishFirst = resolve }) : Promise.resolve({ project: 'current' }) } }
  const first = observeKv(env, { requestId: 'first' }).env
  const next = observeKv(env, { requestId: 'next' }).env
  const abandoned = sharedRead(first, 'config')
  try {
    const result = await Promise.race([sharedRead(next, 'config'), new Promise((_, reject) => setTimeout(() => reject(Error('Later request reused abandoned I/O')), 100))])
    assert.deepEqual(result, { project: 'current' }); assert.equal(reads, 2)
  } finally { finishFirst({ project: 'old invocation' }); await abandoned }
})

test('request-context failures are sanitized retryable failures', () => {
  assert.equal(failureCategory(Error('This promise was created by a request that has since ended, so it can never settle.')), 'request_context_expired')
})

test('public configuration rejects server keys and a legacy key from another project', () => {
  for (const key of ['sb_secret_private', jwt({ role: 'service_role', ref: 'qa' }), jwt({ role: 'anon', ref: 'other' })]) {
    assert.equal(publicAuthConfigurationError(config.supabaseUrl, key), 'configuration_error')
  }
  assert.equal(publicAuthConfigurationError(config.supabaseUrl, jwt({ role: 'anon', ref: 'qa' })), '')
  assert.equal(publicAuthConfigurationError(config.supabaseUrl, 'sb_publishable_disposable'), '')
})

for (const mode of ['network', 'quota', 'malformed', 'secret', 'mismatch']) test(`runtime ${mode} never falls back to build credentials`, async t => {
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    assert.equal(init.cache, 'no-store'); assert.ok(init.signal)
    if (mode === 'network') throw new TypeError('Failed to fetch')
    if (mode === 'quota') return Response.json({ error: 'KV quota' }, { status: 503 })
    if (mode === 'malformed') return new Response('<html>SPA</html>')
    return Response.json({ ...config, supabaseAnonKey: mode === 'secret' ? 'sb_secret_private' : jwt({ role: 'anon', ref: 'other' }) })
  })
  await assert.rejects(runtime.loadRuntimeConfig(), error => error.diagnostic.category === 'configuration_error')
})

test('only an explicit unconfigured response permits first-run setup', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ configured: false, supabaseUrl: '', supabaseAnonKey: '' }))
  assert.equal((await runtime.loadRuntimeConfig()).configured, false)
})

test('stale login and reset do not send credentials to either project', async t => {
  backend.configureBackend(config)
  const calls = []
  t.mock.method(globalThis, 'fetch', async url => {
    calls.push(String(url)); assert.ok(String(url).endsWith('/api/public-config'))
    return Response.json({ ...config, supabaseUrl: 'https://other.supabase.co' })
  })
  for (const action of [() => backend.signIn('qa@example.test', 'disposable'), () => backend.requestPasswordReset('qa@example.test')]) {
    await assert.rejects(action(), error => error.diagnostic.category === 'configuration_changed')
  }
  assert.equal(calls.length, 2)
  assert.equal(backend.getRuntime().supabaseUrl, config.supabaseUrl)
})

test('configuration outage before login preserves the current client', async t => {
  const client = backend.getBackend()
  t.mock.method(globalThis, 'fetch', async () => Response.json({}, { status: 503 }))
  await assert.rejects(backend.signIn('qa@example.test', 'disposable'), /הגדרות ההתחברות/)
  assert.equal(backend.getBackend(), client)
})

test('temporary user validation failure retains an existing session without logout', async t => {
  const client = backend.getBackend(), user = { id: 'qa-user' }
  t.mock.method(client.auth, 'getUser', async () => ({ data: { user: null }, error: { name: 'AuthRetryableFetchError', status: 503 } }))
  t.mock.method(client.auth, 'getSession', async () => ({ data: { session: { user } }, error: null }))
  t.mock.method(client.auth, 'signOut', () => { throw new Error('Must never sign out') })
  assert.equal(await backend.getCurrentUser(), user)
})

test('invalid session remains an authentication failure', async t => {
  t.mock.method(backend.getBackend().auth, 'getUser', async () => ({ data: { user: null }, error: { code: 'bad_jwt', status: 401 } }))
  await assert.rejects(backend.getCurrentUser(), error => error.diagnostic.category === 'session_invalid')
})

test('client initialization reuses one client and metadata updates contain no password', async t => {
  const client = backend.getBackend()
  backend.configureBackend({ ...config })
  assert.equal(backend.getBackend(), client)
  t.mock.method(client.auth, 'updateUser', async body => {
    assert.deepEqual(body, { data: { full_name: 'QA name' } })
    return { data: { user: { id: 'qa-user' } }, error: null }
  })
  await backend.updateCurrentUserName(' QA name ')
})

for (const [source, category] of [
  [{ code: 'invalid_credentials', status: 400 }, 'credentials_invalid'],
  [{ code: 'email_not_confirmed', status: 400 }, 'email_unconfirmed'],
  [{ code: 'over_request_rate_limit', status: 429 }, 'rate_limited'],
  [{ code: 'refresh_token_already_used', status: 400 }, 'session_invalid'],
  [{ name: 'AuthRetryableFetchError', message: 'private token password email' }, 'network'],
  [{ status: 503, message: 'private token password email' }, 'auth_unavailable'],
]) test(`authentication diagnostic distinguishes ${category} and excludes provider data`, () => {
  const error = authenticationError(source)
  assert.equal(error.diagnostic.category, category)
  assert.ok(error.diagnostic.requestId); assert.ok(error.diagnostic.timestamp); assert.ok(error.diagnostic.appVersion)
  assert.doesNotMatch(JSON.stringify(error.diagnostic), /private token|password email/)
})

function fixture(t, { email = 'regular@example.test', kvError } = {}) {
  const writes = [], calls = []
  const env = { CONFIG: { get: async () => { if (kvError) throw kvError; return config }, put: async (...args) => writes.push(args) } }
  t.mock.method(console, 'log', () => {}); t.mock.method(console, 'error', () => {})
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push({ url: String(url), init })
    if (String(url).endsWith('/auth/v1/user')) return Response.json({ id: 'qa-user', email, user_metadata: { role: 'developer' } })
    if (String(url).endsWith('/auth/v1/settings')) return Response.json({ error: 'Invalid API key' }, { status: 401 })
    throw Error('Unexpected upstream request')
  })
  const request = (path, body, authorized = true) => worker.fetch(new Request(`https://qa.example.test${path}`, {
    method: body ? 'PUT' : 'GET', headers: { 'content-type': 'application/json', ...(authorized ? { authorization: 'Bearer disposable-test-session' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  }), env)
  return { request, calls, writes, env }
}

test('auth context reports verified developer status without returning admin settings', async t => {
  const f = fixture(t)
  const response = await f.request('/api/auth/context')
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { isDeveloper: false })
  assert.equal(f.calls.length, 1)
  assert.equal((await f.request('/api/admin/config')).status, 403)
  assert.equal((await f.request('/api/auth/context')).status, 200)
  assert.equal(f.writes.length, 0)
  assert.equal((await f.request('/api/auth/context', null, false)).status, 401)
})

test('stale admin settings cannot switch the project or write KV', async t => {
  const f = fixture(t, { email: 'developer@example.test' })
  const response = await f.request('/api/admin/config', { supabaseUrl: 'https://old.supabase.co', organizationName: 'stale' })
  assert.equal(response.status, 409)
  assert.equal((await response.json()).category, 'configuration_changed')
  assert.equal(f.writes.length, 0)
})

test('public key rotation verifies the project and refuses a privileged key', async t => {
  const f = fixture(t, { email: 'developer@example.test' })
  assert.equal((await f.request('/api/admin/config', { supabaseAnonKey: 'wrong-public-key' })).status, 409)
  assert.equal((await f.request('/api/admin/config', { supabaseAnonKey: jwt({ role: 'service_role' }) })).status, 400)
  assert.equal(f.writes.length, 0)
})

test('KV exhaustion returns a retryable 503 rather than an invalid password or session', async t => {
  const f = fixture(t, { kvError: Error('KV daily limit exceeded') })
  const response = await f.request('/api/public-config')
  assert.equal(response.status, 503)
  assert.ok(response.headers.get('x-request-id'))
  assert.equal(f.calls.length, 0); assert.equal(f.writes.length, 0)
})

test('inviting an existing user updates metadata and membership without credentials', async t => {
  const f = fixture(t)
  f.env.SUPABASE_SECRET_KEY = 'disposable-server-key'
  const changes = []
  const paths = []
  t.mock.method(globalThis, 'fetch', async (target, init = {}) => {
    const url = new URL(target instanceof Request ? target.url : target)
    paths.push(`${init.method || 'GET'} ${url.pathname}`)
    if (url.pathname === '/auth/v1/user') return Response.json({ id: 'manager', email: 'regular@example.test' })
    if (url.pathname.endsWith('/is_org_admin')) return Response.json(true)
    if (url.pathname === '/auth/v1/admin/users') return Response.json({ users: [{ id: '40000000-0000-0000-0000-000000000002', email: 'existing@example.test', email_confirmed_at: '2026-01-01', user_metadata: {} }] })
    if (url.pathname === '/auth/v1/admin/users/40000000-0000-0000-0000-000000000002') {
      const body = JSON.parse(init.body); assert.deepEqual(body, { user_metadata: { full_name: 'QA existing' } }); changes.push(body)
      return Response.json({ id: '40000000-0000-0000-0000-000000000002', email: 'existing@example.test', user_metadata: body.user_metadata })
    }
    if (url.pathname === '/rest/v1/memberships') {
      if (init.method === 'POST') { const body = JSON.parse(init.body); assert.equal(body.user_id, '40000000-0000-0000-0000-000000000002'); changes.push(body); return Response.json(null) }
      return Response.json({ role: 'viewer' })
    }
    throw Error(`Unexpected credential operation: ${url.pathname}`)
  })
  const response = await worker.fetch(new Request('https://qa.example.test/api/users/invite', { method: 'POST', headers: { authorization: 'Bearer disposable', 'content-type': 'application/json' }, body: JSON.stringify({ orgId: 'qa-org', email: 'existing@example.test', role: 'viewer', name: 'QA existing' }) }), f.env)
  assert.equal(response.status, 200, paths.join(', '))
  assert.equal((await response.json()).existing, true)
  assert.equal(changes.length, 2)
  assert.doesNotMatch(JSON.stringify(changes), /password|refresh_token|access_token/)
})
