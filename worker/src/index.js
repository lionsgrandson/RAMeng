import { handleTaskMailPreferences } from './taskMailPreferences.js'
import { upstreamFetch, upstreamJson, gmailUnreadResponse } from './upstream.js'
import {handleDraftV2,handleDraftList} from './mailDrafts.js'
import {resolveDraftIdentity,claimDraft,finishDraft,beginSend,finishSend,staleDraft} from './mailStore.js'
import { eligibleAssignment, accessHash, taskAccess } from './taskAccess.js'
import { mailRecipients } from '../../shared/mailRecipients.js'
import { runTaskDeliveries } from './taskDelivery.js'
import { mailRewriteConfig, rewriteMail } from './mailRewrite.js'
import { queueDriveUpload, runDriveQueue } from "./driveQueue.js"
import { cachedGoogleRead, googleReadHash, refreshGoogleReads } from "./googleSync.js"
import { scheduledJobs } from "./cronSchedule.js"
import { environmentIdentity, failureCategory, observeKv, operationContext, saveCursor, sharedRead } from './kvDiagnostics.js'
import {assertDriveFolder,driveFolderProviderError} from './driveFolders.js'
import {driveShareRecipient,directDriveShare,matchesDriveShare} from './driveShares.js'
import { googleIntegrationStatus } from './integrationStatus.js'
import { createClient } from '@supabase/supabase-js'
import { cleanMailHtml, mailContent } from './mailHtml.js'
import { handleCommunicationJournal } from './communicationJournal.js'
import { calendarRequestId, handleCalendarMutation, invalidateCalendarCache } from './calendarMutations.js'
import { handleTaskCalendarSync } from './taskCalendarSync.js'
import { enqueueApplicationError, deliverApplicationError } from './applicationErrors.js'
import { projectContactEmails } from '../../shared/projectContacts.js'
import { publicAuthConfigurationError } from '../../shared/authConfiguration.js'
import { readCalendarProjectLinks, calendarProjectReference, saveCalendarProjectLink } from './calendarProjectLinks.js'

const CONFIG_KEY = 'rameng:admin-config:v1'
const GOOGLE_TOKENS_PREFIX = 'rameng:google-tokens:v2:'
const OAUTH_STATE_PREFIX = 'rameng:oauth-state:'
const PRODUCTION_APP_URL = 'https://rameng-crm.rameng-crm-worker.workers.dev'

const json = (data, status = 200, extraHeaders = {}) => new Response(JSON.stringify(data), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', ...extraHeaders },
})

const normalizeOrigin = (request) => request.headers.get('origin') || '*'
const corsHeaders = (request) => ({
  'access-control-allow-origin': normalizeOrigin(request),
  'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
  'access-control-allow-headers': 'authorization,content-type,x-rameng-org,x-request-id,x-app-version',
  'access-control-max-age': '86400',
  'access-control-expose-headers': 'x-request-id,x-worker-version',
  vary: 'Origin',
})
const apiJson = (request, data, status = 200) => json(data, status, { ...corsHeaders(request), 'cache-control': 'no-store' })

async function readConfig(env) {
  const stored = (await sharedRead(env, CONFIG_KEY)) || {}
  const localDeveloperEmails = String(env.DEVELOPER_EMAILS || '')
    .split(',')
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean)

  return {
    ...stored,
    supabaseUrl: stored.supabaseUrl || cleanString(env.SUPABASE_URL),
    supabaseAnonKey: stored.supabaseAnonKey || cleanString(env.SUPABASE_ANON_KEY),
    adminEmails: cleanEmails(stored.adminEmails).length ? cleanEmails(stored.adminEmails) : localDeveloperEmails,
    developerEmails: cleanEmails(stored.developerEmails).length ? cleanEmails(stored.developerEmails) : localDeveloperEmails,
    googleClientId: stored.googleClientId || cleanString(env.GOOGLE_CLIENT_ID),
    googleMapsApiKey: stored.googleMapsApiKey || cleanString(env.GOOGLE_MAPS_API_KEY),
  }
}

async function saveConfig(env, next) {
  await env.CONFIG.put(CONFIG_KEY, JSON.stringify(next))
  return next
}

function publicConfig(config) {
  if ((config.supabaseUrl || config.supabaseAnonKey) && publicAuthConfigurationError(config.supabaseUrl, config.supabaseAnonKey)) {
    throw Object.assign(new Error('הגדרות ההתחברות אינן תקינות.'), { status: 503, category: 'configuration_error' })
  }
  return {
    configured: Boolean(config.supabaseUrl && config.supabaseAnonKey),
    apiBase: '',
    supabaseUrl: config.supabaseUrl || '',
    supabaseAnonKey: config.supabaseAnonKey || '',
    googleClientId: config.googleClientId || '',
  }
}

async function parseBody(request) {
  try { return await request.json() } catch { return {} }
}

function cleanString(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function cleanEmails(value) {
  return Array.isArray(value) ? value.map(cleanString).filter(Boolean).map((email) => email.toLowerCase()) : []
}

function developerEmails(config) {
  return cleanEmails(config.developerEmails || config.adminEmails)
}

async function getAuthenticatedUser(request, env, config) {
  const auth = request.headers.get('authorization') || ''
  if (!auth.startsWith('Bearer ')) throw Object.assign(new Error('נדרשת התחברות'), { status: 401, category:'session_invalid',dependency:'supabase_auth' })
  if (!config.supabaseUrl || !config.supabaseAnonKey) throw Object.assign(new Error('השירות אינו זמין כרגע.'), { status: 503 })
  const response = await upstreamFetch('supabase_auth', `${config.supabaseUrl.replace(/\/$/, '')}/auth/v1/user`, {
    signal: AbortSignal.timeout(10000),
    headers: { authorization: auth, apikey: config.supabaseAnonKey },
  })
  if (!response.ok) throw Object.assign(new Error(response.status >= 500 || response.status === 429 ? 'שירות ההתחברות אינו זמין כרגע' : 'ההתחברות אינה תקפה'), { status: response.status >= 500 || response.status === 429 ? 503 : 401, category:response.status >= 500 || response.status === 429 ? 'auth_unavailable' : 'session_invalid', dependency:'supabase_auth' })
  const user = await upstreamJson(response, 'supabase_auth')
  if (!user?.id) throw Object.assign(new Error('המשתמש אינו תקף'), { status: 401, category:'session_invalid',dependency:'supabase_auth' })
  return user
}

function isDeveloper(user, config) {
  const email = String(user?.email || '').toLowerCase()
  return developerEmails(config).includes(email)
}

function supabaseAdmin(env, config) {
  const secret = cleanString(env.SUPABASE_SECRET_KEY)
  if (!secret) throw Object.assign(new Error('הזמנות משתמשים אינן זמינות כרגע.'), { status: 503 })
  if (!config.supabaseUrl) throw Object.assign(new Error('השירות אינו זמין כרגע.'), { status: 503 })
  return createClient(config.supabaseUrl, secret, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    global: {fetch:(url,init={})=>upstreamFetch('supabase_database',url,{...init,signal:AbortSignal.timeout(20000)})},
  })
}

async function ensureDeveloperMembership(env, config, user) {
  if (!isDeveloper(user, config) || !cleanString(env.SUPABASE_SECRET_KEY)) return
  const admin = supabaseAdmin(env, config)
  const memberships = await admin.from('memberships').select('org_id, role').eq('user_id', user.id)
  if (memberships.error) return
  if (memberships.data?.length) {
    for (const membership of memberships.data) {
      if (membership.role !== 'developer') await admin.from('memberships').update({ role: 'developer' }).eq('org_id', membership.org_id).eq('user_id', user.id)
    }
    return
  }
  const orgs = await admin.from('organizations').select('id').limit(1)
  const orgId = orgs.data?.[0]?.id
  if (orgId) await admin.from('memberships').upsert({ org_id: orgId, user_id: user.id, role: 'developer' }, { onConflict: 'org_id,user_id' })
}

async function requireUser(request, env, config) {
  const user = await getAuthenticatedUser(request, env, config)
  if (isDeveloper(user, config)) {
    await ensureDeveloperMembership(env, config, user)
    return user
  }
  const membership = await currentMembership(request, env, config, user)
  if (!membership) throw Object.assign(new Error('המשתמש אינו משויך לארגון'), { status: 403 })
  return user
}

async function requireDeveloper(request, env, config) {
  const user = await getAuthenticatedUser(request, env, config)
  if (!isDeveloper(user, config)) throw Object.assign(new Error('הפעולה זמינה למפתח המערכת בלבד'), { status: 403 })
  await ensureDeveloperMembership(env, config, user)
  return user
}

function rolePermissionAllowed(role, permissions, area, action) {
  if (role === 'external') return (action === 'view' && ['projects', 'tasks'].includes(area)) || (area === 'tasks' && action === 'status')
  if (role === 'developer') return true
  if (area === 'connections' && action === 'view') return true
  if (area !== 'connections' && permissions?.[area]?.view === false) return false
  const custom = permissions?.[area]?.[action]
  if (typeof custom === 'boolean') return custom
  if (['connections', 'imports', 'settings'].includes(area)) return false
  if (action === 'view') return ['admin', 'manager', 'assistant', 'inspector', 'engineer', 'viewer', 'reviewer', 'member'].includes(role)
  if (['admin', 'manager'].includes(role)) return true
  if (role === 'assistant') return ['contacts', 'projects', 'tasks', 'calendar', 'files', 'finance', 'communication'].includes(area)
  if (['inspector', 'engineer'].includes(role)) return ['projects', 'tasks', 'calendar', 'files', 'reports', 'communication'].includes(area)
  return false
}

async function currentMembership(request, env, config, user, orgId) {
  const auth = request.headers.get('authorization') || ''
  const url = new URL(`${config.supabaseUrl.replace(/\/$/, '')}/rest/v1/memberships`)
  url.searchParams.set('select', 'role,permissions')
  url.searchParams.set('user_id', `eq.${user.id}`)
  if (orgId) url.searchParams.set('org_id', `eq.${orgId}`)
  const response = await upstreamFetch('supabase_auth', url.toString(), {
    signal: AbortSignal.timeout(10000),
    headers: {
      authorization: auth,
      apikey: config.supabaseAnonKey,
      accept: 'application/json',
    },
  })
  if (response.status >= 500 || response.status === 429) throw Object.assign(new Error('שירות ההרשאות אינו זמין כרגע'), { status: 503 })
  const memberships = response.ok ? await response.json() : []
  return Array.isArray(memberships) ? memberships[0] || null : null
}

async function requireOrgAreaAction(request, env, config, user, orgId, area, actions) {
  if (!orgId) throw Object.assign(new Error('חסר שיוך לארגון'), { status: 400 })
  const membership = await currentMembership(request, env, config, user, orgId)
  if (!membership || !actions.some(action => rolePermissionAllowed(membership.role, membership.permissions, area, action))) throw Object.assign(new Error('אין הרשאה לפעולה בארגון זה'), { status: 403 })
}

async function requireAreaAction(request, env, config, area, action) {
  const user = await getAuthenticatedUser(request, env, config)
  if (isDeveloper(user, config)) {
    await ensureDeveloperMembership(env, config, user)
    return user
  }

  const membership = await currentMembership(request, env, config, user)
  if (!membership || !rolePermissionAllowed(membership.role, membership.permissions, area, action)) {
    throw Object.assign(new Error('אין לחשבון הרשאה לפעולה הזו'), { status: 403 })
  }
  return user
}

async function requireGoogleAreaAction(request, env, config, area, action) {
  return requireAreaAction(request, env, config, area, action)
}

async function requireAnyAreaAction(request, env, config, checks) {
  const user = await getAuthenticatedUser(request, env, config)
  if (isDeveloper(user, config)) {
    await ensureDeveloperMembership(env, config, user)
    return user
  }

  const membership = await currentMembership(request, env, config, user)
  const allowed = membership && checks.some(({ area, action }) => rolePermissionAllowed(membership.role, membership.permissions, area, action))
  if (!allowed) throw Object.assign(new Error('אין לחשבון הרשאה לפעולה הזו'), { status: 403 })
  return user
}

async function requireOrgManager(request, env, config, orgId) {
  const user = await getAuthenticatedUser(request, env, config)
  if (isDeveloper(user, config)) {
    await ensureDeveloperMembership(env, config, user)
  }
  // A configured developer identity does not authorize an arbitrary target org.
  const auth = request.headers.get('authorization') || ''
  const response = await fetch(`${config.supabaseUrl.replace(/\/$/, '')}/rest/v1/rpc/is_org_admin`, {
    method: 'POST',
    headers: {
      authorization: auth,
      apikey: config.supabaseAnonKey,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ target_org: orgId }),
  })
  const allowed = response.ok ? await response.json() : false
  if (allowed !== true) throw Object.assign(new Error('רק מנהל יכול לנהל משתמשים'), { status: 403 })
  return user
}

function redirectUri(request) {
  return `${new URL(request.url).origin}/api/google/callback`
}

function localizedExternalError(value, fallback) {
  const message = cleanString(value)
  return /[\u0590-\u05ff]/.test(message) ? message : fallback
}

function inviteRedirectUri(request) {
  const origin = new URL(request.url).origin
  return /localhost|127\.0\.0\.1/i.test(origin) ? `${PRODUCTION_APP_URL}/?invite=1` : `${origin}/?invite=1`
}

function googleTokensKey(userId) {
  return `${GOOGLE_TOKENS_PREFIX}${userId}`
}

const freshGoogleTokens = new WeakMap()
const googleRefreshes = new WeakMap()
async function googleTokens(env, userId) {
  const fresh = freshGoogleTokens.get(environmentIdentity(env))?.get(userId)
  if (fresh && fresh.until > Date.now()) return fresh.tokens
  return (await sharedRead(env, googleTokensKey(userId))) || null
}

async function putGoogleTokens(env, userId, tokens) {
  await env.CONFIG.put(googleTokensKey(userId), JSON.stringify(tokens))
  const identity = environmentIdentity(env)
  googleRefreshFailures.get(identity)?.delete(userId)
  if (!freshGoogleTokens.has(identity)) freshGoogleTokens.set(identity, new Map())
  freshGoogleTokens.get(identity).set(userId, { tokens, until: Date.now() + 60000 })
}

const googleRefreshFailures = new WeakMap()
const googleRefreshCoordination = new WeakMap()
async function coordinatedGoogleRefresh(env,config,userId,force,stored) {
  const identity=environmentIdentity(env)
  if(!googleRefreshCoordination.has(identity))googleRefreshCoordination.set(identity,new Map())
  const states=googleRefreshCoordination.get(identity)
  let earlier=states.get(userId)
  const waitDeadline=Date.now()+5000
  while(earlier){
    // Each waiter creates its own timers. Never await another invocation's I/O.
    // A short lease lets a new request recover if the first owner is abandoned.
    while(!earlier.done && Date.now()<earlier.until)await new Promise(resolve=>setTimeout(resolve,10))
    if(earlier.done){if(earlier.error)throw earlier.error;return earlier.token}
    const current=states.get(userId)
    if(current===earlier)break
    if(Date.now()>=waitDeadline)throw Object.assign(new Error('חיבור Google מתעדכן. נסו שוב בעוד מספר שניות.'),{status:503,category:'temporarily_unavailable',dependency:'google_oauth'})
    earlier=current
  }
  const state={until:Date.now()+500,done:false}
  if(states.size>=1000)states.delete(states.keys().next().value)
  states.set(userId,state)
  try{const token=await refreshGoogleAccessToken(env,config,userId,force,stored);state.token=token;state.done=true;return token}
  catch(error){state.error=error;state.done=true;throw error}
  finally{if(states.get(userId)===state)states.delete(userId)}
}
async function validGoogleAccessToken(env, config, userId, force = false, stored) {
  const identity = environmentIdentity(env)
  const failure = googleRefreshFailures.get(identity)?.get(userId)
  if (failure?.until > Date.now()) throw failure.error
  // Pending provider I/O belongs to this invocation, like configuration reads.
  // Completed token/error values may be cached across invocations; promises may not.
  if (!googleRefreshes.has(env)) googleRefreshes.set(env, new Map())
  const pending = googleRefreshes.get(env)
  if (pending.has(userId)) return pending.get(userId)
  const operation = coordinatedGoogleRefresh(env, config, userId, force, stored)
  pending.set(userId, operation)
  try { return await operation }
  catch (error) {
    if (!googleRefreshFailures.has(identity)) googleRefreshFailures.set(identity, new Map())
    const failures = googleRefreshFailures.get(identity)
    if (failures.size >= 1000) failures.delete(failures.keys().next().value)
    failures.set(userId, { error, until: Date.now() + 60000 + Math.random() * 15000 })
    throw error
  } finally { if (pending.get(userId) === operation) pending.delete(userId) }
}
async function refreshGoogleAccessToken(env, config, userId, force = false, knownTokens) {
  const stored = knownTokens || await googleTokens(env, userId)
  if (!stored?.refresh_token && !stored?.access_token) throw Object.assign(new Error('Google Workspace עדיין לא מחובר לחשבון שלך'), { status: 409, category: 'reconnect_required', dependency: 'google_oauth' })
  if (!force && stored.access_token && Number(stored.expires_at || 0) > Date.now() + 60_000) return stored.access_token
  if (!stored.refresh_token) throw Object.assign(new Error('חיבור Google שלך פג. יש להתחבר מחדש בהגדרות.'), { status: 409, category: 'reconnect_required', dependency: 'google_oauth' })
  const response = await upstreamFetch('google_oauth', 'https://oauth2.googleapis.com/token', {
    signal: AbortSignal.timeout(10000),
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: config.googleClientId || '',
      client_secret: config.googleClientSecret || '',
      refresh_token: stored.refresh_token,
      grant_type: 'refresh_token',
    }),
  })
  const body = await upstreamJson(response, 'google_oauth')
  if (!response.ok || !body.access_token) throw Object.assign(new Error('לא ניתן לרענן את חיבור Google'), { status: body.error === 'invalid_grant' ? 409 : response.status === 429 ? 429 : 503, dependency:'google_oauth', category: body.error === 'invalid_grant' ? 'reconnect_required' : ['invalid_client', 'unauthorized_client'].includes(body.error) ? 'configuration_error' : response.status === 429 ? 'provider_rate_limit' : 'temporarily_unavailable' })
  const next = { ...stored, access_token: body.access_token, expires_at: Date.now() + Number(body.expires_in || 3600) * 1000 }
  await putGoogleTokens(env, userId, next)
  return next.access_token
}

async function googleFetch(env, config, userId, url, init = {}) {
  const execute = async () => {
    let token = await validGoogleAccessToken(env, config, userId)
    let response = await upstreamFetch('google', url, { signal: AbortSignal.timeout(20000), ...init, headers: { authorization: `Bearer ${token}`, ...(init.headers || {}) } })
    if (response.status === 401) {
      token = await validGoogleAccessToken(env, config, userId, true)
      response = await upstreamFetch('google', url, { signal: AbortSignal.timeout(20000), ...init, headers: { authorization: `Bearer ${token}`, ...(init.headers || {}) } })
    }
    return response
  }
  if (config.dailyGoogleRead && (!init.method || init.method === 'GET')) return cachedGoogleRead(env, userId, url, execute, config.forceGoogleRead)
  return execute()
}

function decodeBase64UrlUtf8(value = '') {
  if (!value) return ''
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4)
  const binary = atob(normalized)
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0))
  return new TextDecoder().decode(bytes)
}

function utf8ToBase64(value) {
  const bytes = new TextEncoder().encode(value)
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  return btoa(binary)
}

function utf8ToBase64Url(value) {
  return utf8ToBase64(value).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function headerValue(headers = [], name) {
  return headers.find((header) => String(header.name || '').toLowerCase() === name.toLowerCase())?.value || ''
}

function stripHtml(html) {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#39;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s+/g, '\n')
    .trim()
}

function mimeBody(payload) {
  if (!payload) return ''
  if (payload.mimeType === 'text/plain' && payload.body?.data) return decodeBase64UrlUtf8(payload.body.data)
  const parts = Array.isArray(payload.parts) ? payload.parts : []
  for (const part of parts) {
    const text = mimeBody(part)
    if (text && (part.mimeType === 'text/plain' || !/<[^>]+>/.test(text))) return text
  }
  if (payload.mimeType === 'text/html' && payload.body?.data) return stripHtml(decodeBase64UrlUtf8(payload.body.data))
  for (const part of parts) {
    if (part.mimeType === 'text/html' && part.body?.data) return stripHtml(decodeBase64UrlUtf8(part.body.data))
  }
  // Binary MIME parts are attachments, never message text.
  return payload.mimeType?.startsWith('text/') && payload.body?.data ? decodeBase64UrlUtf8(payload.body.data) : ''
}

function mimeHtml(payload) {
  if (!payload || payload.filename) return ''
  if (payload.mimeType === 'text/html' && payload.body?.data) return decodeBase64UrlUtf8(payload.body.data)
  for (const part of payload.parts || []) { const html = mimeHtml(part); if (html) return html }
  return ''
}
async function handleMailSignature(request, env, config) {
  const user = await requireUser(request, env, config)
  const key = `mail-signature:${user.id}`
  if (request.method === 'PUT') {
    const body = await parseBody(request)
    if (typeof body.html !== 'string' || body.html.length > 3 * 1024 * 1024) throw Object.assign(new Error('החתימה גדולה מדי. השתמשו בתמונות קטנות יותר.'), { status: 413 })
    await env.CONFIG.put(key, JSON.stringify({ html: cleanMailHtml(body.html), enabled: body.enabled !== false }))
  }
  return apiJson(request, await env.CONFIG.get(key, 'json') || { html: '', enabled: true })
}
function normalizeGmailMessage(message) {
  const headers = message.payload?.headers || []
  return {
    id: message.id,
    threadId: message.threadId,
    from: headerValue(headers, 'From'),
    to: headerValue(headers, 'To'),
    subject: headerValue(headers, 'Subject'),
    date: headerValue(headers, 'Date') || (message.internalDate ? new Date(Number(message.internalDate)).toISOString() : ''),
    body: mimeBody(message.payload),
    htmlBody: mimeHtml(message.payload),
    snippet: message.snippet || '',
    unread: (message.labelIds || []).includes('UNREAD'),
    incoming: !(message.labelIds || []).includes('SENT'),
    attachments: gmailAttachments(message.payload),
    cc: headerValue(headers, 'Cc'),
  }
}

function gmailAttachments(payload) {
  if (!payload) return []
  return [...(payload.filename ? [{ id: payload.partId || '0', attachmentId: payload.body?.attachmentId || '', name: payload.filename, type: payload.mimeType || 'application/octet-stream', size: Number(payload.body?.size || 0) }] : []), ...(payload.parts || []).flatMap(gmailAttachments)]
}

async function handleGmailAttachment(request, env, config) {
  const user = await requireGoogleAreaAction(request, env, config, 'communication', 'view')
  const params = new URL(request.url).searchParams
  const messageId = params.get('messageId') || ''
  const partId = params.get('partId') || ''
  if (!/^[a-zA-Z0-9_-]{1,160}$/.test(messageId) || !/^[0-9.]{1,80}$/.test(partId)) throw Object.assign(new Error('מזהה קובץ מצורף לא תקין'), { status: 400 })
  const response = await googleFetch(env, { ...config, dailyGoogleRead: false }, user.id, `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(messageId)}?format=full`)
  if (!response.ok) throw Object.assign(new Error('ההודעה אינה זמינה בחשבון שלך'), { status: response.status })
  const message = await response.json()
  const find = part => (part.partId || '0') === partId && part.filename ? part : (part.parts || []).map(find).find(Boolean)
  const part = find(message.payload || {})
  if (!part) throw Object.assign(new Error('הקובץ המצורף לא נמצא בהודעה'), { status: 404 })
  if (Number(part.body?.size || 0) > 25 * 1024 * 1024) throw Object.assign(new Error('לקובץ מעל 25 MB השתמשו בפתיחה ב-Gmail'), { status: 413 })
  let data = part.body?.data
  if (!data && part.body?.attachmentId) {
    const download = await googleFetch(env, { ...config, dailyGoogleRead: false }, user.id, `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(part.body.attachmentId)}`)
    if (!download.ok) throw Object.assign(new Error('הורדת הקובץ המצורף נכשלה'), { status: download.status })
    data = (await download.json()).data
  }
  if (typeof data !== 'string' || data.length > 35 * 1024 * 1024) throw Object.assign(new Error('הקובץ אינו זמין להורדה כאן. פתחו ב-Gmail'), { status: 413 })
  return apiJson(request, { name: part.filename, type: part.mimeType || 'application/octet-stream', data })
}

async function handleGoogleAuthUrl(request, env, config) {
  const user = await requireUser(request, env, config)
  if (!config.googleClientId || !config.googleClientSecret) throw Object.assign(new Error('החיבור ל-Google עדיין לא זמין.'), { status: 503 })
  const driveRead = new URL(request.url).searchParams.get('driveRead') === 'true'
  const state = crypto.randomUUID()
  const callback = redirectUri(request)
  await env.CONFIG.put(`${OAUTH_STATE_PREFIX}${state}`, JSON.stringify({ userId: user.id, email: user.email || '', redirectUri: callback, createdAt: Date.now() }), { expirationTtl: 600 })
  const params = new URLSearchParams({
    client_id: config.googleClientId,
    redirect_uri: callback,
    response_type: 'code',
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    state,
    scope: [
      'openid',
      'email',
      'https://www.googleapis.com/auth/gmail.modify',
      'https://www.googleapis.com/auth/calendar',
      'https://www.googleapis.com/auth/drive.file',
      ...(driveRead ? ['https://www.googleapis.com/auth/drive.metadata.readonly'] : []),
    ].join(' '),
  })
  return apiJson(request, { url: `https://accounts.google.com/o/oauth2/v2/auth?${params}` })
}

async function handleGoogleCallback(request, env, config) {
  const url = new URL(request.url)
  const code = url.searchParams.get('code') || ''
  const state = url.searchParams.get('state') || ''
  const oauthError = url.searchParams.get('error')
  if (oauthError) return new Response('חיבור Google בוטל או נכשל.', { status: 400 })
  if (!code || !state) return new Response('החיבור ל-Google נכשל. נסו שוב.', { status: 400 })
  const stateKey = `${OAUTH_STATE_PREFIX}${state}`
  const stateData = await env.CONFIG.get(stateKey, 'json')
  if (!stateData?.userId || (stateData.redirectUri && stateData.redirectUri !== redirectUri(request))) return new Response('בקשת החיבור פגה או אינה תקפה. התחילו את החיבור מחדש באותה סביבה.', { status: 400 })
  await env.CONFIG.delete(stateKey)

  const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: config.googleClientId || '',
      client_secret: config.googleClientSecret || '',
      redirect_uri: redirectUri(request),
      grant_type: 'authorization_code',
    }),
  })
  const tokenBody = await tokenResponse.json()
  if (!tokenResponse.ok || !tokenBody.access_token) return new Response('לא ניתן להשלים את חיבור Google.', { status: 502 })

  const previous = await googleTokens(env, stateData.userId)
  let email = ''
  const profileResponse = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile', { headers: { authorization: `Bearer ${tokenBody.access_token}` } })
  if (profileResponse.ok) email = String((await profileResponse.json()).emailAddress || '')
  const stored = {
    access_token: tokenBody.access_token,
    refresh_token: tokenBody.refresh_token || (email && previous?.email === email ? previous.refresh_token : '') || '',
    expires_at: Date.now() + Number(tokenBody.expires_in || 3600) * 1000,
    scope: tokenBody.scope || '',
    email,
    connectedBy: stateData.email || '',
    connectedAt: new Date().toISOString(),
  }
  await env.CONFIG.put(`google-read-epoch:${stateData.userId}`, crypto.randomUUID())
  await putGoogleTokens(env, stateData.userId, stored)
  return Response.redirect(`${url.origin}/?google=connected#app?page=settings`, 302)
}

async function handleGmailThread(request, env, config) {
  const user = await requireGoogleAreaAction(request, env, config, 'communication', 'view')
  const threadId = new URL(request.url).searchParams.get('threadId') || ''
  if (!threadId) throw Object.assign(new Error('לא נמצאה התכתבות.'), { status: 400 })
  const response = await googleFetch(env, { ...config, dailyGoogleRead: false }, user.id, `https://gmail.googleapis.com/gmail/v1/users/me/threads/${encodeURIComponent(threadId)}?format=full`)
  const body = await response.json()
  if (!response.ok) throw Object.assign(new Error(localizedExternalError(body.error?.message, 'טעינת שרשור Gmail נכשלה')), { status: response.status })
  return apiJson(request, { messages: (body.messages || []).map(normalizeGmailMessage), mailboxEmail: (await googleTokens(env, user.id))?.email || '' })
}

async function inboxUnread(env, config, userId) {
  const response = await googleFetch(env, { ...config, dailyGoogleRead: false }, userId, 'https://gmail.googleapis.com/gmail/v1/users/me/labels/INBOX')
  return gmailUnreadResponse(response)
}

async function handleGmailState(request, env, config) {
  const trash = new URL(request.url).pathname.endsWith('/trash')
  const unread = new URL(request.url).pathname.endsWith('/unread')
  const user = await requireGoogleAreaAction(request, env, config, 'communication', trash ? 'delete' : 'view')
  if (request.method === 'GET') return apiJson(request, { unreadCount: await inboxUnread(env, config, user.id) })
  const body = await parseBody(request)
  if (!/^[a-zA-Z0-9_-]{1,160}$/.test(body.threadId || '')) throw Object.assign(new Error('מזהה התכתבות לא תקין'), { status: 400 })
  const response = await googleFetch(env, config, user.id, `https://gmail.googleapis.com/gmail/v1/users/me/threads/${encodeURIComponent(body.threadId)}/${trash ? 'trash' : 'modify'}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(trash ? {} : unread ? { addLabelIds: ['UNREAD'] } : { removeLabelIds: ['UNREAD'] }),
  })
  if (!response.ok) throw Object.assign(new Error(trash ? 'העברת המייל לאשפה נכשלה' : 'סנכרון סטטוס הקריאה עם Gmail נכשל'), { status: response.status })
  await env.CONFIG.put(`google-read-epoch:${user.id}`, crypto.randomUUID())
  try {
    const linkKey = `gmail-project-mail:${user.id}:${body.threadId}`
    const link = await env.CONFIG.get(linkKey, 'json')
    if (link && !trash) await env.CONFIG.put(linkKey, JSON.stringify({ ...link, unread }))
  } catch { console.error('Gmail linked read state refresh pending') }
  // The mutation has succeeded. A subsequent counter failure must not imply it failed.
  const unreadCount = await inboxUnread(env, config, user.id).catch(() => null)
  return apiJson(request, { ok: true, unreadCount })
}

async function handleGmailImages(request, env, config) {
  const user = await requireGoogleAreaAction(request, env, config, 'communication', 'view')
  const id = new URL(request.url).searchParams.get('messageId') || ''
  if (!/^[a-zA-Z0-9_-]{1,160}$/.test(id)) throw Object.assign(new Error('מזהה הודעה לא תקין'), { status: 400 })
  const response = await googleFetch(env, config, user.id, `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(id)}?format=full`)
  if (!response.ok) throw Object.assign(new Error('טעינת תמונות ההודעה נכשלה'), { status: response.status })
  const payload = (await response.json()).payload
  const parts = []; const collect = (part) => { if (!part) return; parts.push(part); for (const child of part.parts || []) collect(child) }; collect(payload)
  const images = {}; let total = 0
  for (const part of parts) {
    const cid = headerValue(part.headers, 'Content-ID').replace(/^<|>$/g, '')
    if (!cid || !/^image\/(png|jpeg|gif|webp)$/.test(part.mimeType) || part.body?.size > 2 * 1024 * 1024 || Object.keys(images).length >= 10) continue
    let data = part.body?.data
    if (!data && part.body?.attachmentId) {
      const attachment = await googleFetch(env, config, user.id, `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(id)}/attachments/${encodeURIComponent(part.body.attachmentId)}`)
      if (!attachment.ok) throw Object.assign(new Error('טעינת תמונה מצורפת נכשלה'), { status: attachment.status })
      data = (await attachment.json()).data
    }
    if (!data || data.length > 3 * 1024 * 1024) continue
    total += data.length * 3 / 4; if (total > 8 * 1024 * 1024) break
    images[cid] = `data:${part.mimeType};base64,${data.replace(/-/g, '+').replace(/_/g, '/')}`
  }
  return apiJson(request, { images })
}

async function handleGmailLinks(request, env, config) {
  const writing = request.method !== 'GET'
  const user = await requireGoogleAreaAction(request, env, config, 'communication', request.method === 'DELETE' ? 'delete' : writing ? 'edit' : 'view')
  // Never accept an owner ID from the browser. Links belong to the authenticated mailbox.
  const key = `gmail-task-links:${user.id}`
  const links = await env.CONFIG.get(key, 'json') || {}
  if (writing) {
    const body = await parseBody(request)
    const taskId = cleanString(body.taskId)
    const threadId = cleanString(body.threadId)
    if (!taskId || !/^[a-zA-Z0-9_-]{1,160}$/.test(taskId) || (request.method !== 'DELETE' && !/^[a-zA-Z0-9_-]{1,160}$/.test(threadId))) throw Object.assign(new Error('שיוך מייל לא תקין'), { status: 400 })
    if (request.method === 'DELETE') { delete links[taskId]; await env.CONFIG.put(key, JSON.stringify(links)); return apiJson(request, { links }) }
    // Validate the thread against this user's Google account before storing its reference.
    const response = await googleFetch(env, config, user.id, `https://gmail.googleapis.com/gmail/v1/users/me/threads/${encodeURIComponent(threadId)}?format=minimal`)
    if (!response.ok) throw Object.assign(new Error('ההתכתבות אינה זמינה בחשבון Google שלך'), { status: response.status })
    links[taskId] = { threadId, to: cleanString(body.to) }
    await env.CONFIG.put(key, JSON.stringify(links))
  }
  return apiJson(request, { links })
}

// Project references are private to the authenticated mailbox, like existing task links.
async function mailProjectContext(request, env, config, user, body) {
  if (!body.projectId || !body.orgId) throw Object.assign(new Error('יש לבחור פרויקט'), { status: 400 })
  await requireAreaAction(request, env, config, 'projects', 'view')
  const response = await fetch(`${config.supabaseUrl.replace(/\/$/, '')}/rest/v1/rpc/get_workspace_state`, {
    method: 'POST', headers: { authorization: request.headers.get('authorization'), apikey: config.supabaseAnonKey, 'content-type': 'application/json' },
    body: JSON.stringify({ target_org: body.orgId }),
  })
  if (!response.ok) throw Object.assign(new Error('לא ניתן לאמת את הפרויקט'), { status: 403 })
  const rows = await response.json(); const workspace = (Array.isArray(rows) ? rows[0] : rows)?.data
  if (!workspace?.projects?.some(project => project.id === body.projectId)) throw Object.assign(new Error('הפרויקט אינו זמין בחשבון שלך'), { status: 403 })
  if (body.taskId && !workspace.tasks?.some(task => task.id === body.taskId && task.projectId === body.projectId)) throw Object.assign(new Error('המשימה אינה שייכת לפרויקט או אינה זמינה'), { status: 400 })
  const categoryIds = [...new Set(Array.isArray(body.categoryIds) ? body.categoryIds : [])]
  const project = workspace.projects.find(project => project.id === body.projectId)
  if (categoryIds.some(id => !workspace.categories?.some(category => category.id === id))) throw Object.assign(new Error('מקצוע אינו משויך לפרויקט'), { status: 400 })
  const tokens = await googleTokens(env, user.id)
  return { categoryIds, orgId: body.orgId, projectId: body.projectId, taskId: body.taskId || null, contactId: null, mailbox: tokens?.email || '', updatedAt: new Date().toISOString() }
}

async function handleProjectMailLinks(request, env, config) {
  const user = await requireGoogleAreaAction(request, env, config, 'communication', request.method === 'GET' ? 'view' : request.method === 'DELETE' ? 'delete' : 'edit')
  const prefix = `gmail-project-mail:${user.id}:`
  if (request.method === 'GET') {
    await requireAreaAction(request, env, config, 'projects', 'view')
    const tokens = await googleTokens(env, user.id)
    let cursor; const links = []
    do {
      const page = await env.CONFIG.list({ prefix, cursor })
      const records = await Promise.all(page.keys.map(key => env.CONFIG.get(key.name, 'json')))
      links.push(...records.filter(record => record && record.mailbox === (tokens?.email || '')))
      cursor = page.list_complete ? undefined : page.cursor
    } while (cursor)
    const projectId=new URL(request.url).searchParams.get('projectId')
    if (!projectId) return apiJson(request,{links})
    const scoped=links.filter(link=>link.projectId===projectId)
    const refreshed=[]
    for(let offset=0;offset<scoped.length;offset+=5){
      const batch=await Promise.all(scoped.slice(offset,offset+5).map(async link=>{
        const response=await googleFetch(env,config,user.id,`https://gmail.googleapis.com/gmail/v1/users/me/threads/${encodeURIComponent(link.threadId)}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Date`)
        if(response.status===404)return null
        if(!response.ok)throw Object.assign(new Error('סנכרון התכתבויות הפרויקט נכשל'),{status:response.status})
        const thread=await response.json();const messages=(thread.messages || []).filter(message=>!(message.labelIds || []).includes('TRASH'));const last=messages.at(-1)
        if(!last)return null
        const headers=last.payload?.headers || []
        return {...link,subject:headerValue(headers,'Subject'),from:headerValue(headers,'From'),to:headerValue(headers,'To'),snippet:last.snippet || '',date:last.internalDate?new Date(Number(last.internalDate)).toISOString():headerValue(headers,'Date'),incoming:!(last.labelIds || []).includes('SENT'),unread:messages.some(message=>(message.labelIds || []).includes('UNREAD'))}
      }))
      refreshed.push(...batch.filter(Boolean))
    }
    return apiJson(request,{links:refreshed})
  }
  const body = await parseBody(request)
  if (!/^[a-zA-Z0-9_-]{1,160}$/.test(body.threadId || '')) throw Object.assign(new Error('מזהה התכתבות לא תקין'), { status: 400 })
  const context = await mailProjectContext(request, env, config, user, body)
  const key = prefix + body.threadId
  if (request.method === 'DELETE') {
    const previous = await env.CONFIG.get(key, 'json')
    if (previous && (previous.orgId !== context.orgId || previous.projectId !== context.projectId)) throw Object.assign(new Error('שיוך הפרויקט השתנה. רעננו ונסו שוב.'), { status: 409 })
    await env.CONFIG.delete(key)
    return apiJson(request, { ok: true })
  }
  const response = await googleFetch(env, config, user.id, `https://gmail.googleapis.com/gmail/v1/users/me/threads/${encodeURIComponent(body.threadId)}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Date`)
  if (!response.ok) throw Object.assign(new Error('ההתכתבות אינה זמינה בחשבון Google שלך'), { status: response.status })
  const last = (await response.json()).messages?.at(-1) || {}
  const link = { ...context, threadId: body.threadId, ...normalizeGmailMessage(last), id: undefined, body: undefined, htmlBody: undefined }
  // normalizeGmailMessage may omit threadId in provider metadata; use the verified request ID.
  link.threadId = body.threadId
  await env.CONFIG.put(key, JSON.stringify(link))
  return apiJson(request, { link })
}

async function handleGmailInbox(request, env, config) {
  const user = await requireGoogleAreaAction(request, env, config, 'communication', 'view')
  const url = new URL(request.url)
  const api = new URL('https://gmail.googleapis.com/gmail/v1/users/me/messages')
  const folder = url.searchParams.get('folder') || 'inbox'
  if (!['inbox', 'sent'].includes(folder)) throw Object.assign(new Error('תיקיית דואר אינה תקינה'), { status: 400 })
  api.searchParams.set('labelIds', folder === 'sent' ? 'SENT' : 'INBOX'); api.searchParams.set('maxResults', '20')
  const query = (url.searchParams.get('q') || '').trim().slice(0, 500)
  if (query) api.searchParams.set('q', query)
  if (url.searchParams.get('pageToken')) api.searchParams.set('pageToken', url.searchParams.get('pageToken'))
  // Read the cursor before listing so mutations during the listing are seen on the next poll.
  const profile = await googleFetch(env, config, user.id, 'https://gmail.googleapis.com/gmail/v1/users/me/profile')
  if (!profile.ok) throw Object.assign(new Error('לא ניתן לסנכרן את חשבון Gmail'), { status: profile.status })
  const { historyId } = await profile.json()
  const response = await googleFetch(env, config, user.id, api.toString()); const body = await response.json()
  if (!response.ok) throw Object.assign(new Error(localizedExternalError(body.error?.message, 'טעינת תיבת הדואר נכשלה')), { status: response.status })
  const messages = await Promise.all((body.messages || []).map(async message => {
    const detail = await googleFetch(env, config, user.id, `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(message.id)}?format=full`)
    if (!detail.ok) throw Object.assign(new Error('טעינת הודעה נכשלה. נסו לרענן.'), { status: detail.status })
    const normalized = normalizeGmailMessage(await detail.json())
    return { ...normalized, body: '', htmlBody: '' }
  }))
  return apiJson(request, { messages, nextPageToken: body.nextPageToken || '', unreadCount: await inboxUnread(env, config, user.id), historyId })
}

async function handleGmailChanges(request, env, config) {
  const user = await requireGoogleAreaAction(request, env, config, 'communication', 'view')
  const cursor = new URL(request.url).searchParams.get('historyId') || ''
  if(!cursor){const response=await googleFetch(env,config,user.id,'https://gmail.googleapis.com/gmail/v1/users/me/profile');if(!response.ok)throw Object.assign(new Error('לא ניתן לקרוא את סמן הסנכרון'),{status:response.status});const profile=await response.json();return apiJson(request,{changed:true,reset:true,historyId:profile.historyId})}
  if (!/^\d{1,30}$/.test(cursor)) throw Object.assign(new Error('חסר סמן סנכרון תקין'), { status: 400 })
  const response = await googleFetch(env, config, user.id, `https://gmail.googleapis.com/gmail/v1/users/me/history?startHistoryId=${cursor}&maxResults=100`)
  if (response.status === 404) return apiJson(request, { changed: true, reset: true, historyId: '' })
  if (!response.ok) throw Object.assign(new Error('סנכרון Gmail נכשל. הרענון ינסה שוב בהדרגה.'), { status: response.status })
  const result = await response.json()
  // A changed mailbox is re-listed in the active view only, bounded to 20 messages.
  // Never advance past unconsumed history; the refreshed listing supplies a new cursor.
  const removedIds=[],inboxRemovedIds=[],readStates=[]
  for(const item of result.history || []) {
    for(const row of item.messagesDeleted || [])removedIds.push(row.message.id)
    for(const row of item.labelsRemoved || []) {
      if(row.labelIds?.includes('INBOX'))inboxRemovedIds.push(row.message.id)
      if(row.labelIds?.includes('UNREAD'))readStates.push({id:row.message.id,unread:false})
    }
    for(const row of item.labelsAdded || []) {
      if(row.labelIds?.includes('TRASH'))removedIds.push(row.message.id)
      if(row.labelIds?.includes('UNREAD'))readStates.push({id:row.message.id,unread:true})
    }
  }
  return apiJson(request, { changed: !!result.history?.length || !!result.nextPageToken, reset: false, historyId: result.nextPageToken ? cursor : result.historyId || cursor,removedIds,inboxRemovedIds,readStates })
}

async function handleTaskNotifications(request, env, config) {
  const user = await requireAnyAreaAction(request, env, config, [{ area: 'tasks', action: 'create' }, { area: 'tasks', action: 'edit' }])
  await requireAreaAction(request, env, config, 'communication', 'create')
  const { orgId, notificationId } = await parseBody(request)
  if (!orgId) throw Object.assign(new Error('חסר ארגון'), { status: 400 })
  const admin = supabaseAdmin(env, config)
  const membership = await admin.from('memberships').select('role').eq('org_id', orgId).eq('user_id', user.id).maybeSingle()
  if (!membership.data || membership.error || membership.data.role === 'external') throw Object.assign(new Error('אין גישה לארגון'), { status: 403 })
  if (notificationId) {
    // Retry only a confirmed provider rejection, never an ambiguous send.
    await admin.from('task_notifications').update({ state: 'pending', error: null }).eq('id', notificationId).eq('org_id', orgId).eq('assigned_by', user.id).eq('state', 'failed')
  }
  return apiJson(request, await deliverTaskNotifications(env, config, admin, orgId, user.id))
}

function taskDeliveryDependencies(env, config, admin) {
  return {
    authorized: async row => {
      if(row.access_hash && (row.access_revoked_at || Date.parse(row.access_expires_at)<=Date.now()))return false
      const member = await admin.from('memberships').select('role,permissions').eq('org_id',row.org_id).eq('user_id',row.sender_id).maybeSingle()
      if (member.error) throw new Error('לא ניתן לאמת את הרשאות השולח')
      if (!member.data || member.data.role === 'external' || !rolePermissionAllowed(member.data.role,member.data.permissions,'communication','create') || !['create','edit'].some(action => rolePermissionAllowed(member.data.role,member.data.permissions,'tasks',action))) return false
      const workspace = await admin.from('workspace_state').select('data').eq('org_id',row.org_id).single()
      if (workspace.error) throw new Error('לא ניתן לאמת את המשימה לפני השליחה')
      const task = workspace.data?.data?.tasks?.find(task => task.id === row.task_id)
      const contact = workspace.data?.data?.contacts?.find(contact => contact.id === task?.externalContactId)
      return eligibleAssignment(workspace.data?.data,task,contact) && contact?.id === row.contact_id && contact.email?.trim().toLowerCase() === row.recipient.toLowerCase()
    },
    connect: senderId => validGoogleAccessToken(env,config,senderId),
    send: async row => {
      const payload = await buildGmailMessage({to:row.recipient,subject:row.subject,body:row.body},env,config,row.sender_id)
      return googleFetch(env,config,row.sender_id,'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload)})
    },
    onSent: async (row,message) => {
      const key = `gmail-task-links:${row.sender_id}`
      const links = await env.CONFIG.get(key,'json') || {}
      await env.CONFIG.put(key,JSON.stringify({...links,[row.task_id]:{threadId:message.threadId,to:row.recipient}}))
    },
  }
}

async function handleTaskDeliveries(request, env, config) {
  const user = await getAuthenticatedUser(request,env,config)
  const body = request.method === 'GET' ? Object.fromEntries(new URL(request.url).searchParams) : await parseBody(request)
  const orgId = cleanString(body.orgId); const taskId = cleanString(body.taskId)
  await requireOrgAreaAction(request,env,config,user,orgId,'tasks',request.method==='GET' ? ['view'] : ['create','edit'])
  await requireOrgAreaAction(request,env,config,user,orgId,'communication',request.method==='GET' ? ['view'] : ['create'])
  const membership = await currentMembership(request,env,config,user,orgId)
  if (membership?.role === 'external') throw Object.assign(new Error('אין הרשאה לשליחת משימות'),{status:403})
  const admin = supabaseAdmin(env,config)
  if (request.method === 'GET') {
    const result = await admin.from('task_deliveries').select('*').eq('org_id',orgId).eq('sender_id',user.id).eq('task_id',taskId).order('created_at',{ascending:false}).limit(30)
    if (result.error) throw Object.assign(new Error('טעינת מצב השליחה נכשלה. ודאו שהמיגרציה הוחלה.'),{status:502})
    return apiJson(request,{deliveries:result.data})
  }
  if (request.method === 'PATCH') {
    const result = await admin.from('task_deliveries').select('*').eq('id',cleanString(body.id)).eq('org_id',orgId).eq('sender_id',user.id).eq('task_id',taskId).maybeSingle()
    if (result.error || !result.data) throw Object.assign(new Error('השליחה אינה זמינה'),{status:404})
    const row = result.data
    if (body.action === 'revoke') {
      const revoked=await admin.from('task_deliveries').update({access_revoked_at:new Date().toISOString()}).eq('id',row.id)
      if(revoked.error)throw Object.assign(new Error('ביטול הגישה נכשל'),{status:502})
      return apiJson(request,{ok:true})
    }
    if (!['pending','failed'].includes(row.state) || row.revision !== body.revision) throw Object.assign(new Error('השליחה כבר בטיפול או השתנתה. רעננו לפני פעולה נוספת.'),{status:409})
    let update = {state:'cancelled',revision:row.revision+1,error:null,access_revoked_at:new Date().toISOString()}
    if (body.action === 'reschedule') {
      const date = Date.parse(body.scheduledAt)
      if (!Number.isFinite(date) || date <= Date.now()) throw Object.assign(new Error('יש לבחור מועד עתידי'),{status:400})
      update = {...update,state:'pending',scheduled_at:new Date(date).toISOString(),next_attempt_at:new Date(date).toISOString(),access_revoked_at:null,access_expires_at:new Date(date+30*86400000).toISOString()}
    } else if (body.action !== 'cancel') throw Object.assign(new Error('פעולה אינה תקינה'),{status:400})
    const saved = await admin.from('task_deliveries').update(update).eq('id',row.id).eq('revision',row.revision).in('state',['pending','failed']).select('id')
    if (saved.error || !saved.data?.length) throw Object.assign(new Error('מצב השליחה השתנה. רעננו.'),{status:409})
    return apiJson(request,{ok:true})
  }
  const state = await admin.from('workspace_state').select('data').eq('org_id',orgId).single()
  if (state.error) throw Object.assign(new Error('לא ניתן לבדוק את שמירת המשימה'),{status:502})
  const task = state.data?.data?.tasks?.find(task => task.id === taskId)
  const contact = state.data?.data?.contacts?.find(contact => contact.id === task?.externalContactId)
  if (!eligibleAssignment(state.data?.data,task,contact) || !validEmail(contact.email) || contact.id !== body.contactId || contact.email.trim().toLowerCase() !== cleanString(body.recipient).toLowerCase()) throw Object.assign(new Error('יש לשמור את המשימה ואיש הקשר לפני אישור השליחה'),{status:409})
  const subject = cleanString(body.subject); const text = cleanString(body.body)
  const date = body.scheduledAt ? Date.parse(body.scheduledAt) : Date.now()
  if (!subject || subject.length > 250 || !text || text.length > 9500 || !Number.isFinite(date) || (body.scheduledAt && date <= Date.now()) || !/^[0-9a-f-]{36}$/i.test(body.requestKey)) throw Object.assign(new Error('יש לבדוק נושא, תוכן ומועד שליחה'),{status:400})
  const token=crypto.randomUUID().replaceAll('-','')+crypto.randomUUID().replaceAll('-','')
  const link=`${PRODUCTION_APP_URL}/#task-access=${token}`
  const row = {org_id:orgId,sender_id:user.id,task_id:taskId,contact_id:contact.id,recipient:contact.email.trim(),subject,body:text+'\n\nפתיחת המשימה ושליחת תגובה:\n'+link,request_key:body.requestKey,scheduled_at:new Date(date).toISOString(),access_hash:await accessHash(token),access_expires_at:new Date(date+30*86400000).toISOString()}
  const saved = await admin.from('task_deliveries').upsert(row,{onConflict:'org_id,sender_id,request_key',ignoreDuplicates:true})
  if (saved.error) throw Object.assign(new Error('שמירת השליחה נכשלה'),{status:502})
  // A repeated request key returns its prior result; it never creates a second send.
  const current = await admin.from('task_deliveries').select('*').eq('org_id',orgId).eq('sender_id',user.id).eq('request_key',body.requestKey).single()
  if (current.error) throw Object.assign(new Error('בדיקת השליחה נכשלה'),{status:502})
  if (!body.scheduledAt) await runTaskDeliveries(admin,taskDeliveryDependencies(env,config,admin),{senderId:user.id,orgId,id:current.data.id,limit:1})
  const result = await admin.from('task_deliveries').select('*').eq('id',current.data.id).single()
  return apiJson(request,{delivery:result.data || current.data})
}

async function deliverTaskNotifications(env, config, admin, orgId, senderId, limit = 20, backgroundOnly = false) {
  let query = admin.from('task_notifications').select('*').eq('org_id', orgId).eq('assigned_by', senderId).eq('state', 'pending'); if (backgroundOnly) query = query.eq('background_ready', true)
  const pending = await query.order('created_at').limit(limit)
  if (pending.error) throw Object.assign(new Error('טעינת התראות המשימות נכשלה'), { status: 502 })
  let sent = 0; let failed = 0
  for (const notification of pending.data || []) {
    const workspace = await admin.from('workspace_state').select('data').eq('org_id', orgId).single()
    const task = workspace.data?.data?.tasks?.find(task => task.id === notification.task_id && task.assigneeId === notification.user_id && (task.projectId || null) === (notification.project_id || null))
    const recipient = await admin.from('memberships').select('role').eq('org_id', orgId).eq('user_id', notification.user_id).maybeSingle()
    const grant = recipient.data?.role === 'external' ? await admin.from('project_collaborators').select('project_id').eq('org_id', orgId).eq('user_id', notification.user_id).eq('project_id', notification.project_id).maybeSingle() : null
    if (workspace.error || recipient.error || grant?.error) throw Object.assign(new Error('אימות גישת המשימה נכשל. ההתראה נשארת בתור לשליחה.'), { status: 502 })
    if (!task || !recipient.data || (grant && !grant.data)) { await admin.from('task_notifications').update({ state: 'cancelled' }).eq('id', notification.id).eq('state', 'pending'); continue }
    const claimed = await admin.from('task_notifications').update({ state: 'sending', delivery_started_at: new Date().toISOString() }).eq('id', notification.id).eq('state', 'pending').select('id')
    if (claimed.error || !claimed.data?.length) continue
    let attempted = false
    try {
      const link = `${PRODUCTION_APP_URL}/#app?page=tasks&task=${encodeURIComponent(task.id)}`
      const body = `הוקצתה לך משימה: ${task.title}\nסטטוס: ${task.status}\nתאריך יעד: ${task.dueDate || 'לא נקבע'}\nלצפייה ועדכון במערכת: ${link}`
      const payload = await buildGmailMessage({ to: notification.email, subject: `משימה לטיפול: ${task.title}`, body }, env, config, senderId)
      // Check connection before the write; connection failures are safely retryable.
      await validGoogleAccessToken(env, config, senderId)
      attempted = true
      const response = await googleFetch(env, config, senderId, 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) })
      if (!response.ok) { attempted = response.status >= 500 || response.status === 408; throw new Error(attempted ? 'לא התקבל אישור ודאי לשליחה מ-Google. יש לבדוק את תיקיית נשלח.' : 'Google דחה את שליחת התראת המשימה') }
      const saved = await admin.from('task_notifications').update({ state: 'sent', error: null }).eq('id', notification.id)
      if (saved.error) throw new Error('המייל נשלח, אך אישור השליחה לא נשמר. אין לנסות לשלוח שוב.')
      sent++
    } catch (e) {
      failed++
      await admin.from('task_notifications').update({ state: attempted ? 'uncertain' : 'failed', error: String(e.message || 'שליחת ההתראה נכשלה').slice(0, 500) }).eq('id', notification.id)
    }
  }
  return { sent, failed }
}

async function handleGmailSearch(request, env, config) {
  const user = await requireGoogleAreaAction(request, env, config, 'communication', 'view')
  const query = new URL(request.url).searchParams.get('q') || ''
  const listUrl = new URL('https://gmail.googleapis.com/gmail/v1/users/me/threads')
  if (query) listUrl.searchParams.set('q', query)
  listUrl.searchParams.set('maxResults', '20')
  const response = await googleFetch(env, config, user.id, listUrl.toString())
  const body = await response.json()
  if (!response.ok) throw Object.assign(new Error(localizedExternalError(body.error?.message, 'חיפוש Gmail נכשל')), { status: response.status })
  const summaries = await Promise.all((body.threads || []).slice(0, 20).map(async (thread) => {
    const detail = await googleFetch(env, config, user.id, `https://gmail.googleapis.com/gmail/v1/users/me/threads/${encodeURIComponent(thread.id)}?format=metadata&metadataHeaders=Subject&metadataHeaders=From`)
    if (!detail.ok) return { id: thread.id, snippet: thread.snippet || '' }
    const detailBody = await detail.json()
    const messages = detailBody.messages || []
    const last = messages[messages.length - 1] || {}
    const headers = last.payload?.headers || []
    return { id: thread.id, snippet: last.snippet || thread.snippet || '', subject: headerValue(headers, 'Subject'), from: headerValue(headers, 'From') }
  }))
  return apiJson(request, { threads: summaries })
}

async function buildGmailMessage(body, env, config, userId, draft = false) {
  let recipients
  try {
    if (['to','cc','bcc'].some(field => /[\r\n]/.test(body[field] || ''))) throw new Error('כתובת נמען אינה תקינה')
    const source = draft ? Object.fromEntries(['to','cc','bcc'].map(field => [field,cleanString(body[field]).split(/[,;]/).map(value=>value.trim()).filter(validEmail).join(',')])) : body
    recipients = mailRecipients(source)
  } catch (error) { throw Object.assign(error, { status: 400 }) }
  const subject = cleanString(body.subject)
  const text = cleanString(body.body)
  const threadId = cleanString(body.threadId)
  if (!draft && (!recipients.to.length || !subject || !text)) throw Object.assign(new Error('יש להזין נמען תקין, נושא ותוכן'), { status: 400 })
  const attachments = validatedAttachments(body.attachments)
  const encodedSubject = `=?UTF-8?B?${utf8ToBase64(subject)}?=`
  const plainHtml = text.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]).replace(/\n/g, '<br>')
  const rich = mailContent(body.html || `<p>${plainHtml}</p>`)
  if (rich.inline.reduce((sum, file) => sum + file.data.length * 3 / 4, 0) + attachments.reduce((sum, file) => sum + file.data.length * 3 / 4, 0) > 18 * 1024 * 1024) throw Object.assign(new Error('Message exceeds 18 MB'), { status: 413 })
  const encodedBody = utf8ToBase64(text)
  const replyHeaders = []
  if (threadId && !draft) {
    const thread = await googleFetch(env, config, userId, `https://gmail.googleapis.com/gmail/v1/users/me/threads/${encodeURIComponent(threadId)}?format=metadata&metadataHeaders=Message-ID&metadataHeaders=References`)
    if (!thread.ok) throw Object.assign(new Error('ההתכתבות אינה זמינה בחשבון שלך'), { status: thread.status })
    // A synced reply draft may be newest in the thread, but recipients never received it.
    const deliveredMessage = (await thread.json()).messages?.findLast(message => !message.labelIds?.includes('DRAFT') && headerValue(message.payload?.headers || [], 'Message-ID'))
    const headers = deliveredMessage?.payload?.headers || []
    if (!deliveredMessage) throw Object.assign(new Error('לא נמצאה הודעה שנשלחה בהתכתבות. לא בוצעה שליחה.'), { status: 409, category: 'reply_target_not_found' })
    const messageId = headerValue(headers, 'Message-ID').replace(/[\r\n]/g, '').slice(0, 1000)
    const references = headerValue(headers, 'References').replace(/[\r\n]/g, '').slice(-3000)
    if (messageId) replyHeaders.push(`In-Reply-To: ${messageId}`, `References: ${references ? `${references} ` : ''}${messageId}`)
  }
  const boundary = `rameng_${crypto.randomUUID()}`
  const textPart = ['Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', wrapBase64(encodedBody)].join('\r\n')
  let contentPart = textPart
  if (rich.html) {
    const alternative = `alternative_${crypto.randomUUID()}`
    contentPart = [`Content-Type: multipart/alternative; boundary="${alternative}"`, '', `--${alternative}`, textPart, `--${alternative}`, 'Content-Type: text/html; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', wrapBase64(utf8ToBase64(rich.html)), `--${alternative}--`].join('\r\n')
    if (rich.inline.length) {
      const related = `related_${crypto.randomUUID()}`
      contentPart = [`Content-Type: multipart/related; boundary="${related}"`, '', `--${related}`, contentPart, ...rich.inline.flatMap((image) => [`--${related}`, `Content-Type: ${image.type}`, `Content-ID: <${image.id}>`, 'Content-Disposition: inline', 'Content-Transfer-Encoding: base64', '', wrapBase64(image.data)]), `--${related}--`].join('\r\n')
    }
  }
  const rfc822 = [
    ...Object.entries(recipients).filter(([, addresses]) => addresses.length).map(([name, addresses]) => `${{to:'To', cc:'Cc', bcc:'Bcc'}[name]}: ${addresses.join(', ')}`),
    `Subject: ${encodedSubject}`,
    ...replyHeaders,
    'MIME-Version: 1.0',
    ...(attachments.length ? [`Content-Type: multipart/mixed; boundary="${boundary}"`, '', `--${boundary}`, contentPart,
      ...attachments.flatMap((file) => [`--${boundary}`, `Content-Type: ${file.type}`, `Content-Disposition: attachment; filename="attachment"; filename*=UTF-8''${encodeURIComponent(file.name)}`, 'Content-Transfer-Encoding: base64', '', wrapBase64(file.data)]), `--${boundary}--`, ''] : [contentPart]),
  ].join('\r\n')
  return { raw: utf8ToBase64Url(rfc822), ...(threadId ? { threadId } : {}) }
}

async function draftKey(userId, context) {
  if (!context || typeof context !== 'string' || context.length > 1000) throw Object.assign(new Error('Invalid draft context'), { status: 400 })
  return `mail-draft:${userId}:${await googleReadHash(context)}`
}

const freshMailDrafts = new WeakMap()
function rememberDraft(env, key, draft) {
  env = environmentIdentity(env)
  if (!freshMailDrafts.has(env)) freshMailDrafts.set(env, new Map())
  freshMailDrafts.get(env).set(key, { draft, until: Date.now() + 60000 })
}
async function readMailDraft(env, key) {
  const fresh = freshMailDrafts.get(environmentIdentity(env))?.get(key)
  if (fresh && fresh.until > Date.now()) return fresh.draft
  const draft = await env.CONFIG.get(key, 'json')
  if (!draft) return null
  const sent = await env.CONFIG.get(`${key}:sent`, 'json')
  if (sent && sent.at >= draft.updatedAt) return null
  const google = await env.CONFIG.get(`${key}:gmail`, 'json')
  return { ...draft, draftId: google?.draftId || '', synced: google?.updatedAt === draft.updatedAt }
}

async function handleGmailDraft(request, env, config) {
  const user = await requireGoogleAreaAction(request, env, config, 'communication', request.method === 'GET' ? 'view' : 'create')
  if (request.method === 'GET') return apiJson(request, { draft: await readMailDraft(env, await draftKey(user.id, new URL(request.url).searchParams.get('key'))) })
  const body = await parseBody(request)
  if (body.ownerId && body.ownerId !== user.id) throw Object.assign(new Error('Draft owner changed; reopen the composer'), { status: 409 })
  const key = await draftKey(user.id, body.key)
  if(await env.CONFIG.get(`${key}:retired`))throw staleDraft()
  if (request.method === 'DELETE') {
    const previous = await readMailDraft(env, key)
    if (previous?.draftId) {
      const response = await googleFetch(env, config, user.id, 'https://gmail.googleapis.com/gmail/v1/users/me/drafts/' + encodeURIComponent(previous.draftId), { method: 'DELETE' })
      if (!response.ok && response.status !== 404) throw Object.assign(new Error('מחיקת הטיוטה ב-Gmail נכשלה'), { status: response.status })
    }
    await env.CONFIG.put(`${key}:sent`, JSON.stringify({ at: new Date().toISOString() }))
    rememberDraft(env, key, null)
    return apiJson(request, { ok: true })
  }
  const payload = await buildGmailMessage(body, env, config, user.id, true)
  const previous = await readMailDraft(env, key)
  const saved = { ...body, html: cleanMailHtml(body.html || ''), attachments: validatedAttachments(body.attachments), draftId: cleanString(body.draftId) || previous?.draftId || '', updatedAt: new Date().toISOString(), synced: false }
  const content = value => JSON.stringify([value.to || '', value.cc || '', value.bcc || '', value.subject || '', value.body || '', value.html || '', value.threadId || '', value.attachments || []])
  const unchanged = previous && content(previous) === content(saved)
  if (unchanged && previous.synced) return apiJson(request, { draft: previous })
  if (unchanged) saved.updatedAt = previous.updatedAt
  if (new TextEncoder().encode(JSON.stringify(saved)).length > 24 * 1024 * 1024) throw Object.assign(new Error('Draft exceeds storage limit'), { status: 413 })
  if (!unchanged) await env.CONFIG.put(key, JSON.stringify(saved))
  rememberDraft(env, key, saved)
  try {
    let response = await googleFetch(env, config, user.id, `https://gmail.googleapis.com/gmail/v1/users/me/drafts${saved.draftId ? '/' + encodeURIComponent(saved.draftId) : ''}`, { method: saved.draftId ? 'PUT' : 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: payload }) })
    if (response.status === 404 && saved.draftId) response = await googleFetch(env, config, user.id, 'https://gmail.googleapis.com/gmail/v1/users/me/drafts', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: payload }) })
    const result = await response.json()
    if (!response.ok) throw new Error('Gmail draft sync failed')
    saved.draftId = result.id; saved.synced = true
    // Separate metadata avoids KV's one-write-per-key-per-second limit.
    await env.CONFIG.put(`${key}:gmail`, JSON.stringify({ draftId: saved.draftId, updatedAt: saved.updatedAt }))
    rememberDraft(env, key, saved)
  } catch { saved.synced = false; rememberDraft(env, key, saved) /* CRM draft remains recoverable during a Google outage. */ }
  return apiJson(request, { draft: saved })
}

async function handleGmailSend(request, env, config) {
  const user = await requireGoogleAreaAction(request, env, config, 'communication', 'create')
  const body = await parseBody(request)
  if (body.ownerId && body.ownerId !== user.id) throw Object.assign(new Error('Mail owner changed; reopen the composer'), { status: 409 })
  if(!body.requestKey){
    if(body.draftKey && await env.CONFIG.get(`${await draftKey(user.id,body.draftKey)}:retired`))throw Object.assign(new Error('הטיוטה מנוהלת בגרסה חדשה. רעננו את האפליקציה ופתחו אותה מחדש לפני שליחה.'),{status:409,category:'stale_draft'})
    return executeGmailSend(request,env,config,body,user)
  }
  const admin=supabaseAdmin(env,config)
  const hash=await googleReadHash(JSON.stringify([body.to,body.cc,body.bcc,body.subject,body.body,body.html,body.threadId,body.attachments]))
  const operation=await beginSend(admin,user.id,body.requestKey,hash)
  if(operation.result)return apiJson(request,operation.result)
  let draft
  let providerStarted=false
  try {
    if(!body.draftKey || !Number.isSafeInteger(body.draftRevision) || body.draftRevision<0)throw staleDraft()
    const identity=await resolveDraftIdentity(admin,user.id,await draftKey(user.id,body.draftKey),body.draftKey,body.draftId)
    draft=await claimDraft(admin,user.id,identity.key,identity.context,body.draftRevision)
    body.draftKey=identity.context
    providerStarted=true
    const response=await executeGmailSend(request,env,config,body,user)
    const result=await response.clone().json()
    await finishSend(admin,operation.row,'sent',result)
    if(draft)try{await finishDraft(admin,draft,null)}catch{console.error('Sent draft cleanup pending')}
    return response
  }catch(error){
    const definitive=!providerStarted || (error.status>=400 && error.status<500 && error.category!=='send_uncertain')
    await finishSend(admin,operation.row,definitive?'failed':'uncertain')
    if(draft)try{await finishDraft(admin,draft,draft.data)}catch{console.error('Draft lease cleanup pending')}
    if(!definitive)throw Object.assign(new Error('לא ניתן לאשר אם המייל נשלח. בדקו בדואר יוצא ב-Gmail; שליחה חוזרת נחסמה.'),{status:409,category:'send_uncertain'})
    throw error
  }
}

async function executeGmailSend(request,env,config,body,user) {
  const projectContext = body.projectId ? await mailProjectContext(request, env, config, user, body) : null
  const payload = await buildGmailMessage(body, env, config, user.id)
  const saved = body.draftKey ? await readMailDraft(env, await draftKey(user.id, body.draftKey)) : null
  const gmailDraftId = cleanString(body.draftId) || saved?.draftId
  const response = await googleFetch(env, config, user.id, `https://gmail.googleapis.com/gmail/v1/users/me/${gmailDraftId ? 'drafts/send' : 'messages/send'}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(gmailDraftId ? { id: gmailDraftId, message: payload } : payload),
  })
  const result = await response.json()
  if (!response.ok) throw Object.assign(new Error(localizedExternalError(result.error?.message, 'שליחת Gmail נכשלה')), { status: response.status })
  // Delivery already succeeded: cache failures must never invite a duplicate send.
  try { await env.CONFIG.put(`google-read-epoch:${user.id}`, crypto.randomUUID()) } catch { console.error('Sent Gmail cache invalidation pending') }
  let associationSaved = !projectContext
  if (projectContext) {
    try {
      await env.CONFIG.put(`gmail-project-mail:${user.id}:${result.threadId}`, JSON.stringify({ ...projectContext, threadId: result.threadId, subject: cleanString(body.subject), from: projectContext.mailbox, to: cleanString(body.to), date: new Date().toISOString(), snippet: cleanString(body.body).slice(0, 250), incoming: false, unread: false }))
      associationSaved = true
    } catch { /* Return delivery success separately from reference persistence; never encourage resending. */ }
  }
  if (body.draftKey) { const key = await draftKey(user.id, body.draftKey); rememberDraft(env, key, null); try { await env.CONFIG.put(`${key}:sent`, JSON.stringify({ at: new Date().toISOString() })) } catch { console.error('Sent message draft cleanup pending') } }
  return apiJson(request, { id: result.id, threadId: result.threadId, associationSaved })
}

async function handleCalendarList(request, env, config) {
  const user = await requireGoogleAreaAction(request, env, config, 'calendar', 'view')
  const url = new URL(request.url)
  const orgId = url.searchParams.get('orgId') || ''
  const workspace = orgId ? await communicationWorkspace(request,env,config,user,orgId,'calendar','view',false) : null
  const projectLinks = orgId ? await readCalendarProjectLinks(env,user.id,orgId) : new Map()
  const apiUrl = new URL('https://www.googleapis.com/calendar/v3/calendars/primary/events')
  apiUrl.searchParams.set('singleEvents', 'true')
  apiUrl.searchParams.set('orderBy', 'startTime')
  apiUrl.searchParams.set('maxResults', '250')
  const from = url.searchParams.get('from') || new Date(Date.now() - 30 * 86400000).toISOString()
  const to = url.searchParams.get('to') || ''
  if (!Number.isFinite(Date.parse(from)) || (to && (!Number.isFinite(Date.parse(to)) || Date.parse(to) <= Date.parse(from)))) throw Object.assign(new Error('טווח תאריכי היומן אינו תקין'), { status: 400 })
  apiUrl.searchParams.set('timeMin', new Date(from).toISOString())
  if (to) apiUrl.searchParams.set('timeMax', new Date(to).toISOString())
  const items = []; let cursor = ''; const visited = new Set()
  do {
    if (cursor) apiUrl.searchParams.set('pageToken', cursor)
    const response = await googleFetch(env, config, user.id, apiUrl.toString())
    const page = await response.json()
    if (!response.ok) throw Object.assign(new Error(localizedExternalError(page.error?.message, 'טעינת יומן Google נכשלה')), { status: response.status })
    items.push(...(page.items || []))
    cursor = page.nextPageToken || ''
    if (cursor && visited.has(cursor)) throw Object.assign(new Error('טעינת עמודי היומן נכשלה. נסו לרענן.'), { status: 503 })
    visited.add(cursor)
  } while (cursor && visited.size < 10)
  const body = { items: [...new Map(items.map(item => [item.id,item])).values()] }
  return apiJson(request, { partial: Boolean(cursor), items: (body.items || []).map((item) => ({ id: item.id, summary: item.summary || '(ללא כותרת)', start: item.start?.dateTime || item.start?.date || '', end: item.end?.dateTime || item.end?.date || '', htmlLink: item.htmlLink || '', location: item.location || '', description: item.description || '', etag: item.etag || '', editable: Boolean(item.organizer?.self && item.start?.dateTime && !item.recurrence && !item.recurringEventId && !item.extendedProperties?.private?.ramengTaskSync), sourceTaskId: item.extendedProperties?.private?.ramengOwnerId === user.id && item.extendedProperties.private.ramengTaskSync ? item.extendedProperties.private.ramengTaskId || '' : '', localEventId: item.extendedProperties?.private?.ramengOwnerId === user.id ? item.extendedProperties.private.ramengLocalEventId || '' : '', projectLinkExplicit: Boolean(orgId && projectLinks.has(JSON.stringify(['primary',item.id]))), sourceProjectId: orgId ? calendarProjectReference(item,{id:'primary',primary:true},user.id,orgId,workspace,projectLinks) : '', sourceOrgId: orgId && projectLinks.has(JSON.stringify(['primary',item.id])) ? orgId : item.extendedProperties?.private?.ramengOwnerId === user.id ? item.extendedProperties.private.ramengOrgId || '' : '' })) })
}

function validEmail(value) { return typeof value === 'string' && /^[^\s<>@,;"()]+@[^\s<>@,;"()]+\.[^\s<>@,;"()]+$/.test(value) }
function contactEmails(url) {
  const emails = [...new Set((url.searchParams.get('emails') || '').split(',').map((email) => email.trim().toLowerCase()).filter(Boolean))]
  if (!emails.length || emails.length > 20 || emails.some((email) => !validEmail(email))) throw Object.assign(new Error('נדרשת כתובת מייל תקינה של לקוח'), { status: 400 })
  return emails
}
function wrapBase64(value) { return value.match(/.{1,76}/g)?.join('\r\n') || '' }
function validatedAttachments(value) {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > 10) throw Object.assign(new Error('ניתן לצרף עד 10 קבצים'), { status: 400 })
  let total = 0
  return value.map((file) => {
    const name = cleanString(file?.name); const data = cleanString(file?.data); const type = cleanString(file?.type) || 'application/octet-stream'
    if (!name || name.length > 250 || /[\r\n]/.test(name) || !/^[\w.+-]+\/[\w.+-]+$/.test(type) || data.length % 4 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(data)) throw Object.assign(new Error('קובץ מצורף לא תקין'), { status: 400 })
    total += data.length * 3 / 4
    if (total > 18 * 1024 * 1024) throw Object.assign(new Error('הקבצים חורגים ממגבלת 18 MB'), { status: 413 })
    return { name, data, type }
  })
}
async function communicationWorkspace(request, env, config, user, orgId, area, action = 'view', projectAccess = true) {
  const membership = await currentMembership(request,env,config,user,orgId)
  if (!orgId || !membership || !rolePermissionAllowed(membership.role,membership.permissions,area,action) || (projectAccess && !rolePermissionAllowed(membership.role,membership.permissions,'projects','view'))) throw Object.assign(new Error('אין הרשאה לצפות בנתוני הפרויקט בארגון זה'),{status:403})
  const response = await fetch(`${config.supabaseUrl.replace(/\/$/,'')}/rest/v1/rpc/get_workspace_state`,{method:'POST',headers:{authorization:request.headers.get('authorization'),apikey:config.supabaseAnonKey,'content-type':'application/json'},body:JSON.stringify({target_org:orgId})})
  if (!response.ok) throw Object.assign(new Error('לא ניתן לאמת את הפרויקט'),{status:403})
  const rows = await response.json(); const workspace = (Array.isArray(rows)?rows[0]:rows)?.data
  if (!workspace) throw Object.assign(new Error('נתוני הארגון אינם זמינים'),{status:403})
  return workspace
}
async function projectContactContext(request, env, config, user, url, area) {
  const orgId=url.searchParams.get('orgId'), projectId=url.searchParams.get('projectId')
  if (!orgId && !projectId) return null
  if (!orgId || !projectId) throw Object.assign(new Error('יש לבחור ארגון ופרויקט'),{status:400})
  const workspace=await communicationWorkspace(request,env,config,user,orgId,area)
  if (!workspace.projects?.some(project=>project.id===projectId)) throw Object.assign(new Error('הפרויקט אינו זמין בחשבון שלך'),{status:403})
  const connected=await googleTokens(env,user.id)
  const ownAddress=String(connected?.email || user.email || '').trim().toLowerCase()
  return {orgId,projectId,workspace,emails:projectContactEmails(workspace,projectId).filter(email=>email!==ownAddress)}
}
async function handleContactMail(request, env, config) {
  const user = await requireGoogleAreaAction(request, env, config, 'communication', 'view')
  const url = new URL(request.url); const context=await projectContactContext(request,env,config,user,url,'communication'); const emails = context ? context.emails : contactEmails(url)
  if (!emails.length) return apiJson(request,{threads:[],nextPageToken:''})
  const api = new URL('https://gmail.googleapis.com/gmail/v1/users/me/threads')
  api.searchParams.set('q', `{${emails.map((email) => { const address=context?JSON.stringify(email):email; return `from:${address} to:${address}` }).join(' ')}}`)
  api.searchParams.set('maxResults', '20')
  if (api.href.length > 16000) throw Object.assign(new Error('רשימת כתובות המייל בפרויקט גדולה מדי לחיפוש אחד.'),{status:413})
  if (url.searchParams.get('pageToken')) api.searchParams.set('pageToken', url.searchParams.get('pageToken'))
  const response = await googleFetch(env, config, user.id, api.toString()); const body = await response.json()
  if (!response.ok) throw Object.assign(new Error(localizedExternalError(body.error?.message, 'סנכרון מיילים של הלקוח נכשל')), { status: response.status })
  const threads = await Promise.all((body.threads || []).map(async (thread) => {
    const detail = await googleFetch(env, config, user.id, `https://gmail.googleapis.com/gmail/v1/users/me/threads/${encodeURIComponent(thread.id)}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Date`)
    if (!detail.ok) throw Object.assign(new Error('טעינת התכתבות נכשלה. נסו שוב.'), { status: 502 })
    const result = await detail.json(); const messages=(result.messages || []).filter(message=>!(message.labelIds || []).includes('TRASH')); const last = messages.at(-1) || {}; const headers = last.payload?.headers || []
    return { id: thread.id, subject: headerValue(headers, 'Subject'), from: headerValue(headers, 'From'), to: headerValue(headers, 'To'), date: last.internalDate ? new Date(Number(last.internalDate)).toISOString() : headerValue(headers, 'Date'), snippet: last.snippet || thread.snippet || '',unread:messages.some(message=>(message.labelIds || []).includes('UNREAD')),incoming:!(last.labelIds || []).includes('SENT') }
  }))
  return apiJson(request, { threads, nextPageToken: body.nextPageToken || '' })
}
async function handleContactCalendar(request, env, config) {
  const user = await requireGoogleAreaAction(request, env, config, 'calendar', 'view')
  const url = new URL(request.url); const context=await projectContactContext(request,env,config,user,url,'calendar'); const emails = new Set(context ? context.emails : contactEmails(url))
  const projectLinks=context?await readCalendarProjectLinks(env,user.id,context.orgId):new Map()
  const from = url.searchParams.get('from') || new Date(Date.now() - 365 * 86400000).toISOString()
  const to = url.searchParams.get('to') || new Date(Date.now() + 365 * 86400000).toISOString()
  if (Number.isNaN(Date.parse(from)) || Number.isNaN(Date.parse(to)) || Date.parse(to) <= Date.parse(from)) throw Object.assign(new Error('טווח תאריכים לא תקין'), { status: 400 })
  const calendarList = new URL('https://www.googleapis.com/calendar/v3/users/me/calendarList'); calendarList.searchParams.set('maxResults', '250'); calendarList.searchParams.set('minAccessRole', 'reader')
  const calendars = []; let calendarPage = ''; let calendarPages = 0
  do {
    if (calendarPage) calendarList.searchParams.set('pageToken', calendarPage)
    const response = await googleFetch(env, config, user.id, calendarList.toString()); const body = await response.json()
    if (!response.ok) throw Object.assign(new Error('טעינת רשימת יומני Google נכשלה'), { status: response.status })
    calendars.push(...(body.items || []).filter((calendar) => calendar.primary || calendar.selected !== false))
    calendarPage = body.nextPageToken || ''; calendarPages++
  } while (calendarPage && calendarPages < 10)
  if (calendarPage || calendars.length > 50) throw Object.assign(new Error('לא ניתן לסנכרן את כל היומנים כרגע'), { status: 413 })
  const items = []; const seen = new Set()
  for (const calendar of calendars.length ? calendars : [{ id: 'primary', summary: 'Google' }]) {
  const api = new URL(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendar.id)}/events`)
  for (const [key, value] of Object.entries({ singleEvents: 'true', orderBy: 'startTime', maxResults: '250', timeMin: new Date(from).toISOString(), timeMax: new Date(to).toISOString() })) api.searchParams.set(key, value)
  let pageToken = ''; let pages = 0
  do {
    if (pageToken) api.searchParams.set('pageToken', pageToken)
    const response = await googleFetch(env, config, user.id, api.toString()); const body = await response.json()
    if (!response.ok) throw Object.assign(new Error(localizedExternalError(body.error?.message, 'סנכרון אירועי הלקוח נכשל')), { status: response.status })
    for (const item of body.items || []) {
      const participantMatch=[item.organizer?.email,item.creator?.email,...(item.attendees || []).map(attendee=>attendee.email)].some(email=>emails.has(String(email || '').trim().toLowerCase()))
      const linkedProject=context?calendarProjectReference(item,calendar,user.id,context.orgId,context.workspace,projectLinks):''
      if (item.status === 'cancelled' || (!participantMatch && (!context || linkedProject!==context.projectId))) continue
      const start = item.start?.dateTime || item.start?.date || ''; const unique = `${item.iCalUID || `${calendar.id}:${item.id}`}:${start}`
      if (seen.has(unique)) continue
      seen.add(unique)
      items.push({ id: `${calendar.id}:${item.id}`, summary: item.summary || '(ללא כותרת)', start, end: item.end?.dateTime || item.end?.date || '', htmlLink: item.htmlLink || '', location: item.location || '', calendarName: calendar.summary || '',calendarId:calendar.id,googleEventId:item.id,sourceProjectId:linkedProject,sourceOrgId:context?.orgId || '' })
    }
    pageToken = body.nextPageToken || ''; pages++
  } while (pageToken && pages < 20)
  if (pageToken) throw Object.assign(new Error('טווח היומן גדול מדי. צמצמו את התאריכים ונסו שוב.'), { status: 413 })
  }
  items.sort((a, b) => b.start.localeCompare(a.start))
  return apiJson(request, { items })
}

function isoWithDefaultEnd(start, end) {
  const startDate = new Date(start)
  if (end) return new Date(end).toISOString()
  return new Date(startDate.getTime() + 60 * 60 * 1000).toISOString()
}

async function handleCalendarCreate(request, env, config) {
  const user = await requireGoogleAreaAction(request, env, config, 'calendar', 'create')
  const body = await parseBody(request)
  if (body.orgId) {
    const membership = await currentMembership(request, env, config, user, body.orgId)
    if (!membership || !rolePermissionAllowed(membership.role, membership.permissions, 'calendar', 'create')) throw Object.assign(new Error('אין הרשאה ליצור אירועים בארגון זה'), { status: 403 })
  }
  if (body.projectId) {
    const workspace=await communicationWorkspace(request,env,config,user,body.orgId,'calendar','create')
    if (!workspace.projects?.some(project=>project.id===body.projectId)) throw Object.assign(new Error('הפרויקט אינו זמין בחשבון שלך'),{status:403})
  }
  const summary = cleanString(body.summary)
  const start = cleanString(body.start)
  if (!summary || !start || Number.isNaN(new Date(start).getTime())) throw Object.assign(new Error('כותרת ותאריך התחלה תקינים נדרשים'), { status: 400 })
  const end = cleanString(body.end)
  if (end && (Number.isNaN(new Date(end).getTime()) || new Date(end) <= new Date(start))) throw Object.assign(new Error('מועד הסיום חייב להיות אחרי מועד ההתחלה'), { status: 400 })
  const event = {
    summary,
    description: cleanString(body.description),
    location: cleanString(body.location),
    start: { dateTime: new Date(start).toISOString(), timeZone: 'Asia/Jerusalem' },
    end: { dateTime: isoWithDefaultEnd(start, end), timeZone: 'Asia/Jerusalem' },
  }
  if (typeof body.requestKey === 'string' && body.requestKey.length <= 200) event.id = await calendarRequestId(user.id, body.orgId || '', body.requestKey)
  if (body.orgId && (typeof body.localEventId === 'string' || body.projectId)) event.extendedProperties = { private: { ramengOwnerId: user.id, ramengOrgId: body.orgId, ...(typeof body.localEventId === 'string' ? {ramengLocalEventId:body.localEventId.slice(0,200)} : {}), ...(body.projectId ? {ramengProjectId:body.projectId} : {}) } }
  const response = await googleFetch(env, config, user.id, 'https://www.googleapis.com/calendar/v3/calendars/primary/events', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(event),
  })
  const result = await response.json()
  if (response.status === 409 && event.id) {
    const priorResponse = await googleFetch(env, config, user.id, `https://www.googleapis.com/calendar/v3/calendars/primary/events/${event.id}`)
    const prior = priorResponse.ok ? await priorResponse.json() : null
    const sameContext=prior && ['ramengOwnerId','ramengOrgId','ramengLocalEventId','ramengProjectId'].every(key=>(prior.extendedProperties?.private?.[key] || '')===(event.extendedProperties?.private?.[key] || ''))
    if (prior && sameContext && prior.summary === event.summary && Date.parse(prior.start?.dateTime) === Date.parse(event.start.dateTime) && Date.parse(prior.end?.dateTime) === Date.parse(event.end.dateTime) && (prior.description || '') === event.description && (prior.location || '') === event.location) {await invalidateCalendarCache(env,user.id);return apiJson(request, { id: prior.id, htmlLink: prior.htmlLink || '', etag: prior.etag || '' })}
    throw Object.assign(new Error('כבר קיים אירוע אחר עבור בקשה זו. רעננו את היומן.'), { status: 409 })
  }
  if (!response.ok) throw Object.assign(new Error(localizedExternalError(result.error?.message, 'יצירת האירוע ביומן Google נכשלה')), { status: response.status })
  await invalidateCalendarCache(env,user.id)
  return apiJson(request, { id: result.id, htmlLink: result.htmlLink || '', etag: result.etag || '' })
}

function escapeDriveQuery(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/'/g, "\\'")
}

async function assertDriveWritable(env, config, userId, fileId, allowTargetReadOnly = false) {
  let frontier = [fileId]; const seen = new Set(); let targetFile
  for (let depth = 0; depth < 30 && frontier.length; depth++) {
    const next = []
    for (const id of frontier) {
      if (seen.has(id)) continue
      seen.add(id)
      if (seen.size > 200) throw Object.assign(new Error('לא ניתן לאמת את מסלול התיקייה'), { status: 403 })
      if (await env.CONFIG.get(`drive-protected-folder:${id}`, 'json') || (!(allowTargetReadOnly && id === fileId) && await env.CONFIG.get(`drive-readonly-folder:${userId}:${id}`, 'json'))) throw Object.assign(new Error('התיקייה או תיקיית האב מוגנת משינויים'), { status: 403 })
      // Never use the daily metadata cache for write authorization.
      const response = await googleFetch(env, { ...config, dailyGoogleRead: false }, userId, `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?fields=id,parents,trashed,mimeType&supportsAllDrives=true`)
      const file = await upstreamJson(response,'google_drive')
      if (!response.ok) throw driveFolderProviderError(response.status,file,'parent')
      if (!file.id || file.trashed) throw Object.assign(new Error('הקובץ או תיקיית האב אינם זמינים'), { status: 403 })
      if(id===fileId)targetFile=file
      next.push(...(file.parents || []))
    }
    frontier = next
  }
  if (frontier.length) throw Object.assign(new Error('לא ניתן לאמת את מסלול התיקייה'), { status: 403 })
  return targetFile
}

async function handleDriveProjectFolder(request, env, config) {
  const user = await requireGoogleAreaAction(request, env, config, 'files', 'create')
  const body = await parseBody(request)
  const projectId = cleanString(body.projectId)
  const name = cleanString(body.name)
  const parentId = cleanString(body.parentId) || 'root'
  if (!projectId) throw Object.assign(new Error('חסר מזהה פרויקט'), { status: 400 })
  const key = `drive-project-folder:${user.id}:${projectId}`
  const stored = await env.CONFIG.get(key, 'json')
  const orgId=body.orgId || request.headers.get('x-rameng-org')
  await requireOrgAreaAction(request,env,config,user,orgId,'files',['create'])
  await mailProjectContext(request,env,config,user,{orgId,projectId})
  const requestedId = cleanString(body.folderId)
  const folderId = requestedId || stored?.id
  if (folderId) {
    if (!/^[a-zA-Z0-9_-]+$/.test(folderId)) throw Object.assign(new Error('מזהה תיקייה לא תקין'), { status: 400 })
    const folderResponse = await googleFetch(env, config, user.id, `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folderId)}?fields=id,name,mimeType,trashed,webViewLink,capabilities(canAddChildren)&supportsAllDrives=true`)
    const folder = await upstreamJson(folderResponse,'google_drive')
    if (!folderResponse.ok) throw driveFolderProviderError(folderResponse.status,folder,requestedId?'selected':'linked')
    assertDriveFolder(folder,requestedId?'selected':'linked')
    if (body.readOnly === false && folder.capabilities?.canAddChildren === false) throw Object.assign(new Error('יש לכם הרשאת צפייה בלבד בתיקייה. להעלאה נדרשת הרשאת עריכה.'), { status: 403 })
    const protectedFolder = Boolean(await env.CONFIG.get(`drive-protected-folder:${folder.id}`, 'json'))
    const result = { id: folder.id, name: folder.name, readOnly: protectedFolder || body.readOnly !== false, protected: protectedFolder, webViewLink: folder.webViewLink || `https://drive.google.com/drive/folders/${folder.id}` }
    if (!result.readOnly) await assertDriveWritable(env, config, user.id, folder.id, true)
    if (result.readOnly) await env.CONFIG.put(`drive-readonly-folder:${user.id}:${folder.id}`, 'true')
    else await env.CONFIG.delete(`drive-readonly-folder:${user.id}:${folder.id}`)
    await env.CONFIG.put(key, JSON.stringify(result))
    return apiJson(request, result)
  }
  if (!name) throw Object.assign(new Error('חסר שם פרויקט'), { status: 400 })
  assertDriveFolder(await assertDriveWritable(env, config, user.id, parentId),'parent')

  const search = new URL('https://www.googleapis.com/drive/v3/files')
  search.searchParams.set('q', `'${escapeDriveQuery(parentId)}' in parents and name='${escapeDriveQuery(name)}' and mimeType='application/vnd.google-apps.folder' and trashed=false`)
  search.searchParams.set('fields', 'files(id,name,webViewLink)')
  search.searchParams.set('pageSize', '10')
  const searchResponse = await googleFetch(env, config, user.id, search.toString())
  const searchBody = await searchResponse.json()
  if (!searchResponse.ok) throw driveFolderProviderError(searchResponse.status,searchBody,'parent')
  if (searchBody.files?.[0]) { const folder = { id: searchBody.files[0].id, webViewLink: searchBody.files[0].webViewLink || `https://drive.google.com/drive/folders/${searchBody.files[0].id}` }; await env.CONFIG.put(key, JSON.stringify(folder)); return apiJson(request, folder) }

  const admin=supabaseAdmin(env,config)
  let reservation=await admin.from('drive_folder_creations').select('folder_id').eq('user_id',user.id).eq('project_id',projectId).maybeSingle()
  if(reservation.error)throw Object.assign(new Error('לא ניתן להכין תיקייה. נסו שוב.'),{status:502})
  if(!reservation.data){
    const generated=await googleFetch(env,config,user.id,'https://www.googleapis.com/drive/v3/files/generateIds?count=1&space=drive&type=files')
    const ids=await generated.json()
    if(!generated.ok || !ids.ids?.[0])throw Object.assign(new Error('הכנת התיקייה ב-Drive נכשלה'),{status:502})
    const saved=await admin.from('drive_folder_creations').upsert({user_id:user.id,project_id:projectId,folder_id:ids.ids[0]},{onConflict:'user_id,project_id',ignoreDuplicates:true})
    if(saved.error)throw Object.assign(new Error('הכנת התיקייה נכשלה'),{status:502})
    reservation=await admin.from('drive_folder_creations').select('folder_id').eq('user_id',user.id).eq('project_id',projectId).single()
  }
  if(!reservation.data?.folder_id)throw Object.assign(new Error('הכנת התיקייה נכשלה'),{status:502})
  const reservedId=reservation.data.folder_id
  let response = await googleFetch(env, config, user.id, 'https://www.googleapis.com/drive/v3/files?fields=id,name,webViewLink', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      name,
      mimeType: 'application/vnd.google-apps.folder',
      parents: [parentId],
      id:reservedId,
      appProperties: { ramengProjectId: projectId },
    }),
  })
  if(response.status===409)response=await googleFetch(env,config,user.id,`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(reservedId)}?fields=id,name,webViewLink,mimeType,trashed&supportsAllDrives=true`)
  const result = await response.json()
  if (!response.ok) throw driveFolderProviderError(response.status,result)
  if(result.trashed)assertDriveFolder(result)
  const folder = { id: result.id, webViewLink: result.webViewLink || `https://drive.google.com/drive/folders/${result.id}` }; await env.CONFIG.put(key, JSON.stringify(folder)); return apiJson(request, folder)
}

async function handleDriveProjectFolderRead(request, env, config) {
  const user = await requireGoogleAreaAction(request, env, config, 'files', request.method === 'DELETE' ? 'delete' : 'view')
  const projectId = new URL(request.url).searchParams.get('projectId') || ''
  const orgId=new URL(request.url).searchParams.get('orgId') || request.headers.get('x-rameng-org')
  await requireOrgAreaAction(request,env,config,user,orgId,'files',[request.method==='DELETE'?'delete':'view'])
  await mailProjectContext(request,env,config,user,{orgId,projectId})
  if (request.method === 'DELETE') {
    // Explicit unlink starts a new creation intent. Never delete the Google folder.
    const removed=await supabaseAdmin(env,config).from('drive_folder_creations').delete().eq('user_id',user.id).eq('project_id',projectId)
    if(removed.error)throw Object.assign(new Error('ביטול הקישור נכשל. נסו שוב.'),{status:502})
    await env.CONFIG.delete(`drive-project-folder:${user.id}:${projectId}`)
    return apiJson(request, { folder: null })
  }
  const folder = await env.CONFIG.get(`drive-project-folder:${user.id}:${projectId}`, 'json') || null
  if (folder && await env.CONFIG.get(`drive-protected-folder:${folder.id}`, 'json')) { folder.readOnly = true; folder.protected = true }
  if (folder) {
    const response = await googleFetch(env,{...config,dailyGoogleRead:false},user.id,`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folder.id)}?supportsAllDrives=true&fields=id,name,mimeType,trashed,webViewLink,capabilities(canAddChildren)`)
    const live=await upstreamJson(response,'google_drive')
    if (!response.ok) throw driveFolderProviderError(response.status,live)
    assertDriveFolder(live)
    folder.name=live.name;folder.webViewLink=live.webViewLink || folder.webViewLink;folder.canUpload=live.capabilities?.canAddChildren!==false
  }
  return apiJson(request, { folder })
}

async function handleDriveDownload(request,env,config) {
  const user=await requireGoogleAreaAction(request,env,config,'files','view')
  const body=Object.fromEntries(new URL(request.url).searchParams)
  if (!/^[a-zA-Z0-9_-]{1,200}$/.test(body.fileId || '')) throw Object.assign(new Error('מזהה קובץ אינו תקין'),{status:400})
  await requireOrgAreaAction(request,env,config,user,body.orgId,'files',['view'])
  await mailProjectContext(request,env,config,user,{orgId:body.orgId,projectId:body.projectId})
  await projectDriveContent(request,env,config,user,body.projectId,body.fileId)
  const base=`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(body.fileId)}`
  const metadata=await googleFetch(env,config,user.id,`${base}?supportsAllDrives=true&fields=id,name,mimeType,size,capabilities(canDownload)`)
  if (!metadata.ok) throw Object.assign(new Error('הקובץ אינו זמין להורדה'),{status:metadata.status})
  const file=await metadata.json()
  if (file.capabilities?.canDownload===false || file.mimeType==='application/vnd.google-apps.folder') throw Object.assign(new Error('Google Drive אינו מאפשר הורדת פריט זה'),{status:403})
  const native=/^application\/vnd.google-apps\./.test(file.mimeType)
  if (Number(file.size)>25*1024*1024) throw Object.assign(new Error('קובץ גדול מ-25 MB: הורידו ישירות מ-Google Drive'),{status:413})
  const response=await googleFetch(env,config,user.id,native ? `${base}/export?mimeType=application%2Fpdf` : `${base}?alt=media&supportsAllDrives=true`)
  if (!response.ok) throw Object.assign(new Error('Google Drive דחה את ההורדה. בדקו הרשאות או הורידו ישירות מ-Drive.'),{status:response.status})
  const reader=response.body.getReader();const chunks=[];let size=0
  while(true){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>25*1024*1024){await reader.cancel();throw Object.assign(new Error('קובץ גדול מ-25 MB: הורידו ישירות מ-Google Drive'),{status:413})}chunks.push(value)}
  const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length}
  let binary='';for(let index=0;index<bytes.length;index+=8192)binary+=String.fromCharCode(...bytes.subarray(index,index+8192))
  return apiJson(request,{name:native ? `${file.name}.pdf` : file.name,type:native ? 'application/pdf' : file.mimeType,data:btoa(binary)})
}

async function handleDriveFiles(request, env, config) {
  const user = await requireGoogleAreaAction(request, env, config, 'files', 'view')
  const folderId = new URL(request.url).searchParams.get('folderId') || ''
  if (!folderId) throw Object.assign(new Error('חסר מזהה תיקייה'), { status: 400 })
  const url = new URL('https://www.googleapis.com/drive/v3/files')
  url.searchParams.set('q', `'${escapeDriveQuery(folderId)}' in parents and trashed=false`)
  url.searchParams.set('orderBy', 'modifiedTime desc')
  url.searchParams.set('pageSize', '100')
  url.searchParams.set('supportsAllDrives', 'true')
  url.searchParams.set('includeItemsFromAllDrives', 'true')
  url.searchParams.set('fields', 'files(id,name,mimeType,modifiedTime,webViewLink,size),nextPageToken')
  const source = new URL(request.url)
  if (source.searchParams.get('pageToken')) url.searchParams.set('pageToken', source.searchParams.get('pageToken'))
  const response = await googleFetch(env, config, user.id, url.toString())
  const body = await response.json()
  if (!response.ok) throw Object.assign(new Error(localizedExternalError(body.error?.message, 'טעינת הקבצים מ-Drive נכשלה')), { status: response.status })
  return apiJson(request, { files: body.files || [], nextPageToken: body.nextPageToken || '', completeAccess: Boolean((await googleTokens(env, user.id))?.scope?.split(' ').some((scope) => ['https://www.googleapis.com/auth/drive.metadata.readonly', 'https://www.googleapis.com/auth/drive.readonly', 'https://www.googleapis.com/auth/drive'].includes(scope))) })
}

async function projectDriveContent(request, env, config, user, projectId, fileId) {
  const folder = await env.CONFIG.get(`drive-project-folder:${user.id}:${projectId}`, 'json')
  if (!folder?.id) throw Object.assign(new Error('אין תיקיית Drive מחוברת לפרויקט'), { status: 404 })
  // Google verifies ownership/access; ancestry restricts operations to this project.
  let frontier = [fileId]; const seen = new Set()
  for (let depth = 0; depth < 30 && frontier.length; depth++) {
    const next = []
    for (const id of frontier) {
      if (id === folder.id) return folder
      if (seen.has(id)) continue
      seen.add(id)
      const response = await googleFetch(env, { ...config, dailyGoogleRead: false }, user.id, `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?fields=id,parents,trashed&supportsAllDrives=true`)
      if (!response.ok) throw Object.assign(new Error('הקובץ אינו זמין בחשבון שלך'), { status: 403 })
      const file = await response.json()
      if (!file.trashed) next.push(...(file.parents || []))
    }
    frontier = next
  }
  throw Object.assign(new Error('הקובץ אינו בתוך תיקיית הפרויקט'), { status: 403 })
}

async function handleDriveSharing(request, env, config) {
  const user = await requireGoogleAreaAction(request, env, config, 'files', request.method === 'GET' ? 'view' : 'edit')
  const url = new URL(request.url)
  const body = request.method === 'GET' ? Object.fromEntries(url.searchParams) : await parseBody(request)
  if (!/^[a-zA-Z0-9_-]{1,200}$/.test(body.fileId || '') || !body.projectId) throw Object.assign(new Error('מזהה קובץ לא תקין'), { status: 400 })
  await requireOrgAreaAction(request, env, config, user, body.orgId, 'files', [request.method === 'GET' ? 'view' : 'edit'])
  // Reuse the filtered workspace RPC to verify project scope before touching Drive.
  await mailProjectContext(request, env, config, user, { orgId: body.orgId, projectId: body.projectId })
  const folder = await projectDriveContent(request, env, config, user, body.projectId, body.fileId)
  if (request.method !== 'GET' && (folder.readOnly || await env.CONFIG.get(`drive-protected-folder:${folder.id}`, 'json'))) throw Object.assign(new Error('התיקייה מוגנת משינויים. שיתוף זמין לתיקיות שאושרו לעריכה.'), { status: 403 })
  if (request.method !== 'GET') await assertDriveWritable(env, config, user.id, body.fileId)
  const base = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(body.fileId)}/permissions`
  const receiptKey=id=>`drive-share:${user.id}:${body.fileId}:${id}`
  const recipientKey=async email=>`drive-share-recipient:${user.id}:${body.fileId}:${await googleReadHash(driveShareRecipient(email))}`
  let recipientReceipt=null,priorPermissions=null,canTrackRecipient=false
  let response
  if (request.method === 'POST') {
    if (!validEmail(body.email) || !['reader', 'commenter'].includes(body.role)) throw Object.assign(new Error('יש לבחור נמען והרשאת צפייה או תגובה'), { status: 400 })
    // An invitation's ID may change when Google resolves a Gmail alias. Record
    // recipient ownership only after proving that this grant did not preexist.
    if(driveShareRecipient(body.email).endsWith('@gmail.com')){
      const prior=await googleFetch(env,{...config,dailyGoogleRead:false},user.id,`${base}?supportsAllDrives=true&pageSize=100&fields=permissions(id,type,emailAddress,role,permissionDetails),nextPageToken`)
      if(!prior.ok)throw Object.assign(new Error('לא ניתן לבדוק את השיתוף הקיים. נסו שוב.'),{status:502})
      priorPermissions=await prior.json()
      if(priorPermissions.nextPageToken)throw Object.assign(new Error('רשימת הרשאות השיתוף חלקית. בדקו את הנמען ב-Google Drive.'),{status:409})
      const existing=(priorPermissions.permissions || []).filter(permission=>driveShareRecipient(permission.emailAddress)===driveShareRecipient(body.email))
      if(existing.length)throw Object.assign(new Error('לנמען כבר יש הרשאה לקובץ. בדקו אותה ב-Google Drive.'),{status:409})
      canTrackRecipient=!priorPermissions.nextPageToken && existing.length===0
    }
    response = await googleFetch(env, config, user.id, `${base}?supportsAllDrives=true&sendNotificationEmail=true&fields=id,type,emailAddress,role`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'user', emailAddress: body.email, role: body.role }) })
  } else if (request.method === 'DELETE') {
    const receipt=await env.CONFIG.get(receiptKey(body.permissionId),'json')
    if(receipt && receipt.projectId!==body.projectId)throw Object.assign(new Error('אפשר לבטל כאן רק הרשאה שנוספה לפרויקט זה'),{status:403})
    if(!receipt){
      const live=await googleFetch(env,{...config,dailyGoogleRead:false},user.id,`${base}/${encodeURIComponent(body.permissionId)}?supportsAllDrives=true&fields=id,type,emailAddress,role,permissionDetails`)
      const permission=live.ok?await live.json():null
      recipientReceipt=directDriveShare(permission)?await env.CONFIG.get(await recipientKey(permission.emailAddress),'json'):null
      if(!matchesDriveShare(recipientReceipt,permission,body.projectId))throw Object.assign(new Error('אפשר לבטל כאן רק הרשאה שנוספה דרך המערכת'),{status:403})
    }else recipientReceipt=receipt.email?receipt:null
    response = await googleFetch(env, config, user.id, `${base}/${encodeURIComponent(body.permissionId)}?supportsAllDrives=true`, { method: 'DELETE' })
    if(response.ok){
      await env.CONFIG.delete(receiptKey(body.permissionId))
      if(recipientReceipt){await env.CONFIG.delete(await recipientKey(recipientReceipt.email));if(recipientReceipt.permissionId!==body.permissionId)await env.CONFIG.delete(receiptKey(recipientReceipt.permissionId))}
    }
  } else response = await googleFetch(env, { ...config, dailyGoogleRead: false }, user.id, `${base}?supportsAllDrives=true&fields=permissions(id,type,emailAddress,role,permissionDetails),nextPageToken`)
  if (!response.ok) {
    const failure = await response.json().catch(() => ({}))
    const appAccessMissing = (failure.error?.errors || []).some(error => error.reason === 'appNotAuthorizedToFile')
    throw Object.assign(new Error(appAccessMissing
      ? 'למערכת אין הרשאת שינוי לקובץ הזה. אפשר לשתף אותו ישירות ב-Google Drive, או לבחור קובץ שהועלה דרך המערכת.'
      : 'פעולת השיתוף נדחתה על ידי Google Drive. בדקו את הרשאות התיקייה.'), { status: response.status })
  }
  if (request.method === 'DELETE') return apiJson(request, { ok: true })
  const result = await response.json()
  if (request.method === 'POST') {
    if(!result.id)throw Object.assign(new Error('לא התקבל אישור שיתוף. בדקו ב-Drive לפני ניסיון נוסף.'),{status:502})
    const receipt={projectId:body.projectId,at:new Date().toISOString(),email:body.email,role:body.role,permissionId:result.id}
    const preexisting=(priorPermissions?.permissions || []).some(permission=>driveShareRecipient(permission.emailAddress)===driveShareRecipient(body.email))
    try{
      if(!preexisting)await env.CONFIG.put(receiptKey(result.id),JSON.stringify(receipt))
      if(canTrackRecipient)await env.CONFIG.put(await recipientKey(body.email),JSON.stringify(receipt))
    }catch{console.error('Drive share confirmed; revocation tracking pending')}
  }
  if (request.method === 'GET') result.permissions = await Promise.all((result.permissions || []).map(async permission => {
    const receipt=directDriveShare(permission)?await env.CONFIG.get(receiptKey(permission.id),'json'):null
    const resolved=!receipt && directDriveShare(permission)?await env.CONFIG.get(await recipientKey(permission.emailAddress),'json'):null
    return {...permission,canRevoke:directDriveShare(permission) && (receipt?.projectId===body.projectId || matchesDriveShare(resolved,permission,body.projectId))}
  }))
  return apiJson(request, result)
}

async function handleDriveRename(request, env, config) {
  const user = await requireGoogleAreaAction(request, env, config, 'files', 'edit')
  const body = await parseBody(request)
  const name = cleanString(body.name)
  if (!/^[a-zA-Z0-9_-]{1,200}$/.test(body.fileId || '') || !name || name.length > 255) throw Object.assign(new Error('שם קובץ או מזהה לא תקינים'), { status: 400 })
  await requireOrgAreaAction(request, env, config, user, body.orgId, 'files', ['edit'])
  await mailProjectContext(request, env, config, user, body)
  const folder = await projectDriveContent(request, env, config, user, body.projectId, body.fileId)
  if (folder.readOnly || body.fileId === folder.id) throw Object.assign(new Error('לא ניתן לשנות קובץ בתיקייה לקריאה בלבד או את תיקיית הפרויקט'), { status: 403 })
  await assertDriveWritable(env, config, user.id, body.fileId)
  const response = await googleFetch(env, config, user.id, `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(body.fileId)}?supportsAllDrives=true&fields=id,name,mimeType,modifiedTime,webViewLink,size`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) })
  if (!response.ok) throw Object.assign(new Error('שינוי שם הקובץ ב-Drive נכשל. בדקו הרשאת עריכה לקובץ'), { status: response.status })
  const file = await response.json()
  try { await env.CONFIG.put(`google-read-epoch:${user.id}`, crypto.randomUUID()) } catch { console.error('Drive rename cache invalidation pending') }
  return apiJson(request, { file })
}

async function handleDriveVersion(request, env, config) {
  const user=await requireGoogleAreaAction(request,env,config,'files',request.method==='GET'?'view':'edit')
  const body=request.method==='GET'?Object.fromEntries(new URL(request.url).searchParams):await parseBody(request)
  if(!/^[a-zA-Z0-9_-]{1,200}$/.test(body.fileId || ''))throw Object.assign(new Error('קובץ לא תקין'),{status:400})
  await requireOrgAreaAction(request,env,config,user,body.orgId,'files',[request.method==='GET'?'view':'edit'])
  await mailProjectContext(request,env,config,user,body)
  const folder=await projectDriveContent(request,env,config,user,body.projectId,body.fileId)
  const base=`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(body.fileId)}`
  const metadata=await googleFetch(env,{...config,dailyGoogleRead:false},user.id,`${base}?supportsAllDrives=true&fields=id,name,mimeType,version,modifiedTime,webViewLink,capabilities(canEdit)`)
  if(!metadata.ok)throw Object.assign(new Error('הקובץ אינו זמין. בדקו הרשאות ב-Drive.'),{status:metadata.status})
  const current=await metadata.json()
  if(request.method==='GET')return apiJson(request,{file:current})
  if(folder.readOnly || current.capabilities?.canEdit===false || current.mimeType!=='application/pdf')throw Object.assign(new Error('ניתן לעדכן כאן PDF עם הרשאת עריכה בלבד'),{status:403})
  await assertDriveWritable(env,config,user.id,body.fileId)
  const [file]=validatedAttachments([body.file])
  const binary=atob(file.data)
  if(file.type!=='application/pdf' || !binary.startsWith('%PDF-'))throw Object.assign(new Error('בחרו קובץ PDF תקין'),{status:400})
  if(!body.expectedVersion || String(body.expectedVersion)!==String(current.version))throw Object.assign(new Error('הקובץ השתנה ב-Drive. פתחו שוב את העלאת הגרסה לפני עדכון.'),{status:409})
  const bytes=Uint8Array.from(binary,char=>char.charCodeAt(0))
  const etag=metadata.headers.get('etag')
  // Update content on the same file. Do not replace its name, parents or permissions.
  const response=await googleFetch(env,config,user.id,`https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(body.fileId)}?uploadType=media&supportsAllDrives=true&fields=id,name,mimeType,modifiedTime,webViewLink,version,size`,{method:'PATCH',headers:{'content-type':'application/pdf',...(etag?{'if-match':etag}:{})},body:bytes})
  if(!response.ok)throw Object.assign(new Error(response.status===412?'הקובץ השתנה בזמן ההעלאה. רעננו ובדקו את הגרסה.':'עדכון ה-PDF נכשל. בדקו את הגרסה ב-Drive לפני ניסיון נוסף.'),{status:response.status})
  const updated=await response.json()
  try {await env.CONFIG.put(`google-read-epoch:${user.id}`,crypto.randomUUID())}catch{/* A confirmed write remains successful when listing invalidation is delayed. */}
  return apiJson(request,{file:updated})
}

async function handleDriveFolderMutation(request, env, config) {
  const creating = request.method === 'POST'
  const action = creating ? 'create' : 'edit'
  const user = await requireGoogleAreaAction(request, env, config, 'files', action)
  const body = await parseBody(request)
  const validId = value => /^[a-zA-Z0-9_-]{1,200}$/.test(value || '')
  const name = cleanString(body.name)
  if (!validId(body.parentId) || (!creating && !validId(body.fileId)) || (creating && (!name || name.length > 255))) throw Object.assign(new Error('שם תיקייה או יעד לא תקינים'), { status: 400 })
  await requireOrgAreaAction(request, env, config, user, body.orgId, 'files', [action])
  await mailProjectContext(request, env, config, user, body)
  const root = await projectDriveContent(request, env, config, user, body.projectId, body.parentId)
  if (root.readOnly || await env.CONFIG.get(`drive-protected-folder:${root.id}`, 'json')) throw Object.assign(new Error('תיקיית הפרויקט מוגנת משינויים'), { status: 403 })
  await assertDriveWritable(env, config, user.id, body.parentId)
  const read = async id => {
    const response = await googleFetch(env, { ...config, dailyGoogleRead: false }, user.id, `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?fields=id,parents,mimeType,trashed&supportsAllDrives=true`)
    if (!response.ok) throw Object.assign(new Error('לא ניתן לאמת את התיקייה'), { status: 403 })
    return response.json()
  }
  const parent = await read(body.parentId)
  if (parent.trashed || parent.mimeType !== 'application/vnd.google-apps.folder') throw Object.assign(new Error('יש לבחור תיקיית יעד קיימת'), { status: 400 })
  const base = 'https://www.googleapis.com/drive/v3/files'
  let url = `${base}?supportsAllDrives=true&fields=id,name,mimeType,modifiedTime,webViewLink`
  let payload = { name, mimeType: 'application/vnd.google-apps.folder', parents: [body.parentId] }
  if (!creating) {
    await projectDriveContent(request, env, config, user, body.projectId, body.fileId)
    if (body.fileId === root.id) throw Object.assign(new Error('לא ניתן להעביר את תיקיית הפרויקט'), { status: 403 })
    await assertDriveWritable(env, config, user.id, body.fileId)
    const source = await read(body.fileId)
    if (source.trashed) throw Object.assign(new Error('הפריט אינו זמין'), { status: 404 })
    // Never move a folder into itself or one of its descendants.
    let ancestors = [body.parentId]; const seen = new Set()
    for (let depth = 0; ancestors.length && depth < 30; depth++) {
      const next = []
      for (const id of ancestors) {
        if (id === body.fileId) throw Object.assign(new Error('אי אפשר להעביר תיקייה לתוך עצמה'), { status: 400 })
        if (seen.has(id) || id === root.id) continue
        seen.add(id); next.push(...((await read(id)).parents || []))
      }
      ancestors = next
    }
    if (ancestors.length) throw Object.assign(new Error('נתיב התיקייה ארוך מדי'), { status: 400 })
    url = `${base}/${encodeURIComponent(body.fileId)}?supportsAllDrives=true&addParents=${encodeURIComponent(body.parentId)}&removeParents=${encodeURIComponent((source.parents || []).filter(id => id !== body.parentId).join(','))}&fields=id,name,mimeType,modifiedTime,webViewLink`
    payload = {}
  }
  const response = await googleFetch(env, config, user.id, url, { method: creating ? 'POST' : 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) })
  if (!response.ok) throw Object.assign(new Error(creating ? 'יצירת התיקייה נכשלה. בדקו הרשאת עריכה ב-Drive' : 'העברת הפריט נכשלה. בדקו את הרשאות המקור והיעד'), { status: response.status })
  const file = await response.json()
  try { await env.CONFIG.put(`google-read-epoch:${user.id}`, crypto.randomUUID()) } catch { console.error('Drive folder cache invalidation pending') }
  return apiJson(request, { file })
}

async function handleTaskComments(request, env, config) {
  const user = await getAuthenticatedUser(request, env, config)
  const body = request.method === 'GET' ? Object.fromEntries(new URL(request.url).searchParams) : await parseBody(request)
  if (!/^[a-zA-Z0-9_-]{1,160}$/.test(body.taskId || '') || !/^[a-zA-Z0-9_-]{1,160}$/.test(body.orgId || '')) throw Object.assign(new Error('שיוך משימה לא תקין'), { status: 400 })
  await requireOrgAreaAction(request, env, config, user, body.orgId, 'tasks', request.method === 'POST' ? ['status', 'edit'] : ['view'])
  // Use the caller's JWT and filtered RPC, never a service-role document read.
  const response = await fetch(`${config.supabaseUrl.replace(/\/$/, '')}/rest/v1/rpc/get_workspace_state`, { method: 'POST', headers: { authorization: request.headers.get('authorization'), apikey: config.supabaseAnonKey, 'content-type': 'application/json' }, body: JSON.stringify({ target_org: body.orgId }) })
  if (!response.ok) throw Object.assign(new Error('אין גישה למשימה'), { status: 403 })
  const rows = await response.json(); const state = (Array.isArray(rows) ? rows[0] : rows)?.data
  if (!state?.tasks?.some(task => task.id === body.taskId)) throw Object.assign(new Error('אין גישה למשימה'), { status: 403 })
  const prefix = `task-comment:${body.orgId}:${body.taskId}:`
  if (request.method === 'POST') {
    const text = cleanString(body.body)
    if (!text || text.length > 4000) throw Object.assign(new Error('תגובה נדרשת, עד 4000 תווים'), { status: 400 })
    const comment = { id: crypto.randomUUID(), body: text, authorId: user.id, at: new Date().toISOString() }
    await env.CONFIG.put(prefix + comment.at + ':' + comment.id, JSON.stringify(comment))
    try { await env.CONFIG.put(`task-comment-latest:${body.orgId}:${body.taskId}`, JSON.stringify(comment)) } catch { console.error('Task comment preview refresh pending') }
    return apiJson(request, { comment })
  }
  const page = await env.CONFIG.list({ prefix, limit: 100, ...(body.cursor ? { cursor: body.cursor } : {}) })
  const comments = (await Promise.all(page.keys.map(key => env.CONFIG.get(key.name, 'json')))).filter(Boolean)
  const latestComment = await env.CONFIG.get(`task-comment-latest:${body.orgId}:${body.taskId}`, 'json') || [...comments].sort((a,b) => b.at.localeCompare(a.at))[0] || null
  return apiJson(request, { comments, latestComment, cursor: page.list_complete ? '' : page.cursor })
}

async function handleDriveCategory(request, env, config) {
  const user = await requireGoogleAreaAction(request, env, config, 'files', 'create')
  const body = await parseBody(request)
  await mailProjectContext(request, env, config, user, { ...body, categoryIds: [body.categoryId] })
  const folder = await projectDriveContent(request, env, config, user, body.projectId, body.folderId)
  if (folder.readOnly || await env.CONFIG.get(`drive-protected-folder:${folder.id}`, 'json')) throw Object.assign(new Error('התיקייה מוגנת משינויים'), { status: 403 })
  await assertDriveWritable(env, config, user.id, body.folderId)
  const key = `drive-category:${user.id}:${body.projectId}:${body.categoryId}`
  const existing = await env.CONFIG.get(key, 'json')
  if (existing) {
    try { await projectDriveContent(request, env, config, user, body.projectId, existing.id); return apiJson(request, existing) } catch { /* Folder was moved/deleted or the project was reconnected. */ }
  }
  // Recover a previous successful creation even if storing its reference failed.
  const query = `'${escapeDriveQuery(folder.id)}' in parents and trashed=false and mimeType='application/vnd.google-apps.folder' and appProperties has { key='ramCategory' and value='${escapeDriveQuery(body.categoryId)}' }`
  const listed = await googleFetch(env, config, user.id, `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(query)}&fields=files(id,name,webViewLink)&supportsAllDrives=true&includeItemsFromAllDrives=true`)
  if (!listed.ok) throw Object.assign(new Error('בדיקת תיקיית המקצוע נכשלה'), { status: 502 })
  let result = (await listed.json()).files?.[0]
  if (!result) {
    const response = await googleFetch(env, config, user.id, 'https://www.googleapis.com/drive/v3/files?fields=id,name,webViewLink&supportsAllDrives=true', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: cleanString(body.name), mimeType: 'application/vnd.google-apps.folder', parents: [folder.id], appProperties: { ramCategory: body.categoryId } }) })
    if (!response.ok) throw Object.assign(new Error('יצירת תיקיית מקצוע נכשלה'), { status: response.status })
    result = await response.json()
  }
  await env.CONFIG.put(key, JSON.stringify(result)); await env.CONFIG.put(`google-read-epoch:${user.id}`, crypto.randomUUID())
  return apiJson(request, result)
}

async function handleDriveFolders(request, env, config) {
  const user = await requireGoogleAreaAction(request, env, config, 'files', 'view')
  const source = new URL(request.url); const api = new URL('https://www.googleapis.com/drive/v3/files')
  const query = cleanString(source.searchParams.get('q'))
  api.searchParams.set('q', `mimeType='application/vnd.google-apps.folder' and trashed=false${query ? ` and name contains '${escapeDriveQuery(query)}'` : ''}`)
  api.searchParams.set('pageSize', '100'); api.searchParams.set('fields', 'files(id,name,webViewLink),nextPageToken'); api.searchParams.set('orderBy', 'name')
  api.searchParams.set('supportsAllDrives', 'true'); api.searchParams.set('includeItemsFromAllDrives', 'true')
  if (source.searchParams.get('pageToken')) api.searchParams.set('pageToken', source.searchParams.get('pageToken'))
  const response = await googleFetch(env, config, user.id, api.toString()); const body = await response.json()
  if (!response.ok) throw Object.assign(new Error(localizedExternalError(body.error?.message, 'טעינת תיקיות Drive נכשלה')), { status: response.status })
  return apiJson(request, { folders: body.files || [], nextPageToken: body.nextPageToken || '' })
}
async function handleDrivePicker(request, env, config) {
  const user = await requireGoogleAreaAction(request, env, config, 'files', 'create')
  const token = await validGoogleAccessToken(env, config, user.id)
  const tokens = await googleTokens(env, user.id)
  return apiJson(request, { token, apiKey: config.googlePickerApiKey || '', appId: String(config.googleClientId || '').split('-')[0], email: tokens?.email || '' })
}
async function handleDriveSettings(request, env, config) {
  const user = await requireGoogleAreaAction(request, env, config, 'files', request.method === 'PUT' ? 'create' : 'view')
  const key = `drive-settings:${user.id}`
  const current = { autoFiles: true, autoReports: true, ...(await env.CONFIG.get(key, 'json') || {}) }
  if (request.method === 'PUT') {
    const body = await parseBody(request)
    for (const field of ['autoFiles', 'autoReports']) if (typeof body[field] === 'boolean') current[field] = body[field]
    await env.CONFIG.put(key, JSON.stringify(current))
  }
  return apiJson(request, current)
}
async function handleDriveUpload(request, env, config) {
  const body = await parseBody(request); const kind = body.kind === 'report' ? 'report' : 'file'
  const user = await requireGoogleAreaAction(request, env, config, 'files', 'create')
  if (kind === 'report') await requireAreaAction(request, env, config, 'reports', 'view')
  if (body.orgId) { await requireOrgAreaAction(request, env, config, user, body.orgId, 'files', ['create']); await mailProjectContext(request, env, config, user, body) }
  return apiJson(request, await uploadGoogleDriveFile(env, config, user.id, body))
}

async function uploadGoogleDriveFile(env, config, userId, body, queued = false) {
  const kind = body.kind === 'report' ? 'report' : 'file'
  const projectId = cleanString(body.projectId); const recordId = cleanString(body.recordId)
  if (!/^[a-zA-Z0-9_-]{1,160}$/.test(projectId) || !/^[a-zA-Z0-9_-]{1,160}$/.test(recordId)) throw Object.assign(new Error('חסר שיוך לפרויקט או לקובץ'), { status: 400 })
  const settings = { autoFiles: true, autoReports: true, ...(await env.CONFIG.get(`drive-settings:${userId}`, 'json') || {}) }
  if (body.automatic !== false && !(kind === 'report' ? settings.autoReports : settings.autoFiles)) return { skipped: true, reason: 'disabled' }
  const folder = await env.CONFIG.get(`drive-project-folder:${userId}:${projectId}`, 'json')
  if (!folder) return { skipped: true, reason: 'unlinked' }
  if (folder.readOnly || await env.CONFIG.get(`drive-protected-folder:${folder.id}`, 'json')) return { skipped: true, reason: 'read-only-folder' }
  await assertDriveWritable(env, config, userId, folder.id)
  const [file] = validatedAttachments([body.file])
  if (body.automatic === true && !queued) return queueDriveUpload(env, userId, { ...body, projectId, recordId, kind, file }, (await googleTokens(env, userId))?.email || '')
  const pendingKey = `drive-pending:${userId}:${projectId}:${kind}:${recordId}`
  const pendingBefore = queued ? null : await env.CONFIG.get(pendingKey, 'json')
  const finish = async (result) => {
    if (pendingBefore && (await env.CONFIG.get(pendingKey, 'json'))?.version === pendingBefore.version) await env.CONFIG.delete(pendingKey)
    return result
  }
  const binary = atob(file.data); const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index)
  const contentHash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (byte) => byte.toString(16).padStart(2, '0')).join('')
  const fingerprint = `${file.name}:${file.type}:${contentHash}`
  const stateKey = `drive-upload:${userId}:${projectId}:${kind}:${recordId}`
  const previous = await env.CONFIG.get(stateKey, 'json')
  if (previous?.fingerprint === fingerprint && previous?.folderId === folder.id) {
    const check = await googleFetch(env, config, userId, `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(previous.id)}?fields=id,trashed,parents&supportsAllDrives=true`)
    const checked = await check.json()
    if (check.ok && !checked.trashed && checked.parents?.includes(folder.id)) return finish({ id: previous.id, webViewLink: previous.webViewLink, unchanged: true })
    if (!check.ok && check.status !== 404) throw Object.assign(new Error('בדיקת קובץ Drive נכשלה. נסו שוב.'), { status: check.status })
  }
  const lookup = new URL('https://www.googleapis.com/drive/v3/files')
  lookup.searchParams.set('q', `'${escapeDriveQuery(folder.id)}' in parents and trashed=false and appProperties has { key='ramengRecordId' and value='${escapeDriveQuery(recordId)}' } and appProperties has { key='ramengKind' and value='${kind}' }`)
  lookup.searchParams.set('fields', 'files(id,webViewLink)'); lookup.searchParams.set('supportsAllDrives', 'true'); lookup.searchParams.set('includeItemsFromAllDrives', 'true')
  const found = await googleFetch(env, config, userId, lookup.toString()); const foundBody = await found.json()
  if (!found.ok) throw Object.assign(new Error('לא ניתן לבדוק את תיקיית Drive. הקובץ נשמר במערכת; נסו שוב.'), { status: found.status })
  const existing = foundBody.files?.[0]
  const boundary = `rameng_${crypto.randomUUID()}`
  const metadata = { name: file.name, mimeType: file.type, ...(existing ? {} : { parents: [folder.id], appProperties: { ramengProjectId: projectId, ramengRecordId: recordId, ramengKind: kind } }) }
  const multipart = new Blob([`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: ${file.type}\r\n\r\n`, bytes, `\r\n--${boundary}--\r\n`])
  const endpoint = `https://www.googleapis.com/upload/drive/v3/files${existing ? `/${encodeURIComponent(existing.id)}` : ''}?uploadType=multipart&supportsAllDrives=true&fields=id,name,webViewLink`
  const response = await googleFetch(env, config, userId, endpoint, { method: existing ? 'PATCH' : 'POST', headers: { 'content-type': `multipart/related; boundary=${boundary}` }, body: multipart })
  const result = await response.json()
  if (!response.ok) throw Object.assign(new Error(localizedExternalError(result.error?.message, 'העלאה ל-Drive נכשלה. הקובץ נשמר במערכת; נסו שוב.')), { status: response.status })
  const webViewLink = result.webViewLink || `https://drive.google.com/file/d/${result.id}/view`
  await env.CONFIG.put(stateKey, JSON.stringify({ id: result.id, webViewLink, folderId: folder.id, fingerprint }))
  return finish({ id: result.id, webViewLink })
}

function photonAddressLabel(feature) {
  const props = feature?.properties || {}
  const street = [props.street || props.name, props.housenumber].filter(Boolean).join(' ').trim()
  const locality = props.city || props.town || props.village || props.locality || props.district || props.county
  const parts = [street, locality, props.state, props.postcode, props.country].map((value) => cleanString(value)).filter(Boolean)
  return [...new Set(parts)].join(', ')
}

async function handleAddressSuggest(request, env, config) {
  await requireAreaAction(request, env, config, 'projects', 'view')
  const url = new URL(request.url)
  const query = cleanString(url.searchParams.get('q')).slice(0, 120)
  if (query.length < 2) return apiJson(request, { suggestions: [] })

  const uniqueSuggestions = (items) => {
    const seen = new Set()
    return items
      .map((item) => cleanString(item))
      .filter((label) => label && !seen.has(label.toLowerCase()) && seen.add(label.toLowerCase()))
      .slice(0, 8)
      .map((label) => ({ label, value: label }))
  }

  if (config.googleMapsApiKey) {
    try {
      const response = await fetch('https://places.googleapis.com/v1/places:autocomplete', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'X-Goog-Api-Key': config.googleMapsApiKey,
          'X-Goog-FieldMask': 'suggestions.placePrediction.text,suggestions.placePrediction.structuredFormat',
        },
        body: JSON.stringify({
          input: query,
          languageCode: 'he',
          regionCode: 'IL',
          includedRegionCodes: ['il'],
          locationBias: {
            rectangle: {
              low: { latitude: 29.4, longitude: 34.2 },
              high: { latitude: 33.4, longitude: 35.95 },
            },
          },
        }),
      })
      if (response.ok) {
        const body = await response.json().catch(() => ({}))
        const google = uniqueSuggestions((body.suggestions || []).map((item) => item?.placePrediction?.text?.text))
        if (google.length) return apiJson(request, { suggestions: google, source: 'google' })
      }
    } catch (error) {
      console.warn('Google Places autocomplete failed', failureCategory(error))
    }
  }

  try {
    const response = await fetch('https://www.govmap.gov.il/api/search-service/autocomplete', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        'accept-language': 'he',
        'user-agent': 'RAM-Engineering-CRM/1.0',
      },
      body: JSON.stringify({
        searchText: query,
        language: 'he',
        isAccurate: true,
        maxResults: 10,
      }),
    })
    if (response.ok) {
      const body = await response.json().catch(() => ({}))
      const rows = Array.isArray(body?.results) ? body.results : Array.isArray(body?.data?.results) ? body.data.results : []
      const govmap = uniqueSuggestions(rows.map((item) => item?.text || item?.value || item?.label))
      if (govmap.length) return apiJson(request, { suggestions: govmap, source: 'govmap' })
    }
  } catch (error) {
    console.warn('GovMap autocomplete failed', failureCategory(error))
  }

  try {
    const nominatim = new URL('https://nominatim.openstreetmap.org/search')
    nominatim.searchParams.set('q', query)
    nominatim.searchParams.set('format', 'jsonv2')
    nominatim.searchParams.set('limit', '7')
    nominatim.searchParams.set('countrycodes', 'il')
    nominatim.searchParams.set('accept-language', 'he')
    nominatim.searchParams.set('addressdetails', '1')
    nominatim.searchParams.set('namedetails', '1')
    nominatim.searchParams.set('viewbox', '34.2,33.4,35.95,29.4')
    nominatim.searchParams.set('bounded', '1')
    const response = await fetch(nominatim.toString(), {
      headers: { accept: 'application/json', 'accept-language': 'he', 'user-agent': 'RAM-Engineering-CRM/1.0' },
    })
    if (response.ok) {
      const body = await response.json().catch(() => [])
      const osm = uniqueSuggestions((Array.isArray(body) ? body : []).map((item) => item?.display_name))
      if (osm.length) return apiJson(request, { suggestions: osm, source: 'openstreetmap' })
    }
  } catch (error) {
    console.warn('OpenStreetMap autocomplete failed', failureCategory(error))
  }

  return apiJson(request, { suggestions: [], source: 'none' })
}

async function handleAiRewrite(request, env, config) {
  await requireAnyAreaAction(request, env, config, [
    { area: 'reports', action: 'edit' },
    { area: 'communication', action: 'edit' },
    { area: 'communication', action: 'create' },
  ])
  const body = await parseBody(request)
  const text = cleanString(body.text)
  const mode = cleanString(body.mode) || 'inspection'
  if (mode.startsWith('mail-')) {
    const user=await requireAreaAction(request,env,config,'communication','create')
    const provider=mailRewriteConfig(env,config)
    if (!text || text.length>12000 || !['mail-clarity','mail-spelling','mail-professional'].includes(mode)) throw Object.assign(new Error('טקסט או פעולת ניסוח אינם תקינים'),{status:400})
    const budget=await supabaseAdmin(env,config).rpc('reserve_mail_rewrite',{target_user:user.id,max_requests:provider.dailyLimit})
    if (budget.error) throw Object.assign(new Error('בדיקת מגבלת השימוש אינה זמינה; הטקסט לא נשלח לספק'),{status:503})
    if (!budget.data) throw Object.assign(new Error('הגעתם למגבלת ניסוח המיילים היומית'),{status:429})
    return apiJson(request,{text:await rewriteMail(text,mode,provider)})
  }
  if (!config.openaiApiKey) throw Object.assign(new Error('הכלי אינו זמין כרגע.'), { status: 409 })
  if (!text) throw Object.assign(new Error('אין טקסט לניסוח'), { status: 400 })
  const instructions = mode === 'inspection'
    ? 'נסח את הטקסט כהערת פיקוח הנדסית מקצועית, ברורה וקצרה בעברית. אל תוסיף עובדות, מידות, דרישות או מסקנות שלא נמסרו בטקסט המקורי. שמור על המשמעות המקורית בלבד.'
    : 'שפר את הניסוח בעברית באופן מקצועי וברור בלי להוסיף עובדות שלא נמסרו.'
  const response = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: { authorization: `Bearer ${config.openaiApiKey}`, 'content-type': 'application/json' },
    body: JSON.stringify({ model: config.openaiModel || 'gpt-5.6-terra', instructions, input: text, reasoning: { effort: 'low' } }),
  })
  const result = await response.json()
  if (!response.ok) throw Object.assign(new Error(localizedExternalError(result.error?.message, 'שגיאה בחיבור לשירות הבינה המלאכותית')), { status: response.status })
  const outputText = (result.output || []).flatMap((item) => item.content || []).filter((item) => item.type === 'output_text').map((item) => item.text).join('\n').trim()
  if (!outputText) throw Object.assign(new Error('OpenAI לא החזיר טקסט'), { status: 502 })
  return apiJson(request, { text: outputText })
}

async function handleUserInvite(request, env, config) {
  const body = await parseBody(request)
  const orgId = cleanString(body.orgId)
  const email = cleanString(body.email).toLowerCase()
  const name = cleanString(body.name)
  const requestedRole = cleanString(body.role) || 'viewer'
  if (!orgId || !email || !email.includes('@')) throw Object.assign(new Error('יש להזין מייל תקין'), { status: 400 })
  if (!['admin', 'assistant', 'inspector', 'engineer', 'viewer', 'reviewer', 'external'].includes(requestedRole)) throw Object.assign(new Error('תפקיד לא תקין'), { status: 400 })

  const actor = await requireOrgManager(request, env, config, orgId)
  const admin = supabaseAdmin(env, config)

  const listResult = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 })
  if (listResult.error) throw Object.assign(new Error('לא ניתן לבדוק את רשימת המשתמשים'), { status: 502 })
  let targetUser = (listResult.data.users || []).find((item) => String(item.email || '').toLowerCase() === email)
  const existed = Boolean(targetUser)
  if (targetUser && requestedRole === 'external') {
    const prior = await admin.from('memberships').select('role').eq('org_id', orgId).eq('user_id', targetUser.id).maybeSingle()
    if (prior.error) throw Object.assign(new Error('לא ניתן לאמת חברות קיימת'), { status: 502 })
    if (prior.data && prior.data.role !== 'external') throw Object.assign(new Error('למשתמש קיים תפקיד פנימי. אין לשנות אותו באמצעות הזמנה חיצונית.'), { status: 409 })
  }
  let invited = false
  let invitationLink = ''
  let invitationContext = ''
  let invitationSubject = ''
  if (requestedRole === 'external') {
    await requireOrgAreaAction(request, env, config, actor, orgId, 'communication', ['create'])
    // Resolve task/project names from the caller's authorized workspace, never browser text.
    if (body.projectId || body.taskId) {
      const response = await fetch(`${config.supabaseUrl.replace(/\/$/, '')}/rest/v1/rpc/get_workspace_state`, { method: 'POST', headers: { authorization: request.headers.get('authorization'), apikey: config.supabaseAnonKey, 'content-type': 'application/json' }, body: JSON.stringify({ target_org: orgId }) })
      const rows = response.ok ? await response.json() : null
      const workspace = (Array.isArray(rows) ? rows[0] : rows)?.data
      const task = body.taskId ? workspace?.tasks?.find(task => task.id === body.taskId && (!body.projectId || task.projectId === body.projectId)) : null
      const project = workspace?.projects?.find(project => project.id === (body.projectId || task?.projectId))
      if (!project || (body.taskId && !task)) throw Object.assign(new Error('המשימה או הפרויקט להזמנה אינם זמינים'), { status: 403 })
      invitationSubject = task?.title || project.name
      invitationContext = `פרויקט: ${project.name}\n${task ? `משימה: ${task.title}\nתאריך יעד: ${task.dueDate || 'לא נקבע'}\n` : ''}`
    }
    await validGoogleAccessToken(env, config, actor.id)
  }

  const pendingInvitation = targetUser && requestedRole === 'external' ? await env.CONFIG.get(`external-invitation:${orgId}:${targetUser.id}`, 'json') : null
  if (pendingInvitation?.link && !targetUser.email_confirmed_at) invitationLink = pendingInvitation.link
  if (!targetUser || (requestedRole === 'external' && !targetUser.email_confirmed_at && !invitationLink)) {
    const invite = requestedRole === 'external' ? await admin.auth.admin.generateLink({ type: 'invite', email, options: { data: { full_name: name || targetUser?.user_metadata?.full_name || email, invitation_purpose: 'צפייה במשימות שהוקצו לך, עדכון סטטוס והוספת תגובות', invited_role: 'external' }, redirectTo: inviteRedirectUri(request) } }) : await admin.auth.admin.inviteUserByEmail(email, {
      data: name ? { full_name: name } : undefined,
      redirectTo: inviteRedirectUri(request),
    })
    if (invite.error || !invite.data.user) throw Object.assign(new Error('שליחת ההזמנה נכשלה'), { status: 502 })
    targetUser = invite.data.user
    if (requestedRole === 'external') {
      invitationLink = invite.data.properties?.action_link || ''
      if (!invitationLink) throw Object.assign(new Error('יצירת קישור ההזמנה נכשלה'), { status: 502 })
      await env.CONFIG.put(`external-invitation:${orgId}:${targetUser.id}`, JSON.stringify({link:invitationLink}), {expirationTtl:3600})
    }
    invited = true
  } else if (name && !targetUser.user_metadata?.full_name) {
    const update = await admin.auth.admin.updateUserById(targetUser.id, { user_metadata: { ...(targetUser.user_metadata || {}), full_name: name } })
    if (!update.error && update.data.user) targetUser = update.data.user
  }

  const prior = await admin.from('memberships').select('role').eq('org_id', orgId).eq('user_id', targetUser.id).maybeSingle()
  if (prior.error) throw Object.assign(new Error('לא ניתן לאמת חברות קיימת'), { status: 502 })
  if (requestedRole === 'external' && prior.data && prior.data.role !== 'external') throw Object.assign(new Error('למשתמש קיים תפקיד פנימי. אין לשנות אותו באמצעות הזמנה חיצונית.'), { status: 409 })
  const role = developerEmails(config).includes(email) ? 'developer' : requestedRole
  const membership = await admin.from('memberships').upsert({ org_id: orgId, user_id: targetUser.id, role }, { onConflict: 'org_id,user_id' })
  if (membership.error) throw Object.assign(new Error('לא ניתן לשייך את המשתמש לארגון'), { status: 502 })

  if (requestedRole === 'external') {
    const link = invitationLink || `${PRODUCTION_APP_URL}/#app?page=tasks`
    const bodyText = `שלום ${name || ''},\n\nהוזמנת על ידי ${actor.email || 'מנהל הפרויקט'} לשיתוף פעולה עם ר.א.ם הנדסה.\n${invitationContext}\nמה נדרש ממך?\n1. ${invitationLink ? 'פתחו את הקישור והגדירו סיסמה לחשבון.' : 'היכנסו באמצעות החשבון הקיים שלכם.'}\n2. פתחו את ״המשימות שהוקצו לי״.\n3. עדכנו סטטוס, הוסיפו תגובה וסמנו ביצוע כשהטיפול הושלם.\n\nהגישה מוגבלת למשימות שהוקצו לכם בלבד. אין גישה למשימות אחרות, לקבצים או למידע פנימי של הארגון.\nאם עדיין אין משימות ברשימה, המנהל ישלים את ההקצאה בקרוב.\n\n${invitationLink ? 'הגדרת סיסמה וכניסה מאובטחת' : 'כניסה למשימות'}:\n${link}\n\nאם הקישור פג תוקף, פנו למזמין לקבלת קישור חדש.\nר.א.ם הנדסה — ניהול ופיקוח פרויקטים`
    const payload = await buildGmailMessage({ to: email, subject: `ר.א.ם הנדסה — הזמנה לטיפול במשימות${invitationSubject ? `: ${invitationSubject}` : ''}`, body: bodyText }, env, config, actor.id)
    let response
    try { response = await googleFetch(env, config, actor.id, 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) }) }
    catch { throw Object.assign(new Error('לא התקבל אישור לשליחת ההזמנה. החשבון נוצר; בדקו את תיקיית נשלח לפני ניסיון נוסף.'), { status: 502 }) }
    if (!response.ok) throw Object.assign(new Error('Google לא אישר את שליחת ההזמנה. החשבון קיים; בדקו את חיבור Gmail לפני ניסיון נוסף.'), { status: 502 })
    invited = true
  }

  return apiJson(request, { ok: true, invited, existing: existed, email, userId: targetUser.id, role })
}

function applicationErrorDelivery(env, config, orgId) {
  return { tokens: async userId => {
    if (cleanString(env.SUPABASE_SECRET_KEY)) { const member = await supabaseAdmin(env,config).from('memberships').select('role,permissions').eq('org_id',orgId).eq('user_id',userId).maybeSingle(); if (member.error || !member.data || !rolePermissionAllowed(member.data.role,member.data.permissions,'communication','create')) return null }
    const token = await googleTokens(env,userId); if (!token || !(token.access_token || token.refresh_token)) return null; await validGoogleAccessToken(env,config,userId); return token
  }, send: async (userId, message) => {
    const payload = await buildGmailMessage(message, env, config, userId)
    return googleFetch(env, config, userId, 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) })
  } }
}

async function handleApplicationError(request, env, config) {
  const user = await getAuthenticatedUser(request, env, config)
  const body = await parseBody(request)
  const membership = await currentMembership(request, env, config, user, body.orgId)
  if (!body.orgId || !membership) throw Object.assign(new Error('אין גישה לארגון'), { status: 403 })
  const senders = []
  if (rolePermissionAllowed(membership.role, membership.permissions, 'communication', 'create')) senders.push(user.id)
  if (cleanString(env.SUPABASE_SECRET_KEY)) {
    const members = await supabaseAdmin(env, config).from('memberships').select('user_id,role,permissions').eq('org_id', body.orgId)
    for (const member of members.data || []) if (member.role === 'developer' || (['admin','manager'].includes(member.role) && rolePermissionAllowed(member.role, member.permissions, 'communication', 'create'))) senders.push(member.user_id)
  }
  const queued = await enqueueApplicationError(env, { ...body, userId: user.id }, senders)
  const report = queued.key && !queued.duplicate ? await deliverApplicationError(env, queued.key, queued.report, applicationErrorDelivery(env, config, body.orgId)) : queued.report
  return apiJson(request, { id: report.id, state: report.state })
}

async function deliverPendingApplicationErrors(env, config) {
  const cursor = await env.CONFIG.get('application-error-scan-cursor', 'json')
  const page = await env.CONFIG.list({ prefix: 'application-error:', limit: 20, ...(cursor ? {cursor} : {}) })
  await saveCursor(env.CONFIG, 'application-error-scan-cursor', cursor, page.list_complete ? '' : page.cursor, true)
  for (const key of page.keys) {
    const report = await env.CONFIG.get(key.name, 'json')
    if (report?.state === 'pending') await deliverApplicationError(env, key.name, report, applicationErrorDelivery(env, config, report.orgId))
  }
}

async function managedOrganizationUser(request, env, config, body) {
  const orgId = cleanString(body.orgId)
  const userId = cleanString(body.userId)
  if (!orgId || !userId) throw Object.assign(new Error('חסרים פרטי המשתמש או הארגון'), { status: 400 })

  const actor = await requireOrgManager(request, env, config, orgId)
  const admin = supabaseAdmin(env, config)
  const membership = await admin.from('memberships').select('user_id, role').eq('org_id', orgId).eq('user_id', userId).maybeSingle()
  if (membership.error || !membership.data) throw Object.assign(new Error('המשתמש אינו משויך לארגון הזה'), { status: 404 })

  const target = await admin.auth.admin.getUserById(userId)
  if (target.error || !target.data.user) throw Object.assign(new Error('המשתמש לא נמצא'), { status: 404 })
  return { actor, admin, membership: membership.data, targetUser: target.data.user }
}

async function handleUserPasswordReset(request, env, config) {
  const body = await parseBody(request)
  const { admin, targetUser } = await managedOrganizationUser(request, env, config, body)
  const email = cleanString(targetUser.email).toLowerCase()
  if (!email) throw Object.assign(new Error('לא מוגדרת כתובת מייל למשתמש הזה'), { status: 409 })

  const result = await admin.auth.resetPasswordForEmail(email, { redirectTo: inviteRedirectUri(request) })
  if (result.error) throw Object.assign(new Error('שליחת הקישור לאיפוס הסיסמה נכשלה'), { status: 502 })
  return apiJson(request, { ok: true, email })
}

async function handleUserDelete(request, env, config) {
  const body = await parseBody(request)
  const { actor, admin, membership, targetUser } = await managedOrganizationUser(request, env, config, body)
  const email = cleanString(targetUser.email).toLowerCase()
  if (actor.id === targetUser.id) throw Object.assign(new Error('לא ניתן למחוק את החשבון שמחובר כעת'), { status: 409 })
  if (membership.role === 'developer' || developerEmails(config).includes(email)) {
    throw Object.assign(new Error('לא ניתן למחוק את חשבון המפתח המוגן'), { status: 403 })
  }

  // Auth deletion cascades across every organization in this Supabase project.
  // An organization manager must not delete another organization's membership.
  const otherMemberships = await admin.from('memberships').select('org_id').eq('user_id', targetUser.id).neq('org_id', cleanString(body.orgId)).limit(1)
  if (otherMemberships.error) throw Object.assign(new Error('לא ניתן לאמת את שיוכי המשתמש. המחיקה בוטלה.'), { status: 502 })
  if (otherMemberships.data?.length) throw Object.assign(new Error('החשבון משויך לארגון נוסף. לא ניתן למחוק אותו מתוך ארגון זה.'), { status: 409 })

  const result = await admin.auth.admin.deleteUser(targetUser.id)
  if (result.error) throw Object.assign(new Error('מחיקת המשתמש נכשלה. אם המשתמש העלה קבצים, יש להעביר או למחוק אותם תחילה.'), { status: 502 })
  return apiJson(request, { ok: true, email })
}

async function handleAdminBootstrap(request, env) {
  const current = await readConfig(env)
  if (current.supabaseUrl && current.supabaseAnonKey) throw Object.assign(new Error('המערכת כבר הוגדרה. שינויים נוספים מבוצעים ממנהל המערכת.'), { status: 409 })
  const body = await parseBody(request)
  if (!env.ADMIN_SETUP_TOKEN) throw Object.assign(new Error('ההגדרה הראשונית אינה זמינה כרגע.'), { status: 503 })
  if (cleanString(body.setupToken) !== env.ADMIN_SETUP_TOKEN) throw Object.assign(new Error('קוד ההגדרה שגוי.'), { status: 403 })
  const supabaseUrl = cleanString(body.supabaseUrl).replace(/\/$/, '')
  const supabaseAnonKey = cleanString(body.supabaseAnonKey)
  const adminEmails = cleanEmails(body.adminEmails)
  if (publicAuthConfigurationError(supabaseUrl, supabaseAnonKey) || supabaseAnonKey.length < 40 || !adminEmails.length) throw Object.assign(new Error('יש לבדוק את פרטי ההגדרה.'), { status: 400 })
  const next = {
    organizationName: cleanString(body.organizationName) || 'ר.א.ם הנדסה',
    supabaseUrl,
    supabaseAnonKey,
    adminEmails,
    googleClientId: cleanString(body.googleClientId),
    googleClientSecret: cleanString(body.googleClientSecret),
    googleMapsApiKey: cleanString(body.googleMapsApiKey),
    openaiApiKey: cleanString(body.openaiApiKey),
    openaiModel: cleanString(body.openaiModel) || 'gpt-5.6-terra',
    driveRootFolderId: cleanString(body.driveRootFolderId),
    updatedAt: new Date().toISOString(),
  }
  await saveConfig(env, next)
  return apiJson(request, { ok: true })
}

async function handleAdminConfig(request, env, config) {
  await requireDeveloper(request, env, config)
  if (request.method === 'GET') {
    return apiJson(request, {
      organizationName: config.organizationName || 'ר.א.ם הנדסה',
      supabaseUrl: config.supabaseUrl || '',
      supabaseAnonKey: config.supabaseAnonKey || '',
      adminEmails: developerEmails(config),
      googleClientId: config.googleClientId || '',
      googleClientSecret: '',
      googleMapsApiKey: '',
      googlePickerApiKey: '',
      openaiApiKey: '',
      openaiModel: config.openaiModel || 'gpt-5.6-terra',
      driveRootFolderId: config.driveRootFolderId || '',
    })
  }
  if (request.method !== 'PUT') throw Object.assign(new Error('שיטת הבקשה אינה נתמכת'), { status: 405 })
  const body = await parseBody(request)
  const next = { ...config }
  // A settings form opened before a cutover must not restore its old project.
  // Project changes also require a matching server secret: use the backed-up
  // infrastructure cutover workflow instead of an ordinary settings save.
  if (body.supabaseUrl !== undefined && cleanString(body.supabaseUrl).replace(/\/$/, '') !== config.supabaseUrl.replace(/\/$/, '')) {
    throw Object.assign(new Error('שינוי פרויקט ההתחברות דורש תהליך מעבר מבוקר. רעננו את ההגדרות.'), { status: 409, category: 'configuration_changed' })
  }
  if (body.supabaseAnonKey !== undefined && cleanString(body.supabaseAnonKey) !== config.supabaseAnonKey) {
    const key = cleanString(body.supabaseAnonKey)
    if (publicAuthConfigurationError(config.supabaseUrl, key)) throw Object.assign(new Error('יש להזין מפתח ציבורי תקין.'), { status: 400, category: 'configuration_error' })
    const check = await upstreamFetch('supabase_auth', `${config.supabaseUrl.replace(/\/$/, '')}/auth/v1/settings`, {
      signal: AbortSignal.timeout(10000), headers: { apikey: key },
    })
    if (!check.ok) throw Object.assign(new Error('המפתח הציבורי אינו מתאים לפרויקט ההתחברות.'), { status: 409, category: 'configuration_error' })
  }
  for (const key of ['organizationName', 'supabaseUrl', 'supabaseAnonKey', 'googleClientId', 'openaiModel', 'driveRootFolderId']) {
    if (body[key] !== undefined) next[key] = cleanString(body[key])
  }
  if (body.adminEmails !== undefined) next.adminEmails = cleanEmails(body.adminEmails)
  if (cleanString(body.googleClientSecret)) next.googleClientSecret = cleanString(body.googleClientSecret)
  if (cleanString(body.googleMapsApiKey)) next.googleMapsApiKey = cleanString(body.googleMapsApiKey)
  if (cleanString(body.googlePickerApiKey)) next.googlePickerApiKey = cleanString(body.googlePickerApiKey)
  if (cleanString(body.openaiApiKey)) next.openaiApiKey = cleanString(body.openaiApiKey)
  next.updatedAt = new Date().toISOString()
  await saveConfig(env, next)
  return apiJson(request, { ok: true })
}

async function handleGoogleConfig(request, env, config) {
  await requireAreaAction(request, env, config, 'connections', 'edit')
  if (request.method === 'GET') {
    return apiJson(request, {
      clientId: config.googleClientId || '',
      secretConfigured: Boolean(config.googleClientSecret),
      redirectUri: redirectUri(request),
    })
  }
  if (request.method !== 'PUT') throw Object.assign(new Error('שיטת הבקשה אינה נתמכת'), { status: 405 })

  const body = await parseBody(request)
  const clientId = cleanString(body.clientId)
  const clientSecret = cleanString(body.clientSecret)
  if (!/^[a-z0-9-]+\.apps\.googleusercontent\.com$/i.test(clientId)) {
    throw Object.assign(new Error('יש להזין מזהה Google תקין.'), { status: 400 })
  }
  if (!clientSecret && !config.googleClientSecret) {
    throw Object.assign(new Error('יש להזין מפתח Google.'), { status: 400 })
  }

  const next = { ...config, googleClientId: clientId, updatedAt: new Date().toISOString() }
  if (clientSecret) next.googleClientSecret = clientSecret
  await saveConfig(env, next)
  return apiJson(request, { ok: true, configured: Boolean(next.googleClientId && next.googleClientSecret) })
}

async function handleStatus(request, env, config) {
  const user = await requireUser(request, env, config)
  const google = await googleIntegrationStatus(config, () => googleTokens(env, user.id), tokens => validGoogleAccessToken(env, config, user.id, false, tokens))
  console.log(JSON.stringify({ event: 'integration_status', ...env[operationContext], service: 'google', state: google.state, reason: google.reason || '', synchronization: google.synchronization }))
  return apiJson(request, {
    configured: Boolean(config.supabaseUrl && config.supabaseAnonKey),
    google,
    openai: { configured: Boolean(config.openaiApiKey) },
    users: { invitationsConfigured: Boolean(cleanString(env.SUPABASE_SECRET_KEY)) },
  })
}

async function routeApi(request, env) {
  const url = new URL(request.url)
  const path = url.pathname
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(request) })
  let config = await readConfig(env)
  // Gmail and Calendar must reflect current provider state; only Drive listing metadata is cached.
  if (request.method === 'GET' && ['/api/google/drive/files', '/api/google/drive/folders'].includes(path)) config = { ...config, dailyGoogleRead: true, forceGoogleRead: url.searchParams.get('force') === 'true' }

  if (path === '/api/public-config' && request.method === 'GET') return apiJson(request, publicConfig(config))
  if (path === '/api/auth/context' && request.method === 'GET') {
    const user = await getAuthenticatedUser(request, env, config)
    return apiJson(request, { isDeveloper: isDeveloper(user, config) })
  }
  if (path === '/api/application-errors' && request.method === 'POST') return handleApplicationError(request, env, config)
  if (path === '/api/task-comments' && ['GET', 'POST'].includes(request.method)) return handleTaskComments(request, env, config)
  if (path === '/api/task-deliveries' && ['GET','POST','PATCH'].includes(request.method)) return handleTaskDeliveries(request,env,config)
  if (path === '/api/admin/bootstrap' && request.method === 'POST') return handleAdminBootstrap(request, env)
  if (path === '/api/google/callback' && request.method === 'GET') return handleGoogleCallback(request, env, config)
  if (path === '/api/admin/config') return handleAdminConfig(request, env, config)
  if (path === '/api/users/invite' && request.method === 'POST') return handleUserInvite(request, env, config)
  if (path === '/api/users/password-reset' && request.method === 'POST') return handleUserPasswordReset(request, env, config)
  if (path === '/api/users/delete' && request.method === 'POST') return handleUserDelete(request, env, config)
  if (path === '/api/task-access' && ['GET','POST'].includes(request.method)) return apiJson(request,await taskAccess(request,supabaseAdmin(env,config),taskDeliveryDependencies(env,config,supabaseAdmin(env,config)).authorized))
  if (path === '/api/integrations/status' && request.method === 'GET') return handleStatus(request, env, config)
  if (path === '/api/google/config' && ['GET', 'PUT'].includes(request.method)) return handleGoogleConfig(request, env, config)
  if (path === '/api/google/auth-url' && request.method === 'GET') return handleGoogleAuthUrl(request, env, config)
  if (path === '/api/profile/task-mail-fields' && ['GET','PUT'].includes(request.method)) return handleTaskMailPreferences(request,env,config,{requireUser,parseBody,apiJson})
  if (path === '/api/profile/signature' && ['GET', 'PUT'].includes(request.method)) return handleMailSignature(request, env, config)
  if (path === '/api/google/gmail/images' && request.method === 'GET') return handleGmailImages(request, env, config)
  if (path === '/api/google/gmail/inbox' && request.method === 'GET') return handleGmailInbox(request, env, config)
  if (path === '/api/google/gmail/changes' && request.method === 'GET') return handleGmailChanges(request, env, config)
  if (path === '/api/communication-journal' && ['GET', 'POST'].includes(request.method)) return handleCommunicationJournal(request, env, config, {
    json: apiJson, requireUser, currentMembership, allowed: rolePermissionAllowed,
    getGoogleTokens: googleTokens, googleFetch, normalize: normalizeGmailMessage, admin: supabaseAdmin,
  })
  if (path === '/api/task-notifications/send' && request.method === 'POST') return handleTaskNotifications(request, env, config)
  if (path === '/api/google/gmail/unread' && request.method === 'GET') return handleGmailState(request, env, config)
  if (['/api/google/gmail/read', '/api/google/gmail/unread', '/api/google/gmail/trash'].includes(path) && request.method === 'POST') return handleGmailState(request, env, config)
  if (path === '/api/google/gmail/attachment' && request.method === 'GET') return handleGmailAttachment(request, env, config)
  if (path === '/api/google/gmail/project-links' && ['GET', 'PUT', 'DELETE'].includes(request.method)) return handleProjectMailLinks(request, env, config)
  if (path === '/api/google/gmail/thread' && request.method === 'GET') return handleGmailThread(request, env, config)
  if (path === '/api/google/gmail/links' && ['GET', 'PUT', 'DELETE'].includes(request.method)) return handleGmailLinks(request, env, config)
  if (path === '/api/google/gmail/search' && request.method === 'GET') return handleGmailSearch(request, env, config)
  if (path === '/api/google/gmail/contacts' && request.method === 'GET') return handleContactMail(request, env, config)
  if (path === '/api/google/calendar/contacts' && request.method === 'GET') return handleContactCalendar(request, env, config)
  if (path === '/api/google/calendar/project-link' && request.method === 'PUT') return saveCalendarProjectLink(request,env,config,{requireUser:requireGoogleAreaAction,workspace:communicationWorkspace,googleFetch,json:apiJson})
  if (path === '/api/google/sync' && request.method === 'POST') {
    const user = await requireUser(request, env, config); const body = await parseBody(request)
    const reads = body.feedsDone ? { cursor: '', refreshed: 0, failed: 0 } : await refreshGoogleReads(env, (userId, providerUrl) => googleFetch(env, { ...config, dailyGoogleRead: false }, userId, providerUrl), { userId: user.id, cursor: cleanString(body.cursor), force: true })
    let uploads = { cursor: '', uploaded: 0, failed: 0 }
    if (!body.driveDone) {
      let allowed = true
      try { await requireAreaAction(request, env, config, 'files', 'create') } catch (error) { if (error.status !== 403) throw error; allowed = false }
      if (allowed) uploads = await runDriveQueue(env, (job) => executeQueuedDriveUpload(env, config, job), { userId: user.id, cursor: cleanString(body.driveCursor), force: true })
    }
    return apiJson(request, { ...reads, driveCursor: uploads.cursor, uploaded: uploads.uploaded, failed: reads.failed + uploads.failed })
  }
  if (path === '/api/google/gmail/draft' && ['GET', 'PUT', 'DELETE'].includes(request.method)) return handleGmailDraft(request, env, config)
  if (path === '/api/google/gmail/draft-v2' && ['GET','PUT','DELETE'].includes(request.method)) return handleDraftV2(request,env,config,{requireUser:requireGoogleAreaAction,admin:supabaseAdmin,key:draftKey,legacy:readMailDraft,googleFetch,normalize:normalizeGmailMessage,attachments:validatedAttachments,build:buildGmailMessage,cleanHtml:cleanMailHtml,json:apiJson})
  if (path === '/api/google/gmail/drafts' && request.method==='GET')return handleDraftList(request,env,config,{requireUser:requireGoogleAreaAction,admin:supabaseAdmin,googleFetch,normalize:normalizeGmailMessage,json:apiJson,legacy:readMailDraft})
  if (path === '/api/google/gmail/send' && request.method === 'POST') return handleGmailSend(request, env, config)
  if (path === '/api/google/calendar/events' && request.method === 'GET') return handleCalendarList(request, env, config)
  if (path === '/api/google/calendar/tasks/sync' && request.method === 'POST') return handleTaskCalendarSync(request, env, config, { json: apiJson, requireUser, currentMembership, allowed: rolePermissionAllowed, googleFetch })
  if (path === '/api/google/calendar/events' && request.method === 'POST') return handleCalendarCreate(request, env, config)
  if (path === '/api/google/calendar/event' && ['PATCH', 'DELETE'].includes(request.method)) return handleCalendarMutation(request, env, config, { json: apiJson, requireUser, currentMembership, allowed: rolePermissionAllowed, googleFetch })
  if (path === '/api/google/drive/project-folder' && ['GET', 'DELETE'].includes(request.method)) return handleDriveProjectFolderRead(request, env, config)
  if (path === '/api/google/drive/project-folder' && request.method === 'POST') return handleDriveProjectFolder(request, env, config)
  if (path === '/api/google/drive/files' && request.method === 'GET') return handleDriveFiles(request, env, config)
  if (path === '/api/google/drive/download' && request.method === 'GET') return handleDriveDownload(request,env,config)
  if (path === '/api/google/drive/rename' && request.method === 'PATCH') return handleDriveRename(request, env, config)
  if (path === '/api/google/drive/sharing' && ['GET','POST','DELETE'].includes(request.method)) return handleDriveSharing(request, env, config)
  if (path === '/api/google/drive/category' && request.method === 'POST') return handleDriveCategory(request, env, config)
  if (path === '/api/google/drive/folder' && ['POST', 'PATCH'].includes(request.method)) return handleDriveFolderMutation(request, env, config)
  if (path === '/api/google/drive/version' && ['GET','PATCH'].includes(request.method)) return handleDriveVersion(request,env,config)
  if (path === '/api/google/drive/folders' && request.method === 'GET') return handleDriveFolders(request, env, config)
  if (path === '/api/google/drive/picker' && request.method === 'GET') return handleDrivePicker(request, env, config)
  if (path === '/api/google/drive/settings' && ['GET', 'PUT'].includes(request.method)) return handleDriveSettings(request, env, config)
  if (path === '/api/google/drive/upload' && request.method === 'POST') return handleDriveUpload(request, env, config)
  if (path === '/api/address/suggest' && request.method === 'GET') return handleAddressSuggest(request, env, config)
  if (path === '/api/ai/rewrite' && request.method === 'POST') return handleAiRewrite(request, env, config)
  return apiJson(request, { error: 'כתובת השירות לא נמצאה' }, 404)
}

async function executeQueuedDriveUpload(env, config, job) {
  const tokens = await googleTokens(env, job.userId)
  if (!job.email || tokens?.email !== job.email) return { skipped: true, reason: 'account-changed' }
  return uploadGoogleDriveFile(env, config, job.userId, job.body, true)
}


async function deliverBackgroundTaskNotifications(env, config) {
  if (!cleanString(env.SUPABASE_SECRET_KEY)) return
  const admin = supabaseAdmin(env, config)
  // An interrupted claim cannot prove non-delivery. Never resend it automatically.
  const recovered = await admin.from('task_notifications').update({ state: 'uncertain', error: 'השליחה נקטעה ללא אישור ודאי. יש לבדוק את תיקיית נשלח לפני שליחה נוספת.' }).eq('state','sending').lte('delivery_started_at', new Date(Date.now()-15*60000).toISOString())
  if (recovered.error) throw new Error('Task delivery recovery unavailable')
  // Rotate through the queue so disconnected/revoked senders cannot permanently
  // keep every later assignment outside the bounded scan.
  const cursorKey = 'task-notification-scan-cursor:v1'
  const cursor = await env.CONFIG.get(cursorKey, 'json')
  let query = admin.from('task_notifications').select('id,org_id,assigned_by').eq('state','pending').eq('background_ready',true).order('id').limit(10)
  if (cursor?.id) query = query.gt('id', cursor.id)
  const candidates = await query
  if (candidates.error) throw new Error('Task outbox unavailable')
  if (!candidates.data?.length) { if (cursor) await env.CONFIG.delete(cursorKey); return }
  const nextCursor = { id: candidates.data.at(-1).id }
  if (cursor?.id !== nextCursor.id) await env.CONFIG.put(cursorKey, JSON.stringify(nextCursor))
  const seen = new Set(); let batches = 0
  for (const item of candidates.data || []) {
    if (!item.assigned_by) continue
    const key = item.org_id + ':' + item.assigned_by
    if (seen.has(key)) continue; seen.add(key)
    const tokens = await googleTokens(env,item.assigned_by)
    if (!tokens?.email || !(tokens.refresh_token || tokens.access_token)) continue
    const membership = await admin.from('memberships').select('role,permissions').eq('org_id',item.org_id).eq('user_id',item.assigned_by).maybeSingle()
    if (membership.error) continue
    if (!membership.data || !(rolePermissionAllowed(membership.data.role,membership.data.permissions,'tasks','create') || rolePermissionAllowed(membership.data.role,membership.data.permissions,'tasks','edit')) || !rolePermissionAllowed(membership.data.role,membership.data.permissions,'communication','create')) continue
    // Bounded sends use the assigning user's personal connection and the same atomic claim.
    await deliverTaskNotifications(env,config,admin,item.org_id,item.assigned_by,1,true)
    if (++batches >= 2) break
  }
}

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil((async () => {
      const observed = observeKv(env, { job: event?.cron || 'manual', requestId: crypto.randomUUID() })
      env = observed.env
      try {
        const config = await readConfig(env)
        const jobs = scheduledJobs(event?.cron)
        // Task delivery still runs every five minutes. Each KV list queue runs far less
        // frequently, and a failed integration must not stop the other queues.
        if (jobs.tasks) {
          try { if (cleanString(env.SUPABASE_SECRET_KEY)) { const admin=supabaseAdmin(env,config); await runTaskDeliveries(admin,taskDeliveryDependencies(env,config,admin)) } }
          catch { console.error('Explicit task delivery queue temporarily unavailable') }
          try {
            if (cleanString(env.SUPABASE_SECRET_KEY) && cleanString(env.TASK_DEADLINE_IN_APP) === 'true') {
              const delivery = await supabaseAdmin(env,config).rpc('deliver_task_deadline_reminders')
              if (delivery.error) throw Error('Deadline reminder database call failed')
            }
          } catch { console.error('Deadline reminder notifications temporarily unavailable') }
          try { await deliverBackgroundTaskNotifications(env, config) }
          catch { console.error('Task outbox temporarily unavailable') }
        }
        if (jobs.errors) {
          try { await deliverPendingApplicationErrors(env, config) }
          catch { console.error('Application error delivery temporarily unavailable') }
        }
        if (jobs.google) {
          try { await refreshGoogleReads(env, (userId, url) => googleFetch(env, { ...config, dailyGoogleRead: false }, userId, url)) }
          catch { console.error('Google read refresh temporarily unavailable') }
        }
        if (jobs.drive) {
          try { await runDriveQueue(env, (job) => executeQueuedDriveUpload(env, config, job)) }
          catch { console.error('Drive upload queue temporarily unavailable') }
        }
      } finally { observed.finish() }
    })())
  },
  async fetch(request, env) {
    const suppliedId = request.headers.get('x-request-id') || ''
    const requestId = /^[a-zA-Z0-9-]{16,64}$/.test(suppliedId) ? suppliedId : crypto.randomUUID()
    const workerVersion = env.WORKER_VERSION?.id || 'local'
    const started = Date.now()
    const observed = new URL(request.url).pathname.startsWith('/api/') ? observeKv(env, { endpoint: new URL(request.url).pathname, requestId }) : null
    if (observed) env = observed.env
    if (observed) console.log(JSON.stringify({event:'api_request',requestId,workerVersion,method:request.method,endpoint:new URL(request.url).pathname}))
    try {
      const url = new URL(request.url)
      if (url.pathname.startsWith('/api/')) {
        const upstreamResponse = await routeApi(request, env)
        // OAuth redirects (and fetched responses) can have immutable headers.
        const response = new Response(upstreamResponse.body, {status:upstreamResponse.status,statusText:upstreamResponse.statusText,headers:upstreamResponse.headers})
        response.headers.set('x-request-id', requestId)
        response.headers.set('x-worker-version', workerVersion)
        console.log(JSON.stringify({event:'api_response',requestId,workerVersion,method:request.method,endpoint:url.pathname,status:response.status,durationMs:Date.now()-started}))
        return response
      }
      if (env.ASSETS) {
        const response = await env.ASSETS.fetch(request)
        // SPA fallback must never turn a removed module into cacheable HTML/200.
        if (url.pathname.startsWith('/assets/') && (response.headers.get('content-type') || '').includes('text/html')) {
          return new Response('Asset unavailable', {status:404,headers:{'content-type':'text/plain','cache-control':'no-store'}})
        }
        // Prevent old HTML documents from referencing removed, hashed JS chunks
        // after a deployment; versioned static assets keep their usual caching.
        if ((request.headers.get('accept') || '').includes('text/html')) {
          const headers = new Headers(response.headers)
          headers.set('cache-control', 'no-store')
          return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
        }
        return response
      }
      return new Response('RAMeng CRM', { status: 200 })
    } catch (error) {
      const requestedStatus = Number(error?.status || (['quota_exceeded', 'timeout', 'request_context_expired'].includes(failureCategory(error)) ? 503 : 500))
      const status = Number.isInteger(requestedStatus) && requestedStatus >= 400 && requestedStatus <= 599 ? requestedStatus : 500
      // Provider exceptions can contain tokens or message content. Log metadata only.
      console.error('API request failed', { status, path: new URL(request.url).pathname, requestId, workerVersion, method: request.method, durationMs:Date.now()-started, category: error?.category || (['quota_exceeded','timeout','request_context_expired'].includes(failureCategory(error)) || error?.status ? failureCategory(error) : 'internal_error'), dependency: error?.dependency || 'worker', providerStatus: error?.providerStatus, errorName: ['Error','TypeError','SyntaxError','TimeoutError','AbortError'].includes(error?.name) ? error.name : 'Error' })
      const message = status === 500 ? 'הפעולה נכשלה. נסו שוב מאוחר יותר.' : status === 503 ? 'השירות אינו זמין כרגע. נסו שוב מאוחר יותר.' : error instanceof Error ? error.message : 'הפעולה נכשלה.'
      const response = apiJson(request, { error: message, requestId, workerVersion, category: error?.category || (['quota_exceeded','timeout','request_context_expired'].includes(failureCategory(error)) || error?.status ? failureCategory(error) : 'internal_error'), dependency: error?.dependency || 'worker' }, status)
      response.headers.set('x-request-id', requestId)
      response.headers.set('x-worker-version', workerVersion)
      return response
    } finally {
      observed?.finish()
    }
  },
}
