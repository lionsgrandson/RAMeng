import { clearMailboxes } from './mailCache'
import { diagnosticContext } from './diagnostics'
import { storageObjectName } from './storageObjectName'
import { isMissingStorageFile, MissingStorageFileError } from './storageErrors'
import { createClient, type RealtimeChannel, type SupabaseClient, type User } from '@supabase/supabase-js'
import type { RuntimeConfig } from './runtime'
import type { Workspace, InspectionReport } from '../types'
import { cloneWorkspace, hydrateWorkspace } from '../seed'
import type { StoredPermissions } from './permissions'
import { authRedirectUrl } from './runtime'
import { loadRuntimeConfig } from './runtime'
import { authenticationError } from './authErrors'
import { normalizeChoice, type BusinessFamily, type BusinessOption } from './businessOptions'

export async function listBusinessOptions(orgId: string): Promise<BusinessOption[]> {
  if (!client || orgId === 'local') return []
  const { data, error } = await client.from('business_options').select('family,value').eq('org_id', orgId).order('value')
  if (error) throw localizedBackendError(error, 'טעינת האפשרויות נכשלה')
  return data as BusinessOption[]
}

export async function createBusinessOption(orgId: string, family: BusinessFamily, value: string): Promise<string> {
  if (!client || orgId === 'local') throw new Error('יצירת אפשרויות דורשת חיבור לשרת')
  const { data, error } = await client.rpc('create_business_option', { target_org: orgId, option_family: family, option_value: normalizeChoice(value) })
  if (error) throw localizedBackendError(error, 'שמירת האפשרות נכשלה. בדקו את החיבור ונסו שוב.')
  if (typeof data !== 'string' || !data) throw new Error('השרת לא אישר את שמירת האפשרות')
  return data
}

let client: SupabaseClient | null = null
let runtime: RuntimeConfig | null = null
let clientConfigKey = ''

function translatedBackendError(error: unknown, fallback: string) {
  const message = error && typeof error === 'object' && 'message' in error ? String(error.message) : ''
  const normalized = message.toLowerCase()
  if (/[\u0590-\u05ff]/.test(message)) return error instanceof Error ? error : new Error(message)
  if (normalized.includes('invalid login credentials')) return new Error('המייל או הסיסמה שגויים.')
  if (normalized.includes('email not confirmed')) return new Error('יש לאשר את כתובת המייל לפני ההתחברות.')
  if (normalized.includes('password should be at least')) return new Error('הסיסמה קצרה מדי.')
  if (normalized.includes('rate limit')) return new Error('בוצעו יותר מדי ניסיונות. נסו שוב בעוד כמה דקות.')
  if (normalized.includes('only the developer can grant')) return new Error('רק המפתח יכול להעניק הרשאות Google, ייבוא והגדרות חדשות.')
  if (normalized.includes('external assignee requires project access')) return new Error('אחראי חיצוני עם חשבון מערכת דורש הרשאה לפרויקט. אפשר להקצות איש קשר חיצוני ללא הענקת גישה לפרויקט.')
  if (normalized.includes('task access denied') || normalized.includes('only an administrator')) return new Error('אין הרשאה לבצע את הפעולה. ייתכן שהגישה בוטלה.')
  if (normalized.includes('task_status_conflict')) return new Error('סטטוס המשימה עודכן בינתיים. רעננו ובחרו שוב.')
  if (normalized.includes('row-level security') || normalized.includes('permission denied')) return new Error('אין הרשאה לבצע את הפעולה.')
  if (normalized.includes('already exists') || normalized.includes('duplicate')) return new Error('הפריט כבר קיים במערכת.')
  return new Error(fallback)
}

function localizedBackendError(error: unknown, fallback: string) {
  const result = translatedBackendError(error, fallback)
  const source = error as {message?: string; code?: string} | null
  const network = /fetch|network/i.test(source?.message || '')
  const diagnostic = diagnosticContext('database-or-storage',{message:source?.message || result.message,code:source?.code || (network ? 'NETWORK_ERROR' : 'DATABASE_ERROR'),dependency:'supabase',category:network ? 'network' : 'database',responseReceived:!network && Boolean(source?.code),errorName:error instanceof Error ? error.name : 'Error'})
  Object.defineProperty(result, 'diagnostic', {value:diagnostic})
  if (typeof window !== 'undefined' && !['שמירת סביבת העבודה נכשלה','שמירת הנתונים נכשלה'].includes(fallback)) window.dispatchEvent(new CustomEvent('rameng-backend-error', {detail:{message:source?.message || result.message,diagnostic}}))
  return result
}

export interface OrganizationMember {
  userId: string
  email: string
  displayName: string
  role: string
  permissions?: StoredPermissions | null
  createdAt?: string
}

export function configureBackend(config: RuntimeConfig) {
  runtime = config

  const nextConfigKey = config.supabaseUrl && config.supabaseAnonKey
    ? `${config.supabaseUrl}|${config.supabaseAnonKey}`
    : ''

  if (!nextConfigKey) {
    if (client) { void client.auth.stopAutoRefresh(); void client.removeAllChannels() }
    client = null
    clientConfigKey = ''
    return
  }

  if (client && clientConfigKey === nextConfigKey) return

  if (client) { void client.auth.stopAutoRefresh(); void client.removeAllChannels() }
  client = createClient(config.supabaseUrl, config.supabaseAnonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  })
  clientConfigKey = nextConfigKey
}

export const getBackend = () => client
export const getRuntime = () => runtime

export async function getCurrentUser(): Promise<User | null> {
  if (!client) return null
  const { data, error } = await client.auth.getUser()
  if (error) {
    // Preserve the session on transport errors. Authorization remains enforced
    // by Supabase RLS and Worker getUser validation on every protected request.
    if (!error.status || error.status >= 500 || error.status === 429) {
      const stored = await client.auth.getSession()
      if (stored.data.session) return stored.data.session.user
      throw authenticationError(error, 'restore-session')
    }
    throw authenticationError(error, 'restore-session')
  }
  return data.user
}

async function verifyAuthenticationConfig() {
  const latest = await loadRuntimeConfig()
  if (!runtime || !latest.configured || latest.supabaseUrl.replace(/\/$/, '') !== runtime.supabaseUrl.replace(/\/$/, '') || latest.supabaseAnonKey !== runtime.supabaseAnonKey) {
    throw authenticationError({ code: 'configuration_changed' }, 'runtime-config')
  }
}

export async function signIn(email: string, password: string) {
  if (!client) throw new Error('השירות אינו זמין כרגע.')
  await verifyAuthenticationConfig()
  const { data, error } = await client.auth.signInWithPassword({ email, password })
  if (error) throw authenticationError(error)
  return data.user
}

export async function requestPasswordReset(email: string) {
  if (!client) throw new Error('השירות אינו זמין כרגע.')
  await verifyAuthenticationConfig()
  const redirectTo = authRedirectUrl('/?invite=1')
  const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo })
  if (error) throw authenticationError(error, 'password-reset')
}

export async function updatePassword(password: string) {
  if (!client) throw new Error('השירות אינו זמין כרגע.')
  const { data, error } = await client.auth.updateUser({ password })
  if (error) throw localizedBackendError(error, 'שמירת הסיסמה נכשלה')
  return data.user
}

export async function updateCurrentUserName(fullName: string) {
  if (!client) throw new Error('השירות אינו זמין כרגע.')
  const name = fullName.trim()
  if (!name) throw new Error('יש להזין שם מלא.')
  const { data, error } = await client.auth.updateUser({
    data: { full_name: name },
  })
  if (error) throw localizedBackendError(error, 'שמירת השם נכשלה')
  return data.user
}

export async function signOut() {
  clearMailboxes()
  if (client) {
    const { error } = await client.auth.signOut()
    if (error) throw localizedBackendError(error, 'היציאה נכשלה. נסו שוב.')
  }
}

export async function getAccessToken() {
  if (!client) return ''
  const { data, error } = await client.auth.getSession()
  if (error) throw error
  return data.session?.access_token || ''
}

export async function listOrganizationMembers(orgId: string): Promise<OrganizationMember[]> {
  if (!client || orgId === 'local') return []
  const { data, error } = await client.rpc('list_org_members', { target_org: orgId })
  if (error) throw localizedBackendError(error, 'טעינת המשתמשים נכשלה')
  return (data || []).map((row: Record<string, unknown>) => ({
    userId: String(row.user_id || ''),
    email: String(row.email || ''),
    displayName: String(row.display_name || row.email || ''),
    role: String(row.role || 'viewer'),
    permissions: row.permissions && typeof row.permissions === 'object' ? row.permissions as StoredPermissions : null,
    createdAt: row.created_at ? String(row.created_at) : undefined,
  }))
}

export async function setOrganizationMemberRole(orgId: string, email: string, role: string) {
  if (!client || orgId === 'local') throw new Error('ניהול המשתמשים אינו זמין כרגע.')
  const { error } = await client.rpc('set_org_member_role', { target_org: orgId, target_email: email, target_role: role })
  if (error) throw localizedBackendError(error, 'עדכון תפקיד המשתמש נכשל')
}

export async function setOrganizationMemberPermissions(orgId: string, userId: string, permissions: StoredPermissions | null) {
  if (!client || orgId === 'local') throw new Error('ניהול המשתמשים אינו זמין כרגע.')
  const { error } = await client.rpc('set_org_member_permissions', {
    target_org: orgId,
    target_user: userId,
    target_permissions: permissions,
  })
  if (error) throw localizedBackendError(error, 'עדכון הרשאות המשתמש נכשל')
}

export async function loadOrganizationWorkspace(userId: string): Promise<{ orgId: string; role: string; permissions: StoredPermissions | null; workspace: Workspace; version: number }> {
  if (!client) return { orgId: 'local', role: 'admin', permissions: null, workspace: loadLocalWorkspace(), version: 0 }
  let { data: membership, error: membershipError } = await client
    .from('memberships')
    .select('org_id, role, permissions')
    .eq('user_id', userId)
    .maybeSingle()
  if (membershipError) throw localizedBackendError(membershipError, 'טעינת החשבון נכשלה')

  if (!membership) {
    const { error: bootstrapError } = await client.rpc('bootstrap_first_admin')
    if (bootstrapError && !bootstrapError.message.includes('already')) throw localizedBackendError(bootstrapError, 'פתיחת החשבון נכשלה')
    const retry = await client.from('memberships').select('org_id, role, permissions').eq('user_id', userId).maybeSingle()
    if (retry.error) throw localizedBackendError(retry.error, 'טעינת החשבון נכשלה')
    membership = retry.data
  }
  if (!membership) throw new Error('החשבון עדיין לא נוסף למערכת. פנו למנהל.')

  const orgId = String(membership.org_id)
  const filteredState = await client.rpc('get_workspace_state', { target_org: orgId })
  let state = Array.isArray(filteredState.data) ? filteredState.data[0] : filteredState.data
  let stateError = filteredState.error

  const rpcMissing = stateError && (stateError.code === 'PGRST202' || (stateError.message.includes('get_workspace_state') && stateError.message.toLowerCase().includes('schema cache')))
  if (rpcMissing) {
    const direct = await client.from('workspace_state').select('data, version').eq('org_id', orgId).maybeSingle()
    state = direct.data
    stateError = direct.error
    if (stateError && (stateError.code === '42703' || stateError.code === 'PGRST204' || stateError.message.toLowerCase().includes('version'))) {
      const legacy = await client.from('workspace_state').select('data').eq('org_id', orgId).maybeSingle()
      state = legacy.data ? { ...legacy.data, version: 0 } : null
      stateError = legacy.error
    }
  }
  if (stateError) throw localizedBackendError(stateError, 'טעינת נתוני סביבת העבודה נכשלה')
  if (!state?.data) {
    const workspace = cloneWorkspace()
    const { error } = await client.from('workspace_state').upsert({ org_id: orgId, data: workspace, updated_by: userId }, { onConflict: 'org_id' })
    if (error) throw localizedBackendError(error, 'שמירת סביבת העבודה נכשלה')
    saveLocalWorkspace(workspace)
    return { orgId, role: String(membership.role), permissions: membership.permissions as StoredPermissions | null, workspace, version: 0 }
  }

  const workspace = hydrateWorkspace(state.data as Workspace)
  workspace.checklistTemplates = (workspace.checklistTemplates || []).filter((template) => template.id !== 'tpl-supervision')
  if (workspace.settings.defaultInspector === 'אודי מאיר') workspace.settings.defaultInspector = ''
  saveLocalWorkspace(workspace)
  return { orgId, role: String(membership.role), permissions: membership.permissions as StoredPermissions | null, workspace, version: Number(state.version || 0) }
}

export async function saveOrganizationWorkspace(orgId: string, userId: string, workspace: Workspace, expectedVersion: number) {
  saveLocalWorkspace(workspace)
  if (!client || orgId === 'local') return { version: expectedVersion + 1 }
  const { data, error } = await client.rpc('save_workspace_state', {
    target_org: orgId,
    next_data: workspace,
    expected_version: expectedVersion,
  })
  if (error) {
    if (error.message.includes('WORKSPACE_VERSION_CONFLICT')) {
      const conflict = new Error('הנתונים עודכנו על ידי משתמש אחר. רעננו את המסך ונסו שוב.')
      conflict.name = 'WorkspaceConflictError'
      throw conflict
    }
    const rpcMissing = error.code === 'PGRST202' || (error.message.includes('save_workspace_state') && error.message.toLowerCase().includes('schema cache'))
    if (rpcMissing) throw new Error('שמירה בטוחה דורשת את מיגרציות מסד הנתונים העדכניות. השינויים טרם נשמרו.')
    throw localizedBackendError(error, 'שמירת הנתונים נכשלה')
  }
  const version = Number(data)
  if (!Number.isSafeInteger(version) || version <= expectedVersion) throw new Error('השרת לא אישר את גרסת השמירה. השינויים טרם נשמרו.')
  return { version }
}

export async function readWorkspaceState(orgId: string) {
  if (!client || orgId === 'local') return null
  const { data, error } = await client.rpc('get_workspace_state', { target_org: orgId })
  if (error) throw localizedBackendError(error, 'רענון הנתונים נכשל')
  const row = Array.isArray(data) ? data[0] : data
  return row?.data ? { workspace: hydrateWorkspace(row.data), version: Number(row.version || 0) } : null
}

export async function updateExternalTaskStatus(orgId: string, taskId: string, status: string, expectedStatus: string) {
  if (!client || orgId === 'local') throw new Error('עדכון משימות חיצוניות דורש חיבור לשרת.')
  const { error } = await client.rpc('set_assigned_task_status', {
    target_org: orgId, target_task: taskId, next_status: status, expected_status: expectedStatus,
  })
  if (error) throw localizedBackendError(error, 'עדכון סטטוס המשימה נכשל. נסו שוב.')
}

export interface ReportSnapshot { id: string; captured_by: string; captured_at: string; workspace_version: number; snapshot: { report: InspectionReport; projectName: string; organizationName: string } }
export async function listReportSnapshots(orgId: string, reportId: string): Promise<Omit<ReportSnapshot, 'snapshot'>[]> {
  if (!client || orgId === 'local') return []
  const { data, error } = await client.from('report_snapshots').select('id,captured_by,captured_at,workspace_version').eq('org_id', orgId).eq('report_id', reportId).order('captured_at', { ascending: false }).limit(50)
  if (error) throw localizedBackendError(error, 'טעינת היסטוריית הדוח נכשלה')
  return data as ReportSnapshot[]
}
export async function readReportSnapshot(orgId: string, snapshotId: string): Promise<ReportSnapshot> {
  if (!client || orgId === 'local') throw new Error('צפייה בגרסת דוח דורשת חיבור לשרת.')
  const { data, error } = await client.from('report_snapshots').select('id,captured_by,captured_at,workspace_version,snapshot').eq('org_id', orgId).eq('id', snapshotId).single()
  if (error || !data) throw localizedBackendError(error, 'טעינת גרסת הדוח נכשלה')
  return data as ReportSnapshot
}
export async function captureReportSnapshot(orgId: string, reportId: string) {
  if (!client || orgId === 'local') throw new Error('שמירת גרסת דוח דורשת חיבור לשרת.')
  const { error } = await client.rpc('capture_report_snapshot', { target_org: orgId, target_report: reportId })
  if (error) throw localizedBackendError(error, 'שמירת גרסת הדוח נכשלה')
}

export function subscribeWorkspace(orgId: string, onWorkspace: (workspace: Workspace, version: number) => void): RealtimeChannel | null {
  if (!client || orgId === 'local') return null
  return client.channel(`workspace:${orgId}`)
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'workspace_state', filter: `org_id=eq.${orgId}` }, () => {
      // Always read the permission-filtered RPC rather than a raw realtime row.
      void readWorkspaceState(orgId).then((row) => { if (row) onWorkspace(row.workspace, row.version) }).catch(() => undefined)
    })
    .subscribe()
}

export async function uploadFile(orgId: string, projectId: string, file: File) {
  if (!client || orgId === 'local') return { url: await fileToDataUrl(file), path: '' }
  const safeName = storageObjectName(file.name)
  const path = `${orgId}/${projectId || 'general'}/${Date.now()}-${safeName}`
  const { error } = await client.storage.from('crm-files').upload(path, file, { upsert: false })
  if (error) throw localizedBackendError(error, 'העלאת הקובץ נכשלה')
  const { data, error: signedError } = await client.storage.from('crm-files').createSignedUrl(path, 60 * 60 * 24 * 7)
  if (signedError) throw localizedBackendError(signedError, 'יצירת קישור מאובטח לקובץ נכשלה')
  return { url: data.signedUrl, path }
}

export async function refreshSignedUrl(path: string) {
  if (!client || !path) return ''
  const { data, error } = await client.storage.from('crm-files').createSignedUrl(path, 60 * 60)
  if (isMissingStorageFile(error)) throw new MissingStorageFileError()
  if (error) throw localizedBackendError(error, 'רענון הקישור לקובץ נכשל')
  return data.signedUrl
}

export function loadLocalWorkspace(): Workspace {
  try {
    const raw = localStorage.getItem('rameng-workspace')
    return raw ? hydrateWorkspace(JSON.parse(raw)) : cloneWorkspace()
  } catch {
    return cloneWorkspace()
  }
}

export function saveLocalWorkspace(workspace: Workspace) {
  // A full or unavailable browser cache must not block saving to the server.
  try { localStorage.setItem('rameng-workspace', JSON.stringify(workspace)) } catch { /* Best-effort cache. */ }
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

export async function setProjectCollaborator(orgId: string, projectId: string, userId: string, allow: boolean) {
  if (!client || orgId === 'local') throw new Error('ניהול משתתפים דורש חיבור לשרת')
  const { error } = await client.rpc('set_project_collaborator', { target_org: orgId, target_project: projectId, target_user: userId, allow_access: allow })
  if (error) throw localizedBackendError(error, 'עדכון גישת המשתתף נכשל')
}
export async function listProjectCollaborators(orgId: string) {
  if (!client || orgId === 'local') return []
  const { data, error } = await client.from('project_collaborators').select('project_id,user_id').eq('org_id', orgId)
  if (error) throw localizedBackendError(error, 'טעינת משתתפי הפרויקט נכשלה')
  return (data || []) as { project_id: string; user_id: string }[]
}
export async function taskNotifications(userId: string) {
  if (!client) return []
  const { data, error } = await client.from('task_notifications').select('id,task_id,project_id,title,read_at').eq('user_id',userId).order('created_at', { ascending: false }).limit(30)
  if (error) throw localizedBackendError(error, 'טעינת התראות משימות נכשלה')
  return (data || []) as { id: string; task_id: string; project_id: string; title: string; read_at: string | null }[]
}
export async function readTaskNotification(id: string) {
  if (!client) return
  const { error } = await client.rpc('read_task_notification', { notification_id: id })
  if (error) throw localizedBackendError(error, 'עדכון ההתראה נכשל')
}
