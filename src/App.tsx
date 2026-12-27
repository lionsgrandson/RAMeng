import { confirmTitleEdits, readTitleEdits, recordTitleEdits, storeTitleEdits, type TitleEdit } from './lib/taskTitleRecovery'
import { taskSaveErrorMessage } from './lib/taskSaveError'
import BoundedSelect from './components/BoundedSelect'
import {useUnreadMail} from './lib/useUnreadMail'
import BusinessSelect, { BusinessOptionsProvider } from './components/BusinessSelect'
import { flushPendingReports, reportClientError, setErrorReportingContext } from './lib/errorReporting'
import ExternalTaskPage from './components/ExternalTaskPage'
import { DisplayContext, useDisplayPreferences } from './components/DisplaySettings'
import { normalizeWorkspaceCategories } from './lib/contactCategories'
import ProjectMail from './components/ProjectMail'
import { lockPageScroll } from './lib/scrollLock'
import DriveAutoSync from './components/DriveAutoSync'
import TaskCalendarSync from './components/TaskCalendarSync'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { User } from '@supabase/supabase-js'
import { Mail, AudioLines, BarChart3, Bell, Bot, CalendarDays, ChevronDown, ContactRound, FileInput, FileText, FolderKanban, LayoutDashboard, ListChecks, LogOut, Menu, ReceiptText, Search, Settings, UsersRound, X } from 'lucide-react'
import { SaveButton, WorkspaceSaveContext } from './components/WorkspaceSave'
import type { Task, Workspace } from './types'
import { cloneWorkspace } from './seed'
import { configureBackend, getBackend, getCurrentUser, loadOrganizationWorkspace, saveOrganizationWorkspace, signOut, subscribeWorkspace, readWorkspaceState } from './lib/backend'
import { loadRuntimeConfig, type RuntimeConfig } from './lib/runtime'
import { MyTaskNotifications } from './components/TaskNotifications'
import { integrationsApi } from './lib/api'
import { canMutateArea, hasAnyWritePermission, normalizePermissions, permissionAreas, workspaceMutationError, type PermissionArea, type PermissionMatrix, type StoredPermissions } from './lib/permissions'
import { LoginScreen, SetPasswordScreen, SetupScreen } from './components/AuthSetup'
import { Dashboard, ImportCenter } from './components/CorePages'
import ClientsCenter from './components/ClientCenter'
import { CalendarPage, FilesPage } from './components/CalendarFiles'
import { ProjectsPage, ProjectWorkspace } from './components/ProjectWorkspace'
import ReportsPage from './components/Reports'
import SettingsPage from './components/Settings'
import TaskBoard from './components/TaskBoard'
import UserManagement from './components/UserManagement'

type Page = 'inbox' | 'overview' | 'clients' | 'projects' | 'tasks' | 'calendar' | 'files' | 'reports' | 'reports-projects' | 'reports-finance' | 'ai' | 'transcription' | 'team' | 'imports' | 'settings'

const pageInfo: Record<Page, string> = {
  inbox: 'תיבת דואר נכנס',
  overview: 'לוח בקרה',
  clients: 'כל הלקוחות',
  projects: 'כל הפרויקטים',
  tasks: 'כל המשימות',
  calendar: 'יומן',
  files: 'כל הקבצים',
  reports: 'דוחות',
  'reports-projects': 'דוחות לפרויקטים',
  'reports-finance': 'דוחות פיננסיים',
  ai: 'סוכן AI',
  transcription: 'תמלול',
  team: 'משתמשים',
  imports: 'ייבוא',
  settings: 'הגדרות',
}

const navItems: { id: Page; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'overview', label: 'לוח בקרה', icon: LayoutDashboard },
  { id: 'clients', label: 'לקוחות', icon: ContactRound },
  { id: 'projects', label: 'פרויקטים', icon: FolderKanban },
  { id: 'tasks', label: 'משימות', icon: ListChecks },
  { id: 'inbox', label: 'תיבת דואר נכנס', icon: Mail },
  { id: 'calendar', label: 'יומן', icon: CalendarDays },
  { id: 'files', label: 'קבצים', icon: FileText },
  { id: 'reports', label: 'דוחות', icon: BarChart3 },
  { id: 'ai', label: 'סוכן AI', icon: Bot },
  { id: 'transcription', label: 'תמלול', icon: AudioLines },
  { id: 'team', label: 'משתמשים', icon: UsersRound },
  { id: 'imports', label: 'ייבוא', icon: FileInput },
  { id: 'settings', label: 'הגדרות', icon: Settings },
]

const reportSubItems: { id: Page; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'reports-projects', label: 'דוחות לפרויקטים', icon: FolderKanban },
  { id: 'reports-finance', label: 'דוחות פיננסיים', icon: ReceiptText },
]
const routePages = new Set<Page>([...navItems.map((item) => item.id), ...reportSubItems.map((item) => item.id)])

type ProjectTab = 'summary' | 'tasks' | 'mail' | 'calendar' | 'drive' | 'reports' | 'files' | 'contacts' | 'categories' | 'meetings'
type AppRoute = { page: Page; projectId?: string; clientId?: string; taskId?: string; reportId?: string; reportItemId?: string; tab?: ProjectTab; attention?: boolean }
const projectTabs: ProjectTab[] = ['summary', 'tasks', 'mail', 'calendar', 'drive', 'reports', 'files', 'contacts', 'categories', 'meetings']
const readAppRoute = (): AppRoute | null => {
  if (!window.location.hash.startsWith('#app?')) return null
  const params = new URLSearchParams(window.location.hash.slice(5))
  const page = params.get('page') as Page
  if (!routePages.has(page)) return null
  const tab = params.get('tab') as ProjectTab
  return {
    page,
    projectId: page === 'projects' ? params.get('project') || undefined : undefined,
    clientId: page === 'clients' ? params.get('client') || undefined : undefined,
    taskId: page === 'tasks' ? params.get('task') || undefined : undefined,
    reportId: page === 'reports' ? params.get('report') || undefined : undefined,
    reportItemId: page === 'reports' ? params.get('item') || undefined : undefined,
    tab: projectTabs.includes(tab) ? tab : 'summary',
    attention: page === 'tasks' && params.get('attention') === '1',
  }
}
const writeAppRoute = (route: AppRoute) => {
  const params = new URLSearchParams({ page: route.page })
  if (route.projectId) params.set('project', route.projectId)
  if (route.clientId) params.set('client', route.clientId)
  if (route.taskId) params.set('task', route.taskId)
  if (route.reportId) params.set('report', route.reportId)
  if (route.reportItemId) params.set('item', route.reportItemId)
  if (route.projectId && route.tab && route.tab !== 'summary') params.set('tab', route.tab)
  if (route.attention) params.set('attention', '1')
  const next = `${window.location.pathname}${window.location.search}#app?${params}`
  if (`${window.location.pathname}${window.location.search}${window.location.hash}` !== next) window.history.pushState({}, '', next)
}

const roleLabel = (role: string, isDeveloper: boolean) => {
  if (isDeveloper || role === 'developer') return 'מפתח'
  if (role === 'admin' || role === 'manager') return 'מנהל'
  if (role === 'external') return 'משתתף חיצוני'
  if (role === 'assistant') return 'עוזר/ת'
  if (role === 'inspector') return 'מפקח/ת'
  if (role === 'engineer') return 'מהנדס/ת'
  if (role === 'viewer' || role === 'reviewer') return 'סוקר/ת'
  return role
}

const userDisplayName = (user: User) => String(user.user_metadata?.full_name || user.user_metadata?.name || user.email || 'משתמש').trim()

const invitedFromUrl = () => {
  const params = new URLSearchParams(window.location.search)
  return params.get('invite') === '1' || window.location.hash.includes('type=invite')
}

const pagePermissionArea: Partial<Record<Page, PermissionArea>> = {
  inbox: 'communication',
  clients: 'contacts',
  projects: 'projects',
  tasks: 'tasks',
  calendar: 'calendar',
  files: 'files',
  reports: 'reports',
  'reports-projects': 'reports',
  'reports-finance': 'finance',
  ai: 'communication',
  transcription: 'communication',
  imports: 'imports',
  settings: 'settings',
}

const changedEntity = (before: unknown, after: unknown) => {
  if (!Array.isArray(before) || !Array.isArray(after)) return undefined
  const beforeById = new Map(before.filter((item) => item && typeof item === 'object' && 'id' in item).map((item) => [String((item as { id: unknown }).id), item]))
  const afterById = new Map(after.filter((item) => item && typeof item === 'object' && 'id' in item).map((item) => [String((item as { id: unknown }).id), item]))
  const ids = new Set([...beforeById.keys(), ...afterById.keys()])
  const changed = [...ids].filter((id) => JSON.stringify(beforeById.get(id)) !== JSON.stringify(afterById.get(id)))
  return changed.length === 1 ? changed[0] : undefined
}

const appendAutomaticAudit = (current: Workspace, next: Workspace, actor: string): Workspace => {
  if (next.audit !== current.audit) return next
  const sections: [keyof Workspace, string][] = [
    ['contacts', 'לקוחות'], ['deals', 'עסקאות'], ['projects', 'פרויקטים'], ['tasks', 'משימות'],
    ['events', 'יומן'], ['files', 'קבצים'], ['quotes', 'כספים'], ['team', 'צוות'],
    ['taskColumns', 'עמודות משימות'], ['taskStatuses', 'סטטוסים'], ['checklistTemplates', 'תבניות'],
    ['reports', 'דוחות'], ['reportTemplates', 'תבניות דוח'], ['clientNotes', 'תקשורת'], ['settings', 'הגדרות'],
  ]
  const changed = sections.filter(([key]) => JSON.stringify(current[key]) !== JSON.stringify(next[key]))
  if (!changed.length) return next
  const entries = changed.map(([key, label]) => ({
    id: `audit-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    at: new Date().toISOString(),
    actor,
    action: `עדכון ${label}`,
    entity: label,
    entityId: changedEntity(current[key], next[key]),
  }))
  return { ...next, audit: [...entries, ...(current.audit || [])].slice(0, 1000) }
}

export default function App() {
  const [runtime, setRuntime] = useState<RuntimeConfig | null>(null)
  const [startupError, setStartupError] = useState('')
  const [user, setUser] = useState<User | null | undefined>(undefined)
  const [workspace, setWorkspace] = useState<Workspace>(cloneWorkspace())
  const [orgId, setOrgId] = useState('local')
  const [role, setRole] = useState('')
  const [customPermissions, setCustomPermissions] = useState<StoredPermissions | null>(null)
  const [permissionNotice, setPermissionNotice] = useState('')
  const [isDeveloper, setIsDeveloper] = useState(false)
  const [developerResolved, setDeveloperResolved] = useState(false)
  const [inviteMode, setInviteMode] = useState(invitedFromUrl)
  const [loaded, setLoaded] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [page, setPage] = useState<Page>('overview')
  const [selectedProject, setSelectedProject] = useState<string | null>(null)
  const [projectTab, setProjectTab] = useState<ProjectTab>('summary')
  const [selectedClient, setSelectedClient] = useState<string | null>(null)
  const [mailTask, setMailTask] = useState<Task | null>(null)
  const [selectedTask, setSelectedTask] = useState<string | null>(null)
  const [taskOpenRequest, setTaskOpenRequest] = useState(0)
  const [selectedReport, setSelectedReport] = useState<string | null>(null)
  const [selectedReportItem, setSelectedReportItem] = useState<string | null>(null)
  const [attentionMode, setAttentionMode] = useState(false)
  const [createIntent, setCreateIntent] = useState<Page | null>(null)
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [saveErrorMessage, setSaveErrorMessage] = useState('')
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error' | 'conflict'>('idle')
  const [titleConflicts, setTitleConflicts] = useState<TitleEdit[]>([])
  const loadedTitleScopeRef = useRef('')
  const recoveredTitleScopeRef = useRef('')
  const titleScope = orgId && user?.id ? 'rameng-title-edit-v1:' + JSON.stringify([user.id, orgId]) : ''
  const [saveAttempt, setSaveAttempt] = useState(0)
  const displayPreferences = useDisplayPreferences(user?.id)
  const immediateSaveRef = useRef(false)
  const workspaceVersionRef = useRef(0)
  const localRevisionRef = useRef(0)
  const dirtyRef = useRef(false)
  const pendingSaveSnapshotRef = useRef('')
  const lastSavedSnapshotRef = useRef('')
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve())

  const applyRoute = (route: AppRoute, record = true) => {
    setPage(route.page)
    setSelectedProject(route.projectId || null)
    setProjectTab(route.tab || 'summary')
    setSelectedClient(route.clientId || null)
    setSelectedTask(route.taskId || null)
    setSelectedReport(route.reportId || null)
    setSelectedReportItem(route.reportItemId || null)
    setAttentionMode(Boolean(route.attention))
    setCreateIntent(null)
    setSidebarOpen(false)
    if (record) writeAppRoute(route)
  }

  useEffect(() => {
    const restore = () => applyRoute(readAppRoute() || { page: 'overview' }, false)
    restore()
    window.addEventListener('popstate', restore)
    window.addEventListener('hashchange', restore)
    return () => { window.removeEventListener('popstate', restore); window.removeEventListener('hashchange', restore) }
  }, [])

  useEffect(() => {
    let active = true
    let unsubscribeAuth: (() => void) | undefined
    let authRevision = 0

    void loadRuntimeConfig().then((config) => {
      if (!active) return

      configureBackend(config)
      setRuntime(config)

      if (!config.configured) {
        setUser(null)
        return
      }

      const revision = authRevision
      void getCurrentUser().then((currentUser) => {
        if (active && revision === authRevision) setUser(currentUser)
      }).catch((error: unknown) => {
        if (active && revision === authRevision) setStartupError(error instanceof Error ? error.message : 'לא ניתן לבדוק את ההתחברות. נסו שוב.')
      })

      const backend = getBackend()
      if (backend) {
        const { data } = backend.auth.onAuthStateChange((_event, session) => {
          authRevision++
          if (active) { setUser(session?.user || null); setStartupError('') }
        })
        unsubscribeAuth = () => data.subscription.unsubscribe()
      }
    }).catch((error: unknown) => {
      if (active) setStartupError(error instanceof Error ? error.message : 'לא ניתן לטעון את הגדרות ההתחברות.')
    })

    return () => {
      active = false
      unsubscribeAuth?.()
    }
  }, [])

  useEffect(() => {
    setDeveloperResolved(false)
    if (role === 'developer') { setIsDeveloper(true); setDeveloperResolved(true); return }
    if (!user || !runtime) { setIsDeveloper(false); return }
    const email = String(user.email || '').toLowerCase()
    if ((runtime.developerEmails || []).includes(email)) {
      setIsDeveloper(true)
      setDeveloperResolved(true)
      return
    }
    let active = true
    void integrationsApi.authContext()
      .then((context) => { if (active) { setIsDeveloper(context.isDeveloper); setDeveloperResolved(true) } })
      .catch(() => { if (active) { setIsDeveloper(false); setDeveloperResolved(true) } })
    return () => { active = false }
  }, [user?.id, runtime, role])

  useEffect(() => {
    const brand = workspace.settings.brandColor || '#75927c'
    document.documentElement.style.setProperty('--brand', brand)
  }, [workspace.settings.brandColor])

  useEffect(() => {
    loadedTitleScopeRef.current = ''
    recoveredTitleScopeRef.current = ''
    setTitleConflicts([])
    if (!user) { setLoaded(false); setRole(''); setCustomPermissions(null); return }
    let active = true
    setLoadError('')
    void loadOrganizationWorkspace(user.id).then((result) => {
      if (!active) return
      loadedTitleScopeRef.current = 'rameng-title-edit-v1:' + JSON.stringify([user.id, result.orgId])
      setOrgId(result.orgId)
      setRole(result.role)
      setCustomPermissions(result.permissions)
      setWorkspace(result.workspace)
      workspaceVersionRef.current = result.version
      localRevisionRef.current = 0
      dirtyRef.current = false
      pendingSaveSnapshotRef.current = ''
      lastSavedSnapshotRef.current = JSON.stringify(result.workspace)
      setLoaded(true)
    }).catch((error) => { if (active) setLoadError(error instanceof Error ? error.message : 'טעינת הנתונים נכשלה') })
    return () => { active = false }
  }, [user?.id])

  setErrorReportingContext(orgId, page, user?.id)
  useEffect(() => {
    // Browser wallet extensions can reject promises inside the page even though
    // the CRM does not use them. Do not send false CRM incidents for extensions.
    const externalExtensionFailure = (message: string, source = '') => /MetaMask|(?:chrome|moz|safari-web)-extension:\/\//i.test(`${message} ${source}`)
    const onError = (event: ErrorEvent) => {
      if (!externalExtensionFailure(event.message, event.filename)) void reportClientError('browser-error', new Error(event.message))
    }
    const onPromise = (event: PromiseRejectionEvent) => {
      const failure = event.reason instanceof Error ? event.reason : new Error(String(event.reason || 'Unhandled promise error'))
      if (!externalExtensionFailure(failure.message, failure.stack || '')) void reportClientError('promise-error', failure)
    }
    const onBackend = (event: Event) => { void reportClientError('database-or-storage', Object.assign(new Error((event as CustomEvent).detail?.message || 'Backend error'), {diagnostic:(event as CustomEvent).detail?.diagnostic})) }
    window.addEventListener('error', onError); window.addEventListener('unhandledrejection', onPromise); window.addEventListener('rameng-backend-error', onBackend)
    return () => { window.removeEventListener('error', onError); window.removeEventListener('unhandledrejection', onPromise); window.removeEventListener('rameng-backend-error', onBackend) }
  }, [])
  useEffect(() => { if (loaded) void flushPendingReports(); const online = () => { void flushPendingReports() }; window.addEventListener('online', online); return () => window.removeEventListener('online', online) }, [orgId, user?.id, loaded])
  const canManageUsers = isDeveloper || role === 'developer' || role === 'admin' || role === 'manager'
  const permissions = useMemo(() => normalizePermissions(role, customPermissions, isDeveloper), [role, customPermissions, isDeveloper])
  const canViewAdminData = (isDeveloper || ['developer', 'admin', 'manager'].includes(role)) && permissionAreas.filter((area) => area !== 'connections' && area !== 'imports' && area !== 'settings').every((area) => permissions[area].view)
  const canEdit = hasAnyWritePermission(permissions) || canManageUsers || isDeveloper
  const canViewPage = (target: Page) => {
    if (target === 'ai' || target === 'transcription') return false
    if (target === 'overview') return true
    if (target === 'team') return canManageUsers
    if (target === 'settings') return true
    const area = pagePermissionArea[target]
    return area ? permissions[area].view : true
  }
  const visibleWorkspace = useMemo<Workspace>(() => ({
    ...workspace,
    contacts: permissions.contacts.view ? workspace.contacts : [],
    deals: permissions.contacts.view ? workspace.deals : [],
    projects: permissions.projects.view ? workspace.projects : [],
    tasks: permissions.tasks.view ? workspace.tasks : [],
    taskColumns: permissions.tasks.view ? workspace.taskColumns : [],
    taskStatuses: permissions.tasks.view ? workspace.taskStatuses : [],
    checklistTemplates: permissions.tasks.view ? workspace.checklistTemplates : [],
    events: permissions.calendar.view ? workspace.events : [],
    files: permissions.files.view ? workspace.files : [],
    reports: permissions.reports.view ? workspace.reports : [],
    reportTemplates: permissions.reports.view ? workspace.reportTemplates : [],
    quotes: permissions.finance.view ? workspace.quotes : [],
    clientNotes: permissions.communication.view ? workspace.clientNotes : [],
    audit: canViewAdminData ? workspace.audit : [],
  }), [workspace, permissions, canViewAdminData])
  // Evaluate mutations once; React may replay state updater functions.
  const editingWorkspaceRef = useRef(workspace)
  editingWorkspaceRef.current = workspace
  const editableSetWorkspace: typeof setWorkspace = (action) => {
    if (!canEdit) throw new Error('אין הרשאה לערוך נתונים')
    const current = editingWorkspaceRef.current
    {
      const requested = typeof action === 'function' ? action(current) : action
      const next = permissions.contacts.edit ? normalizeWorkspaceCategories(requested) : requested
      if (next === current || JSON.stringify(next) === JSON.stringify(current)) return
      const permissionError = workspaceMutationError(current, next, permissions, { canManageUsers, isDeveloper })
      if (permissionError) {
        window.setTimeout(() => setPermissionNotice(permissionError), 0)
        throw new Error(permissionError)
      }
      window.setTimeout(() => setPermissionNotice(''), 0)
      if (['projects', 'contacts', 'tasks', 'reports', 'files', 'events', 'quotes', 'clientNotes'].some((key) => (next[key as keyof Workspace] as unknown[]).length < (current[key as keyof Workspace] as unknown[]).length)) immediateSaveRef.current = true
      localRevisionRef.current += 1
      dirtyRef.current = true
      if (titleScope && loadedTitleScopeRef.current === titleScope && permissions.tasks.edit && current.tasks !== next.tasks) {
        const previous = new Map(current.tasks.map(task => [task.id, task.title]))
        if (next.tasks.some(task => previous.has(task.id) && previous.get(task.id) !== task.title)) {
          const saved = lastSavedSnapshotRef.current ? JSON.parse(lastSavedSnapshotRef.current) as Workspace : null
          const pending = pendingSaveSnapshotRef.current ? JSON.parse(pendingSaveSnapshotRef.current) as Workspace : null
          if (saved) recordTitleEdits(titleScope, current.tasks, next.tasks, saved.tasks, pending?.tasks || [])
        }
      }
      const updated = appendAutomaticAudit(current, next, user?.email || 'משתמש')
      editingWorkspaceRef.current = updated
      setWorkspace(updated)
    }
  }

  useEffect(() => {
    if (!loaded || !developerResolved || !titleScope || loadedTitleScopeRef.current !== titleScope ||
        recoveredTitleScopeRef.current === titleScope) return
    recoveredTitleScopeRef.current = titleScope
    if (!permissions.tasks.edit) { storeTitleEdits(titleScope, []); return }
    const titles = new Map(editingWorkspaceRef.current.tasks.map(task => [task.id, task.title]))
    const apply = new Map<string, string>()
    const conflicts: TitleEdit[] = []
    const edits = readTitleEdits(titleScope).filter(edit => {
      const actual = titles.get(edit.id)
      if (actual === undefined || actual === edit.next) return false
      if (actual === edit.base || actual === edit.inFlight) apply.set(edit.id, edit.next)
      else conflicts.push(edit)
      return true
    })
    storeTitleEdits(titleScope, edits)
    if (conflicts.length) setTitleConflicts(conflicts)
    if (apply.size) {
      immediateSaveRef.current = true
      try {
        editableSetWorkspace(value => ({ ...value, tasks: value.tasks.map(task =>
          apply.has(task.id) ? { ...task, title: apply.get(task.id)! } : task) }))
      } catch {
        storeTitleEdits(titleScope, edits)
        setTitleConflicts(edits)
      }
    }
  }, [loaded, developerResolved, titleScope, permissions.tasks.edit])

  useEffect(() => {
    if (loaded && developerResolved && permissions.contacts.edit) editableSetWorkspace(current => normalizeWorkspaceCategories(current))
  }, [loaded, developerResolved, permissions.contacts.edit, workspace.contacts])

  useEffect(() => {
    if (!loaded || !developerResolved) return
    if (!canViewPage(page)) {
      setPage('overview')
      setSelectedProject(null)
      setSelectedClient(null)
      setSelectedTask(null)
      setSelectedReport(null)
      setSelectedReportItem(null)
      setProjectTab('summary')
      setAttentionMode(false)
      setCreateIntent(null)
      window.history.replaceState({}, '', `${window.location.pathname}${window.location.search}#app?page=overview`)
    }
  }, [page, isDeveloper, canManageUsers, loaded, developerResolved, permissions])

  useEffect(() => {
    if (!loaded || !user || !canEdit || !dirtyRef.current) return
    setSaveState('saving')
    const snapshot = editingWorkspaceRef.current
    const revision = localRevisionRef.current
    const serialized = JSON.stringify(snapshot)
    const delay = immediateSaveRef.current ? 0 : 650
    immediateSaveRef.current = false
    const timer = window.setTimeout(() => {
      saveQueueRef.current = saveQueueRef.current.catch(() => undefined).then(async () => {
        if (revision !== localRevisionRef.current || !dirtyRef.current) return
        if (serialized === lastSavedSnapshotRef.current) { if (revision === localRevisionRef.current) { dirtyRef.current = false; setSaveState('saved') }; return }
        setSaveState('saving')
        pendingSaveSnapshotRef.current = serialized
        try {
          const result = await saveOrganizationWorkspace(orgId, user.id, snapshot, workspaceVersionRef.current)
          workspaceVersionRef.current = result.version
          lastSavedSnapshotRef.current = serialized
          if (titleScope) confirmTitleEdits(titleScope, snapshot.tasks)
          pendingSaveSnapshotRef.current = ''
          if (revision === localRevisionRef.current) {
            dirtyRef.current = false
            setSaveState('saved')
            window.setTimeout(() => setSaveState((current) => current === 'saved' ? 'idle' : current), 1200)
          }
        } catch (error) {
          pendingSaveSnapshotRef.current = ''
          void reportClientError('workspace-save', error)
          setSaveErrorMessage(taskSaveErrorMessage(error))
          setSaveState(error instanceof Error && error.name === 'WorkspaceConflictError' ? 'conflict' : 'error')
        }
      })
    }, delay)
    return () => window.clearTimeout(timer)
  }, [workspace, loaded, user?.id, orgId, canEdit, saveAttempt])

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (dirtyRef.current) { event.preventDefault(); event.returnValue = '' } }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [])

  const saveNow = () => {
    if (saveState === 'conflict') return
    if (!dirtyRef.current) { setSaveState('saved'); return }
    immediateSaveRef.current = true
    setSaveAttempt((value) => value + 1)
  }

  // Inline creation must wait for the actual shared save, including failure/retry.
  // Use the current ref so a newly created record is included before React renders.
  const commitWorkspace = async () => {
    const operation = saveQueueRef.current.catch(() => undefined).then(async () => {
      if (!dirtyRef.current) return
      const snapshot = editingWorkspaceRef.current
      const revision = localRevisionRef.current
      const serialized = JSON.stringify(snapshot)
      setSaveState('saving'); pendingSaveSnapshotRef.current = serialized
      try {
        const result = await saveOrganizationWorkspace(orgId, user!.id, snapshot, workspaceVersionRef.current)
        workspaceVersionRef.current = result.version
        lastSavedSnapshotRef.current = serialized
        if (titleScope) confirmTitleEdits(titleScope, snapshot.tasks)
        if (revision === localRevisionRef.current) { dirtyRef.current = false; setSaveState('saved') }
      } catch (error) {
        void reportClientError('workspace-save', error)
        setSaveErrorMessage(taskSaveErrorMessage(error))
          setSaveState(error instanceof Error && error.name === 'WorkspaceConflictError' ? 'conflict' : 'error')
        throw error
      } finally { pendingSaveSnapshotRef.current = '' }
    })
    saveQueueRef.current = operation.catch(() => undefined)
    await operation
  }

  const logout = async () => {
    if (dirtyRef.current) { setPermissionNotice('יש שינויים שטרם נשמרו. שמרו אותם לפני היציאה.'); return }
    try { await signOut(); if (titleScope) storeTitleEdits(titleScope, []) } catch { setPermissionNotice('היציאה נכשלה. נסו שוב.') }
  }

  const refreshWorkspace = async () => {
    if (dirtyRef.current || pendingSaveSnapshotRef.current) throw new Error('יש לשמור את השינויים לפני רענון סביבת העבודה.')
    const row = await readWorkspaceState(orgId)
    if (!row) return
    // A local edit may arrive while the network request is in flight.
    if (dirtyRef.current || pendingSaveSnapshotRef.current) throw new Error('יש שינויים חדשים. שמרו אותם לפני רענון.')
    if (row.version < workspaceVersionRef.current) return
    workspaceVersionRef.current = row.version
    lastSavedSnapshotRef.current = JSON.stringify(row.workspace)
    setWorkspace(row.workspace)
  }

  const titleConflictNotice = !!titleConflicts.length && permissions.tasks.edit && loadedTitleScopeRef.current === titleScope && <div className="error-banner save-recovery" role="alert">
    <span>שם המשימה השתנה בשרת. העריכה המקומית לא דרסה אותו:</span>
    {titleConflicts.map(edit => <input key={edit.id} aria-label="שם משימה שלא נשמר" value={edit.next} readOnly />)}
    <button type="button" className="secondary" onClick={() => {
      const conflicts = new Map(titleConflicts.map(edit => [edit.id, edit.next]))
      storeTitleEdits(titleScope, readTitleEdits(titleScope).filter(edit => conflicts.get(edit.id) !== edit.next))
      setTitleConflicts([])
    }}>סגירה</button>
  </div>
  const saveNotice = (saveState === 'error' || saveState === 'conflict') && <div className="error-banner save-recovery" role="alert">
    <span>{saveState === 'conflict' ? 'משתמש אחר עדכן את הנתונים. השינויים שלכם טרם נשמרו.' : (saveErrorMessage || 'השינויים טרם נשמרו. בדקו את החיבור ונסו שוב.')}</span>
    {saveState === 'error' ? <button type="button" className="secondary" onClick={() => { setPermissionNotice(''); setSaveAttempt((value) => value + 1) }}>ניסיון שמירה נוסף</button> : <button type="button" className="secondary" onClick={() => {
      if (window.confirm('רענון יטען את הגרסה העדכנית ויבטל את השינויים שלכם שלא נשמרו. להמשיך?')) { dirtyRef.current = false; window.location.reload() }
    }}>טעינת הגרסה העדכנית</button>}
  </div>

  useEffect(() => {
    if (!loaded || !orgId) return
    let active = true
    let refreshing = false
    const receive = (incoming: Workspace, version: number) => { if (active) setWorkspace((current) => {
      const versioned = version >= 0
      if (versioned && version <= workspaceVersionRef.current) return current
      const serialized = JSON.stringify(incoming)
      if (serialized === pendingSaveSnapshotRef.current || serialized === lastSavedSnapshotRef.current) {
        if (versioned) workspaceVersionRef.current = version
        return current
      }
      if (dirtyRef.current) {
        if (versioned) setSaveState('conflict')
        return current
      }
      if (versioned) workspaceVersionRef.current = version
      lastSavedSnapshotRef.current = serialized
      return JSON.stringify(current) === serialized ? current : incoming
    }) }
    const refresh = async () => {
      if (!active || refreshing || document.visibilityState === 'hidden') return
      refreshing = true
      try { const row = await readWorkspaceState(orgId); if (row) receive(row.workspace, row.version) } catch { /* Retry on the next tick or focus. */ }
      finally { refreshing = false }
    }
    const channel = subscribeWorkspace(orgId, receive)
    const timer = window.setInterval(() => void refresh(), 5000)
    window.addEventListener('focus', refresh)
    window.addEventListener('online', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => { active = false; window.clearInterval(timer); window.removeEventListener('focus', refresh); window.removeEventListener('online', refresh); document.removeEventListener('visibilitychange', refresh); if (channel) void getBackend()?.removeChannel(channel) }
  }, [loaded, orgId])

  useEffect(() => {
    if (loaded && selectedProject && !workspace.projects.some((item) => item.id === selectedProject)) applyRoute({ page: 'projects' })
    if (loaded && selectedClient && !workspace.contacts.some((item) => item.id === selectedClient)) applyRoute({ page: 'clients' })
  }, [loaded, workspace.projects, workspace.contacts, selectedProject, selectedClient])

  const urgentCount = useMemo(() => visibleWorkspace.tasks.filter((task) => !['בוצע', 'סגור'].includes(task.status) && (task.status === 'דורש מעקב' || task.priority === 'דחופה' || (task.followUpDate && new Date(task.followUpDate).getTime() < Date.now()))).length, [visibleWorkspace.tasks])
  const searchResults = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return []
    return [
      ...visibleWorkspace.projects.filter((item) => `${item.name} ${item.address}`.toLowerCase().includes(q)).slice(0, 5).map((item) => ({ id: item.id, type: 'פרויקט', label: item.name, detail: item.address, action: () => openProject(item.id) })),
      ...visibleWorkspace.tasks.filter((item) => `${item.title} ${item.description || ''}`.toLowerCase().includes(q)).slice(0, 5).map((item) => ({ id: item.id, type: 'משימה', label: item.title, detail: visibleWorkspace.projects.find((project) => project.id === item.projectId)?.name || '', action: () => openTask(item.id) })),
      ...visibleWorkspace.contacts.filter((item) => `${item.name} ${item.company || ''} ${item.email || ''}`.toLowerCase().includes(q)).slice(0, 5).map((item) => ({ id: item.id, type: 'לקוח', label: item.name, detail: item.company || item.email || '', action: () => openClient(item.id) })),
      ...visibleWorkspace.reports.filter((item) => `${item.title} ${item.siteAddress}`.toLowerCase().includes(q)).slice(0, 3).map((item) => ({ id: item.id, type: 'דוח', label: item.title, detail: visibleWorkspace.projects.find((project) => project.id === item.projectId)?.name || '', action: () => openReport(item.id) })),
    ].slice(0, 10)
  }, [search, visibleWorkspace])

  const openPage = (next: Page, create = false) => {
    if (!canViewPage(next)) {
      setPermissionNotice('אין הרשאת צפייה באזור הזה')
      return
    }
    applyRoute({ page: next })
    setCreateIntent(create ? next : null)
  }
  const openProject = (id: string, tab: ProjectTab = 'summary') => permissions.projects.view ? applyRoute({ page: 'projects', projectId: id, tab }) : setPermissionNotice('אין הרשאת צפייה בפרויקטים')
  const openClient = (id: string) => permissions.contacts.view ? applyRoute({ page: 'clients', clientId: id }) : setPermissionNotice('אין הרשאת צפייה בלקוחות')
  const openTask = (id: string) => {
    if (!permissions.tasks.view) { setPermissionNotice('אין הרשאת צפייה במשימות'); return }
    if (!visibleWorkspace.tasks.some(task => task.id === id)) { setPermissionNotice('המשימה אינה זמינה או שאין הרשאה לצפות בה.'); return }
    setPermissionNotice(''); setTaskOpenRequest(value => value + 1); applyRoute({ page: 'tasks', taskId: id })
  }
  const openReport = (id: string, itemId: string | null = null) => permissions.reports.view ? applyRoute({ page: 'reports', reportId: id, reportItemId: itemId || undefined }) : setPermissionNotice('אין הרשאת צפייה בדוחות')
  const openUrgent = () => permissions.tasks.view ? applyRoute({ page: 'tasks', attention: true }) : setPermissionNotice('אין הרשאת צפייה במשימות')

  if (startupError) return <div className="auth-screen"><section className="login-card"><h1>לא ניתן לבדוק את ההתחברות</h1><div className="error-banner">{startupError}</div><button className="secondary" onClick={() => window.location.reload()}>ניסיון מחדש</button></section></div>
  if (!runtime) return <div className="app-loading"><span className="ram-logo-shell loading-logo-shell"><img src="/ram-engineering-logo.png" alt="ר.א.ם הנדסה" width="1024" height="276" decoding="async" fetchPriority="high" /></span><span>טוען מערכת...</span></div>
  if (!runtime.configured) return <SetupScreen />
  if (user === undefined) return <div className="app-loading"><span className="ram-logo-shell loading-logo-shell"><img src="/ram-engineering-logo.png" alt="ר.א.ם הנדסה" width="1024" height="276" decoding="async" fetchPriority="high" /></span><span>בודק התחברות...</span></div>
  if (!user) return <LoginScreen onSuccess={setUser} />
  if (inviteMode) return <SetPasswordScreen onSuccess={() => {
    const url = new URL(window.location.href)
    url.searchParams.delete('invite')
    url.searchParams.delete('code')
    url.hash = ''
    window.history.replaceState({}, '', `${url.pathname}${url.search}`)
    setInviteMode(false)
  }} />
  if (loadError) return <div className="auth-screen"><section className="login-card"><h1>לא ניתן לטעון את סביבת העבודה</h1><div className="error-banner">{loadError}</div><p>נסו שוב או פנו למנהל המערכת.</p><button className="secondary" onClick={() => window.location.reload()}>ניסיון מחדש</button></section></div>
  if (!loaded) return <div className="app-loading"><span className="ram-logo-shell loading-logo-shell"><img src="/ram-engineering-logo.png" alt="ר.א.ם הנדסה" width="1024" height="276" decoding="async" fetchPriority="high" /></span><span>טוען פרויקטים...</span></div>

  if (role === 'external') return <BusinessOptionsProvider orgId={orgId} permissions={permissions} canManageStaff={canManageUsers}><WorkspaceSaveContext.Provider value={{ save: saveNow, commit: commitWorkspace, refresh: refreshWorkspace, state: saveState, allowed: canEdit, dirty: dirtyRef.current }}>{saveNotice}{titleConflictNotice}<ExternalTaskPage workspace={visibleWorkspace} userId={user.id} userName={String(user.user_metadata?.full_name || user.email || 'משתמש')} refreshWorkspace={refreshWorkspace} orgId={orgId} taskId={selectedTask} onTask={openTask} onLogout={() => void logout()} /></WorkspaceSaveContext.Provider></BusinessOptionsProvider>

  if (selectedProject) return <BusinessOptionsProvider orgId={orgId} permissions={permissions} canManageStaff={canManageUsers}><WorkspaceSaveContext.Provider value={{ save: saveNow, commit: commitWorkspace, refresh: refreshWorkspace, state: saveState, allowed: canEdit, dirty: dirtyRef.current }}><DisplayContext.Provider value={displayPreferences}><div className={`app-shell project-mode ${!canEdit ? 'read-only-mode' : ''}`}><Sidebar onTask={openTask} page={page} setPage={(next) => openPage(next)} workspace={visibleWorkspace} permissions={permissions} open={sidebarOpen} setOpen={setSidebarOpen} user={user} onLogout={() => void logout()} isDeveloper={isDeveloper} canManageUsers={canManageUsers} /><div className="main"><Topbar search={search} setSearch={setSearch} searchResults={searchResults} urgentCount={urgentCount} onMenu={() => setSidebarOpen(true)} onAttention={openUrgent} saveState={saveState} canEdit={canEdit} /><main className="page-wrap project-page-wrap">{saveNotice}{titleConflictNotice}<TaskCalendarSync key={`${orgId}:${user.id}`} orgId={orgId} userId={user.id} workspace={visibleWorkspace} enabled={permissions.tasks.view && permissions.calendar.view && permissions.calendar.create && permissions.calendar.edit && permissions.calendar.delete} ready={!dirtyRef.current && saveState !== 'saving' && saveState !== 'error' && saveState !== 'conflict'} /><DriveAutoSync workspace={visibleWorkspace} enabled={permissions.files.create} reportsAllowed={permissions.reports.view} ready={saveState !== 'saving' && saveState !== 'error' && saveState !== 'conflict'} />{permissionNotice && <div className="error-banner permission-notice" role="alert">{permissionNotice}</div>}<ProjectWorkspace canCreateContacts={permissions.contacts.create} canInviteExternal={canManageUsers} key={selectedProject} initialEmailTask={mailTask?.projectId === selectedProject ? mailTask : null} projectId={selectedProject} initialTab={projectTab} workspace={visibleWorkspace} setWorkspace={editableSetWorkspace} orgId={orgId} projectPermissions={permissions.projects} taskPermissions={permissions.tasks} calendarPermissions={permissions.calendar} filePermissions={permissions.files} reportPermissions={permissions.reports} communicationPermissions={permissions.communication} onBack={() => openPage('projects')} onClient={permissions.contacts.view ? openClient : undefined} onTabChange={(tab) => { setProjectTab(tab); writeAppRoute({ page: 'projects', projectId: selectedProject, tab }) }} /></main></div></div></DisplayContext.Provider></WorkspaceSaveContext.Provider></BusinessOptionsProvider>

  return <BusinessOptionsProvider orgId={orgId} permissions={permissions} canManageStaff={canManageUsers}><WorkspaceSaveContext.Provider value={{ save: saveNow, commit: commitWorkspace, refresh: refreshWorkspace, state: saveState, allowed: canEdit, dirty: dirtyRef.current }}><DisplayContext.Provider value={displayPreferences}><div className={`app-shell ${!canEdit ? 'read-only-mode' : ''}`}>
    <Sidebar onTask={openTask} page={page} setPage={(next) => openPage(next)} workspace={visibleWorkspace} permissions={permissions} open={sidebarOpen} setOpen={setSidebarOpen} user={user} onLogout={() => void logout()} isDeveloper={isDeveloper} canManageUsers={canManageUsers} />
    <div className="main">
      <Topbar search={search} setSearch={setSearch} searchResults={searchResults} urgentCount={urgentCount} onMenu={() => setSidebarOpen(true)} onAttention={openUrgent} saveState={saveState} canEdit={canEdit} />
      <main className="page-wrap">{saveNotice}{titleConflictNotice}<TaskCalendarSync key={`${orgId}:${user.id}`} orgId={orgId} userId={user.id} workspace={visibleWorkspace} enabled={permissions.tasks.view && permissions.calendar.view && permissions.calendar.create && permissions.calendar.edit && permissions.calendar.delete} ready={!dirtyRef.current && saveState !== 'saving' && saveState !== 'error' && saveState !== 'conflict'} /><DriveAutoSync workspace={visibleWorkspace} enabled={permissions.files.create} reportsAllowed={permissions.reports.view} ready={saveState !== 'saving' && saveState !== 'error' && saveState !== 'conflict'} />
        <header className="page-heading"><h1>{pageInfo[page]}</h1>{(role || isDeveloper) && <span className="role-badge">{roleLabel(role, isDeveloper)}</span>}</header>
        {permissionNotice && <div className="error-banner permission-notice" role="alert">{permissionNotice}</div>}
        {page === 'overview' && <Dashboard workspace={visibleWorkspace} onProject={openProject} onTask={openTask} onReport={openReport} onPage={(next) => openPage(next)} onCreate={(next) => openPage(next, true)} onUrgent={openUrgent} canView={{ clients: permissions.contacts.view, projects: permissions.projects.view, tasks: permissions.tasks.view, reports: permissions.reports.view, calendar: permissions.calendar.view }} canCreate={{ clients: permissions.contacts.create, projects: permissions.projects.create, tasks: permissions.tasks.create, reports: permissions.reports.create, calendar: permissions.calendar.create }} />}
        {page === 'clients' && <ClientsCenter key={createIntent === 'clients' ? 'new-client' : 'clients'} startCreating={createIntent === 'clients' && permissions.contacts.create} workspace={visibleWorkspace} setWorkspace={editableSetWorkspace} selectedClientId={selectedClient} onSelectClient={(id) => id ? openClient(id) : openPage('clients')} onProject={openProject} canEditContacts={canMutateArea(permissions, 'contacts')} canEditProjects={canMutateArea(permissions, 'projects')} canEditTasks={canMutateArea(permissions, 'tasks')} canEditCommunication={canMutateArea(permissions, 'communication')} canEditFinance={canMutateArea(permissions, 'finance')} contactPermissions={permissions.contacts} projectPermissions={permissions.projects} taskPermissions={permissions.tasks} communicationPermissions={permissions.communication} financePermissions={permissions.finance} calendarPermissions={permissions.calendar} filePermissions={permissions.files} isAdmin={canViewAdminData} actor={user.email || 'משתמש'} />}
        {permissions.communication.view && <div hidden={page !== 'inbox'} key={`mail:${orgId}:${user.id}`}><ProjectMail active={page === 'inbox'} mailboxUserId={user.id} canCreateProject={permissions.projects.create} canCreateContact={permissions.contacts.create} setWorkspace={editableSetWorkspace} canCreateTask={permissions.tasks.create} workspace={visibleWorkspace} orgId={orgId} permissions={permissions.communication} onTask={permissions.tasks.view ? openTask : undefined} onProject={permissions.projects.view ? (id) => openProject(id, 'mail') : undefined} /></div>}
        {page === 'projects' && <ProjectsPage canCreateContacts={permissions.contacts.create} key={createIntent === 'projects' ? 'new-project' : 'projects'} startCreating={createIntent === 'projects' && permissions.projects.create} workspace={visibleWorkspace} setWorkspace={editableSetWorkspace} onOpen={openProject} canEdit={permissions.projects.create} />}
        {page === 'tasks' && <section className="card board-card">{permissions.imports.view && <button type="button" className="secondary" onClick={() => openPage('imports')}>ייבוא משימות מקובץ</button>}<TaskBoard canCreateContacts={permissions.contacts.create} canSendMail={permissions.communication.create} canCreateProjects={permissions.projects.create} canEditProject={permissions.projects.edit} onContact={permissions.contacts.view ? openClient : undefined} orgId={orgId} canInviteExternal={canManageUsers} key={createIntent === 'tasks' ? 'new-task' : selectedTask ? `${selectedTask}:${taskOpenRequest}` : 'tasks'} startCreating={createIntent === 'tasks' && permissions.tasks.create} workspace={visibleWorkspace} setWorkspace={editableSetWorkspace} permissions={permissions.tasks} focusTaskId={selectedTask} attentionOnly={attentionMode} onClearAttention={() => openPage('tasks')} onProject={permissions.projects.view ? openProject : undefined} onEmail={permissions.communication.view && permissions.projects.view ? (task) => { if (task.projectId) { setMailTask(task); openProject(task.projectId, 'mail') } } : undefined} /></section>}
        {page === 'calendar' && <CalendarPage orgId={orgId} key={createIntent === 'calendar' ? 'new-event' : 'calendar'} startCreating={createIntent === 'calendar' && permissions.calendar.create} workspace={visibleWorkspace} setWorkspace={editableSetWorkspace} permissions={permissions.calendar} onProject={permissions.projects.view ? openProject : undefined} onTask={permissions.tasks.view ? openTask : undefined} />}
        {page === 'files' && <FilesPage workspace={visibleWorkspace} setWorkspace={editableSetWorkspace} orgId={orgId} permissions={permissions.files} onProject={permissions.projects.view ? openProject : undefined} onTask={permissions.tasks.view ? openTask : undefined} />}
        {page === 'reports' && <ReportsPage key={createIntent === 'reports' ? 'new-report' : selectedReport || 'reports'} startCreating={createIntent === 'reports' && permissions.reports.create} workspace={visibleWorkspace} setWorkspace={editableSetWorkspace} orgId={orgId} permissions={permissions.reports} canUploadFiles={permissions.files.create} initialReportId={selectedReport} focusItemId={selectedReportItem} onProject={permissions.projects.view ? openProject : undefined} onSelectReport={(id) => id ? openReport(id) : openPage('reports')} />}
        {page === 'reports-projects' && <ReportsPage workspace={visibleWorkspace} setWorkspace={editableSetWorkspace} orgId={orgId} permissions={permissions.reports} canUploadFiles={permissions.files.create} onProject={permissions.projects.view ? openProject : undefined} />}
        {page === 'reports-finance' && <FinancialReports workspace={visibleWorkspace} onContact={permissions.contacts.view ? openClient : undefined} />}
        {page === 'ai' && <ModulePlaceholder icon={<Bot />} title="סוכן AI" text="כתיבה, סיכום וניסוח בעזרת AI." />}
        {page === 'transcription' && <ModulePlaceholder icon={<AudioLines />} title="תמלול" text="תמלול פגישות והקלטות." />}
        {page === 'team' && canManageUsers && <UserManagement orgId={orgId} canManage={canManageUsers} isDeveloper={isDeveloper} workspace={workspace} setWorkspace={editableSetWorkspace} />}
        {page === 'imports' && permissions.imports.view && <ImportCenter workspace={workspace} setWorkspace={editableSetWorkspace} canImport={permissions.imports.create} />}
        {page === 'settings' && <SettingsPage canViewTasks={permissions.tasks.view} canEditTasks={permissions.tasks.edit} canCreateTasks={permissions.tasks.create} canDeleteTasks={permissions.tasks.delete} user={user} onUserUpdated={setUser} workspace={workspace} setWorkspace={editableSetWorkspace} canViewDrive={permissions.files.view} canManageDrive={permissions.files.create} canConfigureGoogle={permissions.connections.edit} canViewOrganization={permissions.settings.view} canEditOrganization={permissions.settings.edit} isDeveloper={isDeveloper} />}
      </main>
    </div>
  </div></DisplayContext.Provider></WorkspaceSaveContext.Provider></BusinessOptionsProvider>
}

function Sidebar({ page, setPage, workspace, permissions, open, setOpen, user, onLogout, isDeveloper, canManageUsers, onTask }: { onTask: (id: string) => void; page: Page; setPage: (page: Page) => void; workspace: Workspace; permissions: PermissionMatrix; open: boolean; setOpen: (value: boolean) => void; user: User; onLogout: () => void; isDeveloper: boolean; canManageUsers: boolean }) {
  const sidebarRef = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!open) return
    const desktop = window.matchMedia('(min-width: 1181px)')
    const closeOnDesktop = () => { if (desktop.matches) setOpen(false) }
    desktop.addEventListener('change', closeOnDesktop)
    closeOnDesktop()
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const unlockScroll = lockPageScroll()
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); setOpen(false) }
      if (event.key === 'Tab') {
        const controls = Array.from(sidebarRef.current?.querySelectorAll<HTMLElement>('button:not([disabled]), a[href]') || []).filter((element) => element.getClientRects().length > 0)
        const first = controls[0], last = controls.at(-1)
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
      }
    }
    document.addEventListener('keydown', keydown)
    const timer = window.setTimeout(() => sidebarRef.current?.querySelector<HTMLElement>('.sidebar-close')?.focus(), 0)
    return () => { window.clearTimeout(timer); desktop.removeEventListener('change', closeOnDesktop); document.removeEventListener('keydown', keydown); unlockScroll(); previous?.focus() }
  }, [open])
  const [reportsOpen, setReportsOpen] = useState(page === 'reports' || page === 'reports-projects' || page === 'reports-finance')
  const {unreadCount,unreadStale} = useUnreadMail(user.id,permissions.communication.view)
  const [clock, setClock] = useState(() => new Date())
  useEffect(() => {
    if (page === 'reports' || page === 'reports-projects' || page === 'reports-finance') setReportsOpen(true)
  }, [page])
  useEffect(() => {
    const timer = window.setInterval(() => setClock(new Date()), 60000)
    return () => window.clearInterval(timer)
  }, [])

  const visibleItems = navItems.filter((item) => {
    if (item.id === 'ai' || item.id === 'transcription') return false
    if (item.id === 'team') return canManageUsers
    if (item.id === 'settings') return true
    if (item.id === 'reports') return permissions.reports.view || permissions.finance.view
    const area = pagePermissionArea[item.id]
    return area ? permissions[area].view : true
  })
  const visibleReportItems = reportSubItems.filter((item) => {
    const area = pagePermissionArea[item.id]
    return area ? permissions[area].view : true
  })
  const weekday = new Intl.DateTimeFormat('he-IL', { weekday: 'long' }).format(clock)
  const gregorianDate = new Intl.DateTimeFormat('he-IL-u-ca-gregory', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(clock)

  return <>
    <div className={`sidebar-overlay ${open ? 'show' : ''}`} onClick={() => setOpen(false)} />
    <aside ref={sidebarRef} className={`sidebar ${open ? 'open' : ''}`}>
      <div className="brand"><span className="ram-logo-shell sidebar-logo-shell"><img src="/ram-engineering-logo.png" alt={workspace.settings.organizationShortName} width="1024" height="276" decoding="async" fetchPriority="high" /></span><div><strong>{workspace.settings.organizationShortName}</strong><span>RAM Engineering CRM</span></div><button type="button" className="sidebar-close" onClick={() => setOpen(false)} aria-label="סגירת תפריט"><X /></button></div>
      <div className="sidebar-date" aria-label={`${weekday}, ${gregorianDate}`}><strong>{weekday}</strong><span>{gregorianDate}</span></div>
      <nav>{visibleItems.map((item) => {
        const Icon = item.icon
        const count = item.id === 'inbox' ? unreadCount || 0 : item.id === 'tasks' ? workspace.tasks.filter((task) => !['בוצע', 'סגור'].includes(task.status)).length : item.id === 'projects' ? workspace.projects.filter((project) => project.status !== 'הושלם').length : 0
        if (item.id === 'reports') {
          const reportActive = page === 'reports' || page === 'reports-projects' || page === 'reports-finance'
          return <div className={`nav-group ${reportActive ? 'active' : ''}`} key={item.id}>
            <button type="button" className={reportActive ? 'active' : ''} aria-expanded={reportsOpen} onClick={() => { setReportsOpen((value) => !value); if (permissions.reports.view) setPage('reports') }}><Icon /><span>{item.label}</span><ChevronDown className={`nav-chevron ${reportsOpen ? 'open' : ''}`} /></button>
            {reportsOpen && <div className="nav-submenu">{visibleReportItems.map((sub) => { const SubIcon = sub.icon; return <button type="button" key={sub.id} className={page === sub.id ? 'active' : ''} aria-current={page === sub.id ? 'page' : undefined} onClick={() => setPage(sub.id)}><SubIcon /><span>{sub.label}</span></button> })}</div>}
          </div>
        }
        return <button type="button" key={item.id} className={page === item.id ? 'active' : ''} aria-current={page === item.id ? 'page' : undefined} onClick={() => setPage(item.id)}><Icon /><span>{item.label}{item.id === 'inbox' && unreadStale && <small role="status"> — הספירה אינה מעודכנת</small>}</span>{count > 0 && <em aria-label={`${count} פריטים`}>{count}</em>}</button>
      })}</nav>
      {permissions.tasks.view && <MyTaskNotifications userId={user.id} onTask={onTask} />}
      <div className="sidebar-bottom"><div className="profile"><span className="avatar">{userDisplayName(user).slice(0, 2).toUpperCase()}</span><div><strong>{userDisplayName(user)}</strong><small>{user.email}</small></div><button type="button" className="icon-btn" onClick={onLogout} title="יציאה" aria-label="יציאה"><LogOut /></button></div><a href={workspace.settings.website} target="_blank" rel="noreferrer">{workspace.settings.website.replace(/^https?:\/\//, '')}</a></div>
    </aside>
  </>
}

function FinancialReports({ workspace, onContact }: { workspace: Workspace; onContact?: (id: string) => void }) {
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('הכל')
  const [clientFilter, setClientFilter] = useState('הכל')
  const [projectFilter, setProjectFilter] = useState('הכל')
  const [paymentFilter, setPaymentFilter] = useState('הכל')
  const [dateField, setDateField] = useState<'issued' | 'due'>('issued')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')

  const filteredQuotes = useMemo(() => workspace.quotes.filter((quote) => {
    const client = workspace.contacts.find((item) => item.id === quote.contactId)
    const project = workspace.projects.find((item) => item.id === quote.projectId)
    const q = search.trim().toLowerCase()
    if (q && !`${quote.number} ${quote.title} ${client?.name || ''} ${project?.name || ''} ${project?.address || ''}`.toLowerCase().includes(q)) return false
    if (statusFilter !== 'הכל' && quote.status !== statusFilter) return false
    if (clientFilter !== 'הכל') {
      if (clientFilter === '__none__' && quote.contactId) return false
      if (clientFilter !== '__none__' && quote.contactId !== clientFilter) return false
    }
    if (projectFilter !== 'הכל') {
      if (projectFilter === '__none__' && quote.projectId) return false
      if (projectFilter !== '__none__' && quote.projectId !== projectFilter) return false
    }
    const paid = Number(quote.paidAmount || 0)
    const amount = Number(quote.amount || 0)
    if (paymentFilter === 'שולם' && paid < amount) return false
    if (paymentFilter === 'חלקי' && !(paid > 0 && paid < amount)) return false
    if (paymentFilter === 'לא שולם' && paid > 0) return false
    const selectedDate = dateField === 'issued' ? quote.issuedAt : quote.dueDate
    if (dateFrom && (!selectedDate || selectedDate < dateFrom)) return false
    if (dateTo && (!selectedDate || selectedDate > dateTo)) return false
    return true
  }), [workspace.quotes, workspace.contacts, workspace.projects, search, statusFilter, clientFilter, projectFilter, paymentFilter, dateField, dateFrom, dateTo])

  const issued = filteredQuotes.reduce((sum, quote) => sum + Number(quote.amount || 0), 0)
  const paid = filteredQuotes.reduce((sum, quote) => sum + Number(quote.paidAmount || 0), 0)
  const outstanding = Math.max(0, issued - paid)
  const currency = (value: number) => new Intl.NumberFormat('he-IL', { style: 'currency', currency: 'ILS', maximumFractionDigits: 0 }).format(value)

  return <div className="financial-report-page">
    <div className="list-filter-panel finance-filter-panel card">
      <label className="list-filter-field filter-grow"><span>חיפוש</span><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="מספר, כותרת, לקוח, פרויקט או כתובת" /></label>
      <label className="list-filter-field"><span>סטטוס</span><BusinessSelect family="quote_status" label="סינון לפי סטטוס חיוב" value={statusFilter} onValueChange={setStatusFilter} legacy={workspace.quotes.map(quote=>quote.status)} emptyOption={{value:"הכל",label:"כל הסטטוסים"}} allowCreate={false} /></label>
      <label className="list-filter-field"><span>לקוח</span><select value={clientFilter} onChange={(e) => setClientFilter(e.target.value)}><option value="הכל">כל הלקוחות</option><option value="__none__">ללא לקוח</option>{workspace.contacts.map((contact) => <option key={contact.id} value={contact.id}>{contact.name}</option>)}</select></label>
      <label className="list-filter-field"><span>פרויקט</span><BoundedSelect aria-label="פרויקט" value={projectFilter} onChange={(e) => setProjectFilter(e.target.value)}><option value="הכל">כל הפרויקטים</option><option value="__none__">ללא פרויקט</option>{workspace.projects.map((project) => <option key={project.id} value={project.id}>{project.name} — {project.address || 'כתובת חסרה'}</option>)}</BoundedSelect></label>
      <label className="list-filter-field"><span>תשלום</span><select value={paymentFilter} onChange={(e) => setPaymentFilter(e.target.value)}><option>הכל</option><option>שולם</option><option>חלקי</option><option>לא שולם</option></select></label>
      <label className="list-filter-field"><span>תאריך לפי</span><select value={dateField} onChange={(e) => setDateField(e.target.value as 'issued' | 'due')}><option value="issued">תאריך הפקה</option><option value="due">תאריך יעד</option></select></label>
      <label className="list-filter-field"><span>מתאריך</span><input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} /></label>
      <label className="list-filter-field"><span>עד תאריך</span><input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} /></label>
      <button type="button" className="secondary compact-filter-clear" onClick={() => { setSearch(''); setStatusFilter('הכל'); setClientFilter('הכל'); setProjectFilter('הכל'); setPaymentFilter('הכל'); setDateFrom(''); setDateTo('') }}>ניקוי סינון</button>
      <span className="filter-count">{filteredQuotes.length} מתוך {workspace.quotes.length} רשומות</span>
    </div>

    <div className="metric-grid finance-report-metrics">
      <article className="metric card"><div><small>מסמכים בסינון</small><strong>{filteredQuotes.length}</strong></div></article>
      <article className="metric card"><div><small>סה״כ לחיוב</small><strong>{currency(issued)}</strong></div></article>
      <article className="metric card"><div><small>שולם</small><strong>{currency(paid)}</strong></div></article>
      <article className="metric card"><div><small>יתרה פתוחה</small><strong>{currency(outstanding)}</strong></div></article>
    </div>
    <section className="card"><div className="card-head"><div><h2>מידע פיננסי</h2><p>ריכוז הצעות מחיר וחיובים.</p></div></div>
      <div className="finance-report-list">{filteredQuotes.map((quote) => {
        const client = workspace.contacts.find((item) => item.id === quote.contactId)
        const project = workspace.projects.find((item) => item.id === quote.projectId)
        return <article key={quote.id}><div><strong>{quote.number || quote.title}</strong><small>{client && onContact ? <button type="button" className="contact-name-link" onClick={() => onContact(client.id)}><bdi>{client.name}</bdi></button> : client?.name || 'ללא לקוח'}{project ? ` · ${project.address || project.name}` : ''}</small></div><span>{quote.status}</span><b>{currency(quote.amount)}</b><span>שולם {currency(quote.paidAmount || 0)}</span></article>
      })}{!filteredQuotes.length && <div className="table-empty">{workspace.quotes.length ? 'אין רשומות שתואמות לסינון.' : 'אין כרגע נתונים פיננסיים להצגה.'}</div>}</div>
    </section>
  </div>
}

function ModulePlaceholder({ icon, title, text }: { icon: ReactNode; title: string; text: string }) {
  return <section className="card module-placeholder"><div className="module-placeholder-icon">{icon}</div><div><h2>{title}</h2><p>{text}</p></div></section>
}

type SearchResult = { id: string; type: string; label: string; detail: string; action: () => void }
function Topbar({ search, setSearch, searchResults, urgentCount, onMenu, onAttention, saveState, canEdit }: { search: string; setSearch: (value: string) => void; searchResults: SearchResult[]; urgentCount: number; onMenu: () => void; onAttention: () => void; saveState: string; canEdit: boolean }) {
  const [activeIndex, setActiveIndex] = useState(0)
  const openResult = (result: SearchResult) => { result.action(); setSearch(''); setActiveIndex(0) }
  return <header className="topbar">
    <button type="button" className="mobile-menu icon-btn" onClick={onMenu} aria-label="פתיחת תפריט"><Menu /></button>
    <div className="global-search">
      <Search aria-hidden="true" />
      <input value={search} onChange={(e) => { setSearch(e.target.value); setActiveIndex(0) }} onKeyDown={(e) => { if (e.key === 'Escape') setSearch(''); if (e.key === 'ArrowDown' && searchResults.length) { e.preventDefault(); setActiveIndex((index) => (index + 1) % searchResults.length) }; if (e.key === 'ArrowUp' && searchResults.length) { e.preventDefault(); setActiveIndex((index) => (index - 1 + searchResults.length) % searchResults.length) }; if (e.key === 'Enter' && searchResults.length) { e.preventDefault(); openResult(searchResults[Math.min(activeIndex, searchResults.length - 1)]) } }} placeholder="חיפוש..." aria-label="חיפוש במערכת" role="combobox" aria-autocomplete="list" aria-expanded={Boolean(search)} aria-controls="global-search-results" aria-activedescendant={search && searchResults.length ? `search-result-${Math.min(activeIndex, searchResults.length - 1)}` : undefined} />
      {search && <button type="button" className="search-clear" onClick={() => setSearch('')} aria-label="ניקוי חיפוש"><X /></button>}
      {search && <div className="search-results" id="global-search-results" role="listbox">{searchResults.map((result, index) => <button type="button" role="option" id={`search-result-${index}`} aria-selected={index === activeIndex} key={`${result.type}-${result.id}`} onMouseEnter={() => setActiveIndex(index)} onClick={() => openResult(result)}><span>{result.type}</span><div><strong>{result.label}</strong><small>{result.detail}</small></div></button>)}{!searchResults.length && <div className="search-empty">לא נמצאו תוצאות</div>}</div>}
    </div>
    <SaveButton /><div className={`save-state save-indicator ${!canEdit ? 'readonly' : saveState}`} role="status" aria-live="polite">{!canEdit ? 'צפייה בלבד' : saveState === 'saving' ? 'שומר...' : saveState === 'saved' ? 'נשמר' : saveState === 'conflict' ? 'גרסה חדשה קיימת — רענון נדרש' : saveState === 'error' ? 'שגיאת שמירה' : ''}</div>
    <button type="button" className="notification icon-btn" title={`${urgentCount} נושאים דורשים טיפול`} aria-label={urgentCount ? `${urgentCount} נושאים דורשים טיפול` : 'אין נושאים דחופים'} onClick={onAttention}><Bell />{urgentCount > 0 && <i aria-hidden="true">{urgentCount > 9 ? '9+' : urgentCount}</i>}</button>
  </header>
}
