// Exercises the production auth modules and real Supabase SDK. All provider
// traffic is intercepted; only disposable browser profiles and synthetic users.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve, join, basename, sep } from 'node:path'
import { mkdir, writeFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { createServer } from 'vite'
import react from '@vitejs/plugin-react'

if (!process.env.RAMENG_TEST_BROWSER_RUNTIME) throw Error('Set RAMENG_TEST_BROWSER_RUNTIME')
const { chromium } = createRequire(join(resolve(process.env.RAMENG_TEST_BROWSER_RUNTIME), 'package.json'))('playwright')
const base = 'http://127.0.0.1:4188'
const server = await createServer({ configFile: false, envDir: 'tests/fixtures', cacheDir: 'node_modules/.vite-auth-browser', plugins: [react()],
  define: { 'import.meta.env.DEV': 'false', 'import.meta.env.VITE_SUPABASE_URL': '"https://dead-project.supabase.co"', 'import.meta.env.VITE_SUPABASE_ANON_KEY': '"old-build-key"', 'import.meta.env.VITE_API_BASE': '""' },
  server: { host: '127.0.0.1', port: 4188, strictPort: true, hmr: false },
})
await server.listen()
const { cloneWorkspace } = await server.ssrLoadModule('/src/seed.ts')
const browser = await chromium.launch({ headless: true })
const results = []
const userId = '40000000-0000-0000-0000-000000000002'
const orgId = '40000000-0000-0000-0000-000000000001'
const publicConfig = { configured: true, apiBase: '', supabaseUrl: 'https://qa.supabase.co', supabaseAnonKey: 'sb_publishable_isolated_qa' }
const password = 'disposable-synthetic-password'
const sdk = page => page.evaluate(() => import('/src/lib/backend.ts').then(b => b.getBackend().auth.getSession()).then(r => Boolean(r.data.session)))
const runBackend = (page, action) => page.evaluate(async action => {
  const backend = await import('/src/lib/backend.ts')
  if (action === 'refresh') { const result = await backend.getBackend().auth.refreshSession(); if (result.error) throw Error(result.error.code); return Boolean(result.data.session) }
  if (action === 'token') return Boolean(await backend.getAccessToken())
  if (action === 'profile') { await backend.updateCurrentUserName('QA renamed'); return true }
  if (action === 'restore') return Boolean(await backend.getCurrentUser())
  if (action === 'api') { const { integrationsApi } = await import('/src/lib/api.ts'); try { await integrationsApi.status(); return 'ok' } catch (error) { return error.diagnostic.category } }
}, action)

async function fixture(role = 'admin', savedState, suppliedContext) {
  const context = suppliedContext || await browser.newContext({ viewport: { width: 1440, height: 1000 }, ...(savedState ? { storageState: savedState } : {}) })
  const state = { role, configStatus: 200, config: publicConfig, authFailure: '', userFailure: false, workerFailure: false, missingMembership: false, refreshes: 0, refreshFailures: 0, invalidRefreshes: 0, refresh: '', sequence: 0, nowOffset: 0, ttl: 120, tokens: 0, credentialUpdates: 0, requests: [] }
  const user = () => ({ id: userId, aud: 'authenticated', role: 'authenticated', email: 'qa@example.test', email_confirmed_at: '2026-01-01T00:00:00Z', app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: { full_name: 'QA user' }, created_at: '2026-01-01T00:00:00Z' })
  const session = () => {
    state.refresh = `synthetic-refresh-${++state.sequence}`
    const now = Math.floor((Date.now() + state.nowOffset) / 1000), exp = now + state.ttl
    const access_token = `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({ iss: 'https://qa.supabase.co/auth/v1', aud: 'authenticated', sub: userId, role: 'authenticated', iat: now, exp })).toString('base64url')}.synthetic-signature`
    return { access_token, refresh_token: state.refresh, token_type: 'bearer', expires_in: state.ttl, expires_at: exp, user: user() }
  }
  const workspace = cloneWorkspace()
  workspace.tasks = []; workspace.projects = []; workspace.events = []; workspace.reports = []; workspace.contacts = []
  await context.routeWebSocket('**/*', socket => socket.close())
  await context.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url())
    const respond = (status, value) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': base, 'access-control-allow-headers': '*', 'cache-control': 'no-store' }, body: JSON.stringify(value) })
    if (url.origin === base && !url.pathname.startsWith('/api/')) return route.continue()
    state.requests.push({ host: url.hostname, path: url.pathname, method: request.method() })
    if (request.method() === 'OPTIONS') return respond(200, {})
    if (url.origin === base) {
      if (url.pathname === '/api/public-config') return respond(state.configStatus, state.configStatus === 200 ? state.config : { error: 'Unavailable' })
      if (url.pathname === '/api/auth/context') return respond(200, { isDeveloper: false })
      if (url.pathname === '/api/admin/config') return respond(403, { error: 'Forbidden' })
      if (url.pathname === '/api/integrations/status') return state.workerFailure ? respond(503, { category: 'auth_unavailable', error: 'Unavailable' }) : respond(200, { google: { connected: false, state: 'disconnected' }, users: {}, openai: {} })
      if (url.pathname.startsWith('/api/google/gmail/')) return respond(409, { error: 'Google reconnect required', category: 'reconnect_required', dependency: 'google_oauth' })
      return respond(200, {})
    }
    assert.equal(url.hostname, 'qa.supabase.co', 'A stale configuration must never contact another project')
    if (url.pathname === '/auth/v1/token') {
      const body = request.postDataJSON()
      if (url.searchParams.get('grant_type') === 'refresh_token') {
        state.refreshes++
        if (state.refreshFailures > 0) { state.refreshFailures--; return respond(503, { error: 'temporarily_unavailable' }) }
        if (body.refresh_token !== state.refresh) { state.invalidRefreshes++; return respond(400, { code: 'refresh_token_already_used', msg: 'Already used' }) }
        return respond(200, session())
      }
      state.tokens++
      if (state.authFailure === 'network') return route.abort('namenotresolved')
      if (state.authFailure === 'rate') return respond(429, { code: 'over_request_rate_limit', msg: 'Too many requests' })
      if (state.authFailure === 'unavailable') return respond(503, { code: 'unexpected_failure', msg: 'Unavailable' })
      if (state.authFailure === 'unconfirmed') return respond(400, { code: 'email_not_confirmed', msg: 'Email not confirmed' })
      if (body.password !== password) return respond(400, { code: 'invalid_credentials', msg: 'Invalid login credentials' })
      return respond(200, session())
    }
    if (url.pathname === '/auth/v1/user') {
      if (state.userFailure) return respond(503, { error: 'Unavailable' })
      if (request.method() === 'PUT') { const body = request.postDataJSON(); if (body.password) state.credentialUpdates++; else assert.deepEqual(body.data, { full_name: 'QA renamed' }) }
      return respond(200, user())
    }
    if (url.pathname === '/auth/v1/logout') return route.fulfill({ status: 204 })
    if (url.pathname === '/auth/v1/recover') return respond(200, {})
    if (url.pathname === '/rest/v1/memberships') return respond(200, state.missingMembership ? null : { org_id: orgId, role, permissions: null })
    if (url.pathname.endsWith('/bootstrap_first_admin')) return respond(403, { code: '42501', message: 'No organization membership' })
    if (url.pathname.endsWith('/get_workspace_state')) return respond(200, [{ data: workspace, version: 1 }])
    if (url.pathname.endsWith('/get_external_task_bundle')) return respond(200, [])
    if (url.pathname.endsWith('/workspace_state')) return respond(200, { data: workspace, version: 1 })
    if (url.pathname.endsWith('/save_workspace_state')) return respond(200, 2)
    return respond(200, [])
  })
  const page = await context.newPage(); page.setDefaultTimeout(12000);page.setDefaultNavigationTimeout(60000)
  return { page, context, state, session }
}
async function login(page, suppliedPassword = password) {
  await page.getByLabel('מייל', { exact: true }).fill('qa@example.test')
  await page.getByLabel('סיסמה', { exact: true }).fill(suppliedPassword)
  await page.getByRole('button', { name: 'כניסה', exact: true }).click()
}
async function scenario(name, action, role) {
  const f = await fixture(role)
  try { await action(f); results.push({ name, passed: true }); console.log(`PASS ${name}`) }
  catch (error) { results.push({ name, passed: false, error: String(error) }); console.error(`FAIL ${name}: ${error}`) }
  finally { await f.context.close() }
}
try {
  await scenario('KV/configuration outage is retryable and never uses embedded dead-project credentials', async ({ page, state }) => {
    state.configStatus = 503; await page.goto(base)
    await page.getByRole('button', { name: 'ניסיון מחדש' }).waitFor()
    assert.equal(state.tokens, 0); assert.ok(state.requests.every(r => r.host === '127.0.0.1'))
    state.configStatus = 200; await page.getByRole('button', { name: 'ניסיון מחדש' }).click()
    await page.getByRole('button', { name: 'כניסה', exact: true }).waitFor()
  })
  for (const role of ['admin', 'viewer', 'external']) await scenario(`${role}: unchanged password, logout/login, reload, and Google disconnect`, async ({ page, state }) => {
    await page.goto(base); await login(page)
    await page.getByRole('button', { name: 'יציאה', exact: true }).waitFor()
    assert.equal(await sdk(page), true)
    await page.getByRole('button', { name: 'יציאה', exact: true }).click()
    await login(page)
    await page.getByRole('button', { name: 'יציאה', exact: true }).waitFor()
    await page.reload(); await page.getByRole('button', { name: 'יציאה', exact: true }).waitFor()
    assert.equal(await sdk(page), true); assert.equal(state.credentialUpdates, 0)
  }, role)
  for (const [failure, text] of [['wrong', 'המייל או הסיסמה שגויים.'], ['network', 'אין צורך לאפס סיסמה.'], ['unconfirmed', 'יש לאשר את כתובת המייל'], ['rate', 'בוצעו יותר מדי ניסיונות'], ['unavailable', 'שירות ההתחברות אינו זמין']]) await scenario(`login accurately reports ${failure}`, async ({ page, state }) => {
    state.authFailure = failure; await page.goto(base); await login(page, failure === 'wrong' ? 'incorrect-synthetic' : password)
    await page.getByText(text, { exact: false }).waitFor()
    assert.equal(await sdk(page), false)
  })
  await scenario('stale open login fails before sending the password to a changed project', async ({ page, state }) => {
    await page.goto(base); await page.getByRole('button', { name: 'כניסה', exact: true }).waitFor()
    state.config = { ...publicConfig, supabaseUrl: 'https://changed.supabase.co' }
    await login(page); await page.getByText('הגדרות ההתחברות עודכנו.', { exact: false }).waitFor()
    assert.equal(state.tokens, 0)
  })
  await scenario('automatic expiration refresh rotates the token and concurrent tabs remain authenticated', async ({ page, context, state }) => {
    await page.clock.install(); await page.goto(base); await login(page)
    await page.getByRole('button', { name: 'יציאה', exact: true }).waitFor()
    state.nowOffset = 65000; state.ttl = 300
    await page.clock.fastForward(65000)
    await page.waitForFunction(async () => Boolean(await import('/src/lib/backend.ts').then(b => b.getAccessToken())))
    assert.ok(state.refreshes >= 1, 'Automatic refresh must execute')
    const second = await context.newPage(); await second.goto(base)
    await second.getByRole('button', { name: 'יציאה', exact: true }).waitFor()
    assert.deepEqual(await Promise.all([runBackend(page, 'refresh'), runBackend(second, 'refresh')]), [true, true])
    assert.equal(state.invalidRefreshes, 0)
    assert.equal(await sdk(page), true); assert.equal(await sdk(second), true)
    await second.close()
  })
  await scenario('temporary validation and Worker failures preserve stored sessions', async ({ page, state }) => {
    await page.goto(base); await login(page); await page.getByRole('button', { name: 'יציאה', exact: true }).waitFor()
    state.userFailure = true
    assert.equal(await runBackend(page, 'restore'), true)
    state.workerFailure = true
    assert.equal(await runBackend(page, 'api'), 'auth_unavailable')
    assert.equal(await sdk(page), true)
    state.userFailure = false; state.workerFailure = false
    assert.equal(await runBackend(page, 'api'), 'ok')
    await runBackend(page, 'profile'); assert.equal(state.credentialUpdates, 0)
  })
  await scenario('browser process restart restores the same persisted session', async () => {
    const profile = await mkdtemp(join(tmpdir(), 'rameng-auth-browser-'))
    let first, restarted
    try {
      first = await fixture('admin', undefined, await chromium.launchPersistentContext(profile, { headless: true }))
      await first.page.goto(base); await login(first.page); await first.page.getByRole('button', { name: 'יציאה', exact: true }).waitFor()
      const refresh = first.state.refresh
      await first.context.close(); first = null
      restarted = await fixture('admin', undefined, await chromium.launchPersistentContext(profile, { headless: true }))
      restarted.state.refresh = refresh
      await restarted.page.goto(base); await restarted.page.getByRole('button', { name: 'יציאה', exact: true }).waitFor()
      assert.equal(await sdk(restarted.page), true); assert.equal(restarted.state.tokens, 0)
    } finally {
      await first?.context.close(); await restarted?.context.close()
      assert.ok(resolve(profile).startsWith(resolve(tmpdir()) + sep) && basename(profile).startsWith('rameng-auth-browser-'))
      await rm(profile, { recursive: true, force: true })
    }
  })
  await scenario('an expired cached access token recovers through refresh without a password', async ({ page, context, state, session }) => {
    state.ttl = -120; const expired = session(); state.ttl = 300
    await context.addInitScript(value => localStorage.setItem('sb-qa-auth-token', JSON.stringify(value)), expired)
    await page.goto(base); await page.getByRole('button', { name: 'יציאה', exact: true }).waitFor()
    assert.equal(await sdk(page), true); assert.equal(state.tokens, 0); assert.ok(state.refreshes >= 1)
  })
  await scenario('temporary refresh failure retries and rotates without losing the session', async ({ page, state }) => {
    await page.goto(base); await login(page); await page.getByRole('button', { name: 'יציאה', exact: true }).waitFor()
    state.refreshFailures = 1
    assert.equal(await runBackend(page, 'refresh'), true)
    assert.ok(state.refreshes >= 2); assert.equal(state.invalidRefreshes, 0); assert.equal(await sdk(page), true)
  })
  await scenario('concurrent unchanged-password sign-ins retain a valid session', async ({ page, state }) => {
    await page.goto(base); await page.getByRole('button', { name: 'כניסה', exact: true }).waitFor()
    const result = await page.evaluate(async ({ password }) => {
      const backend = await import('/src/lib/backend.ts')
      return Promise.all([backend.signIn('qa@example.test', password), backend.signIn('qa@example.test', password)]).then(users => users.every(user => Boolean(user?.id)))
    }, { password })
    assert.equal(result, true); assert.equal(await sdk(page), true); assert.equal(state.tokens, 2)
  })
  await scenario('organization membership errors remain separate from password rejection', async ({ page, state }) => {
    state.missingMembership = true; await page.goto(base); await login(page)
    await page.getByRole('heading', { name: 'לא ניתן לטעון את סביבת העבודה' }).waitFor()
    assert.equal(await sdk(page), true)
  })
} finally {
  await browser.close(); await server.close()
  await mkdir('artifacts/audit', { recursive: true })
  await writeFile('artifacts/audit/authentication-browser.json', JSON.stringify({ checkedAt: new Date().toISOString(), results }, null, 2))
}
console.log(`${results.filter(r => r.passed).length}/${results.length} authentication browser scenarios passed`)
if (results.some(r => !r.passed)) process.exitCode = 1
