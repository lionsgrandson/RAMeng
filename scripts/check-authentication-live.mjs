// Authorized, disposable QA identities in isolated organizations. Existing
// users are read for integrity checks only; no real passwords are retrieved.
// The server credential remains in DPAPI-protected storage and process memory.
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { randomBytes, randomUUID, createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve, isAbsolute } from 'node:path'
import { createClient } from '@supabase/supabase-js'

const origin = process.env.RAMENG_AUTH_ORIGIN || 'https://rameng-crm.rameng-crm-worker.workers.dev'
assert.match(origin, /^https:\/\/(?:staging-)?rameng-crm\.rameng-crm-worker\.workers\.dev$/)
const protectedPath = process.env.RAMENG_AUTH_CONNECTION
assert.ok(protectedPath && isAbsolute(protectedPath) && protectedPath.endsWith('.dpapi') && !resolve(protectedPath).startsWith(resolve('.') + '\\'))
const command = 'Add-Type -AssemblyName System.Security; $b=[Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($env:RAMENG_AUTH_CONNECTION),$null,[Security.Cryptography.DataProtectionScope]::CurrentUser); [Console]::Out.Write([Text.Encoding]::UTF8.GetString($b))'
const { stdout } = await promisify(execFile)('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], { env: { ...process.env, RAMENG_AUTH_CONNECTION: protectedPath }, windowsHide: true })
const connection = JSON.parse(stdout)
assert.equal(connection.projectId, 'evnlggpetexwpnjxtxya')
assert.equal(connection.url, `https://${connection.projectId}.supabase.co`)
const authOptions = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
const admin = createClient(connection.url, connection.secretKey, { auth: authOptions })
const makeClient = () => createClient(connection.url, connection.publishableKey, { auth: authOptions })
const results = [], created = [], clients = []
const runId = randomBytes(6).toString('hex'), orgId = randomUUID(), otherOrgId = randomUUID()
const fingerprint = user => createHash('sha256').update(JSON.stringify({ id: user.id, created_at: user.created_at, email: user.email, email_confirmed_at: user.email_confirmed_at, user_metadata: user.user_metadata, app_metadata: user.app_metadata })).digest('hex')
const users = async () => {
  const all = []
  for (let page = 1; page <= 100; page++) {
    const r = await admin.auth.admin.listUsers({ page, perPage: 1000 }); assert.equal(r.error, null, 'User integrity read failed')
    all.push(...r.data.users); if (r.data.users.length < 1000) return all
  }
  throw Error('User pagination exceeded bound')
}
const before = new Map((await users()).map(user => [user.id, fingerprint(user)]))
const check = async (name, action) => { await action(); results.push({ name, passed: true }); console.log(`PASS ${name}`) }
let qaOrganizationsCreated = false
try {
  await check('live frontend and Worker use the active Supabase project and matching public key', async () => {
    const response = await fetch(`${origin}/api/public-config`, { cache: 'no-store' })
    assert.equal(response.status, 200)
    const config = await response.json(); assert.equal(config.supabaseUrl, connection.url); assert.equal(config.supabaseAnonKey, connection.publishableKey)
    const settings = await fetch(`${connection.url}/auth/v1/settings`, { headers: { apikey: connection.publishableKey } }); assert.equal(settings.status, 200)
  })
  // Only these random, clearly marked QA organizations can be removed below.
  const organizations = await admin.from('organizations').insert([{ id: orgId, name: `QA auth incident ${runId}` }, { id: otherOrgId, name: `QA auth isolation ${runId}` }])
  assert.equal(organizations.error, null); qaOrganizationsCreated = true
  // Production RLS intentionally forbids direct authenticated workspace inserts.
  // Initialize the isolated QA fixture through the server credential, as normal
  // organization provisioning does, before exercising authenticated reads.
  const empty = Object.fromEntries(['categories', 'meetingSummaries', 'contacts', 'deals', 'projects', 'tasks', 'events', 'files', 'quotes', 'team', 'taskColumns', 'taskStatuses', 'checklistTemplates', 'reports', 'reportTemplates', 'audit', 'clientNotes'].map(key => [key, []]))
  empty.settings = { organizationName: `QA auth incident ${runId}` }
  assert.equal((await admin.from('workspace_state').insert({ org_id: orgId, data: empty, version: 1 })).error, null)
  for (const role of ['admin', 'viewer', 'external']) {
    const email = `rameng-auth-${role}-${runId}@example.invalid`
    let password = randomBytes(32).toString('base64url')
    const creation = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: `QA auth ${role}`, qa_incident: runId } })
    assert.equal(creation.error, null, 'Disposable QA account creation failed')
    const id = creation.data.user.id; assert.ok(!before.has(id)); created.push({ id, email, role })
    const membership = await admin.from('memberships').insert({ org_id: orgId, user_id: id, role }); assert.equal(membership.error, null)
    const client = makeClient(); clients.push(client)
    const login = async supplied => {
      const result = await client.auth.signInWithPassword({ email, password: supplied || password })
      assert.equal(result.error, null, `${role} QA login failed`); assert.equal(result.data.user.id, id)
      return result.data.session
    }
    await check(`${role}: repeated unchanged-password login and logout/login`, async () => {
      await login(); assert.equal((await client.auth.signOut()).error, null); await login(); await login()
      const wrong = await makeClient().auth.signInWithPassword({ email, password: randomBytes(24).toString('hex') }); assert.equal(wrong.error?.code, 'invalid_credentials')
    })
    await check(`${role}: refresh rotation and concurrent refresh preserve the session`, async () => {
      const previous = (await client.auth.getSession()).data.session.refresh_token
      const refresh = await client.auth.refreshSession(); assert.equal(refresh.error, null)
      assert.notEqual(refresh.data.session.refresh_token, previous)
      const concurrent = await Promise.all([client.auth.refreshSession(), client.auth.refreshSession()])
      assert.ok(concurrent.every(result => !result.error && result.data.session))
      assert.equal((await client.auth.getUser()).data.user?.id, id)
    })
    await check(`${role}: protected Worker access, admin denial and organization isolation`, async () => {
      const token = (await client.auth.getSession()).data.session.access_token
      const headers = { authorization: `Bearer ${token}`, 'x-rameng-org': orgId }
      const context = await fetch(`${origin}/api/auth/context`, { headers }); assert.equal(context.status, 200); assert.deepEqual(await context.json(), { isDeveloper: false })
      const denied = await fetch(`${origin}/api/admin/config`, { headers }); assert.equal(denied.status, 403)
      const workspace = await client.rpc('get_workspace_state', { target_org: orgId }); assert.equal(workspace.error, null); assert.equal(workspace.data.length, 1)
      const isolated = await client.from('memberships').select('org_id').eq('org_id', otherOrgId); assert.equal(isolated.error, null); assert.deepEqual(isolated.data, [])
      const other = await fetch(`${origin}/api/task-deliveries?orgId=${otherOrgId}`, { headers }); assert.equal(other.status, 403)
      assert.equal((await client.auth.getUser()).data.user?.id, id)
    })
    if (role === 'admin') await check('Worker invitation of an existing QA identity preserves its credentials', async () => {
      const token = (await client.auth.getSession()).data.session.access_token
      const response = await fetch(`${origin}/api/users/invite`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'x-rameng-org': orgId, 'content-type': 'application/json' }, body: JSON.stringify({ orgId, email, role: 'admin', name: 'QA auth admin' }) })
      assert.equal(response.status, 200)
      const body = await response.json(); assert.equal(body.existing, true); assert.equal(body.invited, false)
      await login()
    })
    if (role === 'admin') await check('QA recovery callback, password change and subsequent login', async () => {
      const generated = await admin.auth.admin.generateLink({ type: 'recovery', email, options: { redirectTo: `${origin}/?invite=1` } })
      assert.equal(generated.error, null)
      const recovered = makeClient(); clients.push(recovered)
      const verified = await recovered.auth.verifyOtp({ type: 'recovery', token_hash: generated.data.properties.hashed_token }); assert.equal(verified.error, null)
      password = randomBytes(32).toString('base64url')
      assert.equal((await recovered.auth.updateUser({ password })).error, null)
      await login(); await login()
    })
    await check(`${role}: metadata and membership updates leave its password valid`, async () => {
      assert.equal((await client.auth.updateUser({ data: { full_name: `QA updated ${role}` } })).error, null)
      assert.equal((await admin.from('memberships').update({ permissions: null }).eq('org_id', orgId).eq('user_id', id)).error, null)
      await login(); await login()
    })
  }
} finally {
  for (const client of clients) await client.auth.signOut().catch(() => {})
  for (const user of created) {
    assert.ok(user.email.includes(runId) && !before.has(user.id))
    const removed = await admin.auth.admin.deleteUser(user.id); assert.equal(removed.error, null, 'Disposable QA cleanup failed')
  }
  if (qaOrganizationsCreated) {
    const removed = await admin.from('organizations').delete().in('id', [orgId, otherOrgId]); assert.equal(removed.error, null)
  }
  const after = new Map((await users()).map(user => [user.id, fingerprint(user)]))
  assert.deepEqual(after, before, 'Existing production user identities or profiles changed')
  results.push({ name: `All ${before.size} existing identities unchanged; disposable QA identities and organizations removed`, passed: true })
  await mkdir('artifacts/audit', { recursive: true })
  const version = await (await fetch(`${origin}/app-version.json`, { cache: 'no-store' })).json()
  await writeFile(`artifacts/audit/authentication-live-${origin.includes('staging-') ? 'staging' : 'production'}.json`, JSON.stringify({ origin, version, checkedAt: new Date().toISOString(), existingUsers: before.size, qaUsersRemoved: created.length, results }, null, 2))
}
console.log(`${results.length}/${results.length} live authentication checks passed`)
