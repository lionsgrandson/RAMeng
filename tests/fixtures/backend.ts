import { cloneWorkspace } from '/src/seed'
import { MissingStorageFileError } from '/src/lib/storageErrors'
const params = new URLSearchParams(location.search)
const role = params.get('qaRole') || 'developer'
const taskCount = params.has('qaTasks') ? Math.min(500, Math.max(0, Number(params.get('qaTasks')) || 0)) : null
const contactCount = params.has('qaContacts') ? Math.min(500, Math.max(0, Number(params.get('qaContacts')) || 0)) : null
const key = `rameng-qa-${role}${taskCount === null ? '' : `-tasks-${taskCount}`}${contactCount === null ? '' : `-contacts-${contactCount}`}${params.has('qaDesign') ? '-design' : ''}`
const versionKey = `${key}-version`
let authListener: ((event: string, session: unknown) => void) | undefined
let failedSave = false
const user = { id: role === 'external' ? 'qa-external' : 'qa-user', email: role === 'external' ? 'external@example.test' : 'qa@example.test', user_metadata: { full_name: role === 'external' ? 'משתתף חיצוני לבדיקה' : 'בודק QA' } }
export const configureBackend = () => undefined
export const getRuntime = () => ({ apiBase: '' })
export const getBackend = () => ({ auth: { getUser: async () => ({ data: { user } }), onAuthStateChange: (listener: typeof authListener) => { authListener = listener; return { data: { subscription: { unsubscribe() {} } } } } }, removeChannel() {}, from: () => { const query: any = { data: [], error: null }; for (const method of ['select','eq','in','order','limit']) query[method] = () => query; query.maybeSingle = async () => ({ data: { org_id: 'qa-org' } }); return query }, rpc: async () => ({ data: [{ data: JSON.parse(localStorage.getItem(key) || '{}') }] }) })
export const getCurrentUser = async () => user
export const getAccessToken = async () => ''
export const signIn = async () => user
export const signOut = async () => authListener?.('SIGNED_OUT', null)
export const requestPasswordReset = async () => undefined
export const updatePassword = async () => user
export const updateCurrentUserName = async (name: string) => ({ ...user, user_metadata: { full_name: name } })
export const listOrganizationMembers = async () => [{ userId: user.id, displayName: user.user_metadata.full_name, email: user.email, role }, ...JSON.parse(localStorage.getItem('qa-members') || '[]')]
export const setOrganizationMemberRole = async () => undefined
export const setOrganizationMemberPermissions = async (_org: string, userId: string, permissions: unknown) => {
  const members = JSON.parse(localStorage.getItem('qa-members') || '[]')
  localStorage.setItem('qa-members', JSON.stringify(members.map((member: any) => member.userId === userId ? { ...member, permissions } : member)))
}
export const taskNotifications = async () => []
export const readTaskNotification = async () => undefined
export const listProjectCollaborators = async () => JSON.parse(localStorage.getItem('qa-project-grants') || '[]')
export const setProjectCollaborator = async (_org: string, projectId: string, userId: string, allow: boolean) => { const current = await listProjectCollaborators(); const next = current.filter((grant: any) => grant.project_id !== projectId || grant.user_id !== userId); if (allow) next.push({ project_id: projectId, user_id: userId }); localStorage.setItem('qa-project-grants', JSON.stringify(next)) }
export const subscribeWorkspace = () => null
export async function loadOrganizationWorkspace() {
  const cached = JSON.parse(localStorage.getItem(key) || 'null')
  const workspace = { ...cloneWorkspace(), ...(cached || {}) }
  if (!cached && !workspace.contacts.length) workspace.contacts = [{ id: 'qa-client', name: 'לקוח בדיקה', email: 'client@example.test', status: 'פעיל', tags: [], createdAt: '2026-10-04T09:00:00Z' }]
  if (!cached && contactCount !== null) workspace.contacts = Array.from({ length: contactCount }, (_, index) => ({ id: index === 0 ? 'qa-client' : `qa-client-${index}`, name: `איש קשר ${index + 1} — English / עברית`, email: `contact-${index + 1}@example.test`, company: 'חברה לבדיקה / QA', phone: '02-1234567', status: 'פעיל', tags: [], createdAt: '2026-10-04T09:00:00Z' }))
  if (!cached && !workspace.projects.length) workspace.projects = [{ id: 'qa-project', name: 'פרויקט בדיקה', address: 'רחוב בדיקה 10, ירושלים', clientIds: ['qa-client'], status: 'בביצוע', progress: 20, createdAt: '2026-10-04T09:00:00Z' }]
  if (!cached && !workspace.tasks.length) workspace.tasks = [{ id: 'qa-task', title: 'משימת בדיקה', projectId: 'qa-project', status: 'דורש מעקב', priority: 'דחופה', custom: {}, order: 1, createdAt: '2026-10-04T09:00:00Z' }]
  if (!cached && taskCount !== null) workspace.tasks = Array.from({ length: taskCount }, (_, index) => ({ id: `qa-stress-${index}`, title: `משימת בדיקה ${index + 1} — Hebrew / English`, projectId: 'qa-project', status: index % 5 === 0 ? 'בוצע' : 'טרם התחיל', priority: 'רגילה', order: index + 1, createdAt: '2026-10-04T09:00:00Z', ...(index % 5 === 0 ? { completedAt: '2026-10-05T09:00:00Z' } : {}) }))
  if (!cached && !workspace.files.length) workspace.files = [{ id: 'qa-file', projectId: 'qa-project', name: 'QA-attachment.txt', url: 'data:text/plain;base64,UkFNIENSTSBkaXNwb3NhYmxlIGF0dGFjaG1lbnQ=', type: 'text/plain', size: 29, version: 1, uploadedAt: '2026-10-05T09:00:00Z' }]
  if (!cached && !workspace.reports.length) workspace.reports = [{ id: 'qa-report', projectId: 'qa-project', title: 'דוח בדיקה', siteAddress: 'רחוב בדיקה 10, ירושלים', inspectionDate: '2026-10-04', updatedAt: '2026-10-04T09:00:00Z', inspector: 'בודק QA', layout: 'table', sections: [{ id: 'qa-section', title: 'בנייה', items: [{ id: 'qa-item', description: 'סעיף בדיקה', status: 'פתוח', treatment: '', photos: [] }] }] }]
  if (!cached && params.has('qaDesign')) {
    const day = (offset: number) => new Date(Date.now() + offset * 86400000).toISOString().slice(0,10)
    workspace.projects = Array.from({length:30},(_,i) => ({id:i === 0 ? 'qa-project' : `design-project-${i}`,name:['מגדלי הכרמל','בית הדר','שדרות האור','מרכז העמק'][i%4]+` · ${i+1}`,address:`רחוב הבנאים ${i+1}, חיפה`,clientIds:['qa-client'],status:i%4===0?'בתכנון':'בביצוע',progress:0,targetDate:day(i+7),createdAt:new Date().toISOString()}))
    workspace.tasks = Array.from({length:120},(_,i) => ({id:`design-task-${i}`,projectId:workspace.projects[i%30].id,title:['בדיקת תכנית קונסטרוקציה','אישור חשבון קבלן','מעקב השלמת איטום','תיאום יועצים לפגישה'][i%4],status:i%7===0?'בוצע':i%3===0?'דורש מעקב':'טרם התחיל',priority:i%6===0?'דחופה':'רגילה',dueDate:i%9===0?undefined:day(i%10-4),followUpDate:i%3===0?day(-1):undefined,custom:{},order:i,createdAt:new Date().toISOString()}))
    workspace.events = Array.from({length:5},(_,i) => ({id:`design-event-${i}`,projectId:workspace.projects[i].id,title:['ישיבת תיאום יועצים','ביקור פיקוח באתר'][i%2],start:new Date(Date.now()+(i+1)*3600000).toISOString()}))
  }
  if (role === 'external') {
    if (!cached) workspace.tasks = [{ id: 'qa-assigned', title: 'משימה חיצונית לבדיקה', projectId: 'qa-project', assigneeId: 'qa-external', status: 'בטיפול', priority: 'רגילה', custom: {}, order: 1, createdAt: '2026-10-12T09:00:00Z' }]
    workspace.tasks = workspace.tasks.filter(task => task.assigneeId === 'qa-external')
    workspace.projects = workspace.projects.filter(project => workspace.tasks.some(task => task.projectId === project.id))
    workspace.contacts = []; workspace.files = []; workspace.events = []; workspace.reports = []; workspace.quotes = []; workspace.deals = []; workspace.audit = []
  }
  const permissions = role === 'status' ? { tasks: { status: true }, reports: { status: true } } : role === 'restricted' ? { contacts: { view: false }, projects: { view: false }, finance: { view: false } } : null
  return { orgId: 'qa', role: ['status', 'restricted'].includes(role) ? 'viewer' : role, permissions, workspace, version: Number(localStorage.getItem(versionKey) || 0) }
}
export async function saveOrganizationWorkspace(_org: string, _user: string, workspace: unknown, version: number) {
  await new Promise((resolve) => setTimeout(resolve, 150))
  if (params.get('qaSave') === 'error' && !failedSave) { failedSave = true; throw new Error('QA save failure') }
  if (params.get('qaSave') === 'conflict') throw Object.assign(new Error('QA conflict'), { name: 'WorkspaceConflictError' })
  if (Number(localStorage.getItem(versionKey) || 0) !== version) throw Object.assign(new Error('QA concurrent change'), { name: 'WorkspaceConflictError' })
  localStorage.setItem(key, JSON.stringify(workspace))
  localStorage.setItem(versionKey, String(version + 1))
  return { version: version + 1 }
}
export async function uploadFile(_org: string, _project: string, file: File) {
  if (params.get('qaUpload') === 'error') throw new Error('העלאת התמונה נכשלה. נסו שוב.')
  const url = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = reject; reader.readAsDataURL(file) })
  return { url, path: '' }
}
export const refreshSignedUrl = async (path: string) => { if (path === 'qa-missing-source') throw new MissingStorageFileError(); return '' }

export const readWorkspaceState = async () => { const raw = localStorage.getItem(key); return raw ? { workspace: JSON.parse(raw), version: Number(localStorage.getItem(versionKey) || 0) } : null }

export async function updateExternalTaskStatus(_org: string, taskId: string, status: string, expectedStatus: string) {
  if (params.get('qaExternalSave') === 'error' && !failedSave) { failedSave = true; throw new Error('עדכון סטטוס המשימה נכשל. נסו שוב.') }
  const {workspace} = await loadOrganizationWorkspace()
  const task = workspace.tasks.find(task => task.id === taskId && task.assigneeId === user.id)
  if (!task) throw new Error('אין גישה למשימה')
  if (task.status !== expectedStatus && task.status !== status) throw new Error('סטטוס המשימה עודכן בינתיים')
  task.status = status
  if (status === 'בוצע') { task.completedAt = new Date().toISOString(); task.completedBy = user.id }
  localStorage.setItem(key, JSON.stringify(workspace))
  localStorage.setItem(versionKey, String(Number(localStorage.getItem(versionKey) || 0) + 1))
}

export const listReportSnapshots = async (_org: string, reportId: string) => JSON.parse(localStorage.getItem(`qa-report-snapshots-${reportId}`) || '[]')
export async function captureReportSnapshot(_org: string, reportId: string) {
  const {workspace,version}=await loadOrganizationWorkspace()
  const rows=await listReportSnapshots(_org,reportId)
  if (rows.some((row: any) => row.workspace_version===version)) return
  const report=workspace.reports.find(report => report.id===reportId)
  rows.unshift({id:`qa-snapshot-${rows.length+1}`,captured_by:'qa-user',captured_at:new Date().toISOString(),workspace_version:version,snapshot:{report:JSON.parse(JSON.stringify(report)),projectName:'פרויקט בדיקה',organizationName:'RAM QA'}})
  localStorage.setItem(`qa-report-snapshots-${reportId}`,JSON.stringify(rows))
}

export async function readReportSnapshot(_org: string, id: string) {
  return Object.keys(localStorage).filter(key => key.startsWith('qa-report-snapshots-')).flatMap(key => JSON.parse(localStorage.getItem(key) || '[]')).find(row => row.id===id)
}

export async function listBusinessOptions(_org: string) { return JSON.parse(localStorage.getItem('qa-business-options') || '[]') }
export async function createBusinessOption(_org: string, family: string, raw: string) {
  if (params.get('qaOptionSave') === 'error' && !localStorage.getItem('qa-option-failed')) { localStorage.setItem('qa-option-failed','1'); throw new Error('QA option save failure') }
  const value = raw.normalize('NFC').trim().replace(/\s+/g, ' ')
  const rows = await listBusinessOptions(_org)
  const existing = rows.find((row: any) => row.family === family && row.value.toLowerCase() === value.toLowerCase())
  if (existing) return existing.value
  localStorage.setItem('qa-business-options', JSON.stringify([...rows, {family, value}]))
  return value
}
