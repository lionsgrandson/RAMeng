import LinkedRecordSelect from './LinkedRecordSelect'
import BusinessSelect from './BusinessSelect'
import { jerusalemInstant, taskDeadlineFields } from '../lib/taskTime'
import { isProfessionColumn, taskColumnChoices } from '../lib/taskProfession'
import CreatableSelect, { textChoices } from './CreatableSelect'
import { contactStatuses, projectStatuses, createTaskStatus, createColumnOption, createProfession } from '../lib/inlineChoices'
import ContactTable from './ContactTable'
import { contactOptions, normalizeWorkspaceCategories } from '../lib/contactCategories'
import { useMemo, useState, type Dispatch, type FormEvent, type SetStateAction } from 'react'
import { ArrowRight, BarChart3, CalendarDays, ExternalLink, FileText, FolderKanban, LayoutDashboard, ListChecks, Mail, Plus, Search, Settings2 } from 'lucide-react'
import type { ClientNote, Contact, Project, ProjectStatus, Quote, Task, Workspace } from '../types'
import type { AreaPermissions } from '../lib/permissions'
import { Chip, EmptyState, Field, Modal, StoredFileLink, confirmDelete, dateLabel, dateTimeLabel, money, nowIso, uid } from './common'
import { ContactTags, ContactFields, contactFields, contactFormDetails } from './ContactFields'
import AddressAutocomplete from './AddressAutocomplete'
import BusinessRecordPicker from './BusinessRecordPicker'
import ProfessionPicker from './ProfessionPicker'

import DeleteButton from './RecordDelete'
import { deleteContact } from '../lib/records'
import { SaveButton } from './WorkspaceSave'
import ContactMail, { ContactCalendar } from './GoogleCommunication'

type Props = {
  workspace: Workspace
  setWorkspace: Dispatch<SetStateAction<Workspace>>
  selectedClientId: string | null
  onSelectClient: (id: string | null) => void
  onProject: (id: string) => void
  canEditContacts: boolean
  canEditProjects: boolean
  canEditTasks: boolean
  canEditCommunication: boolean
  canEditFinance: boolean
  contactPermissions?: AreaPermissions
  projectPermissions?: AreaPermissions
  taskPermissions?: AreaPermissions
  communicationPermissions?: AreaPermissions
  financePermissions?: AreaPermissions
  calendarPermissions?: AreaPermissions
  filePermissions?: AreaPermissions
  isAdmin: boolean
  actor: string
  startCreating?: boolean
}

type ClientTab = 'overview' | 'projects' | 'tasks' | 'timeline' | 'messages' | 'files' | 'finance' | 'activity'

const CLIENT_TASK_COLORS = [
  { id: '', label: 'ללא צבע', hex: '#d5dbd6' },
  { id: 'red', label: 'אדום', hex: '#d65a5a' },
  { id: 'orange', label: 'כתום', hex: '#dc8b3d' },
  { id: 'yellow', label: 'צהוב', hex: '#d5b63f' },
  { id: 'green', label: 'ירוק', hex: '#4f9a68' },
  { id: 'blue', label: 'כחול', hex: '#4f78c8' },
  { id: 'purple', label: 'סגול', hex: '#7d62bd' },
  { id: 'gray', label: 'אפור', hex: '#7d8780' },
] as const
const clientTaskColor = (id?: string) => CLIENT_TASK_COLORS.find((item) => item.id === (id || '')) || CLIENT_TASK_COLORS[0]

function ClientTaskAssociation({workspace,setWorkspace,task,contactId,canCreateContact,canCreateProfession,disabled=false}:{workspace:Workspace;setWorkspace:Dispatch<SetStateAction<Workspace>>;task?:Task;contactId?:string;canCreateContact:boolean;canCreateProfession:boolean;disabled?:boolean}) {
  const [externalId,setExternalId]=useState(task?.externalContactId || contactId || '')
  const [professionId,setProfessionId]=useState(task?.professionId || '')
  return <><BusinessRecordPicker kind="contact" name="externalContactId" label="איש קשר חיצוני — שיוך פנימי" workspace={workspace} setWorkspace={setWorkspace} value={externalId} onChange={setExternalId} projectId={task?.projectId} canCreate={canCreateContact} disabled={disabled} /><ProfessionPicker name="professionId" workspace={workspace} setWorkspace={setWorkspace} value={professionId} onChange={setProfessionId} projectId={task?.projectId} canCreate={canCreateProfession} disabled={disabled} /></>
}

export default function ClientsCenter(props: Props) {
  if (!props.selectedClientId) return <ClientDirectory {...props} />
  return <ClientWorkspace {...props} clientId={props.selectedClientId} />
}

function ClientDirectory({ workspace, setWorkspace, onSelectClient, canEditContacts, contactPermissions, projectPermissions, taskPermissions, actor, startCreating = false }: Props) {
  const contactAccess: AreaPermissions = contactPermissions || { view: true, create: canEditContacts, edit: canEditContacts, status: canEditContacts, delete: canEditContacts }
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('הכל')
  const [tagFilter, setTagFilter] = useState('הכל')
  const [roleFilter, setRoleFilter] = useState('הכל')
  const [companyTypeFilter, setCompanyTypeFilter] = useState('הכל')
  const [projectFilter, setProjectFilter] = useState('הכל')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [adding, setAdding] = useState(startCreating && contactAccess.create)
  const availableTags = useMemo(() => [...new Set(workspace.contacts.flatMap((contact) => contact.tags))].sort((a, b) => a.localeCompare(b, 'he')), [workspace.contacts])
  const rows = useMemo(() => workspace.contacts.filter((contact) => {
    const q = query.trim().toLowerCase()
    if (q && !`${contact.name} ${contact.company || ''} ${contact.email || ''} ${contact.phone || ''} ${contact.mobile || ''} ${contact.role || ''} ${contact.companyType || ''} ${contact.address || ''} ${contact.projectReferences || ''} ${contact.tags.join(' ')}`.toLowerCase().includes(q)) return false
    if (statusFilter !== 'הכל' && contact.status !== statusFilter) return false
    if (roleFilter !== 'הכל' && contact.role !== roleFilter) return false
    if (companyTypeFilter !== 'הכל' && contact.companyType !== companyTypeFilter) return false
    if (tagFilter !== 'הכל' && !contact.tags.includes(tagFilter)) return false
    const clientProjects = workspace.projects.filter((project) => (project.clientIds.includes(contact.id) || project.contactIds?.includes(contact.id)))
    if (projectFilter === '__none__' && clientProjects.length) return false
    if (projectFilter !== 'הכל' && projectFilter !== '__none__' && !clientProjects.some((project) => project.id === projectFilter)) return false
    const created = contact.createdAt.slice(0, 10)
    if (dateFrom && created < dateFrom) return false
    if (dateTo && created > dateTo) return false
    return true
  }), [workspace.contacts, workspace.projects, query, statusFilter, tagFilter, roleFilter, companyTypeFilter, projectFilter, dateFrom, dateTo])

  const createClient = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const next: Contact = {
      id: uid('contact'),
      name: String(data.get('name') || ''),
      company: String(data.get('company') || ''),
      phone: String(data.get('phone') || ''),
      ...contactFormDetails(data),
      email: String(data.get('email') || ''),
      status: String(data.get('status') || 'פעיל'),
      tags: String(data.get('tags') || '').split(',').map((value) => value.trim()).filter(Boolean),
      notes: String(data.get('notes') || ''),
      createdAt: nowIso(),
    }
    setWorkspace((current) => ({
      ...current,
      contacts: [...current.contacts, next],
      audit: [{ id: uid('audit'), at: nowIso(), actor, action: 'יצירת לקוח', entity: 'לקוח', entityId: next.id }, ...(current.audit || [])],
    }))
    setAdding(false)
    onSelectClient(next.id)
  }

  return <section className="clients-center">
    <div className="client-directory-head">
      <h2>לקוחות</h2>
      {contactAccess.edit && <button type="button" className="secondary" onClick={() => setWorkspace(current => normalizeWorkspaceCategories(current))}>ארגון תגיות ותפקידים</button>}
      {contactAccess.create && <button type="button" className="primary" onClick={() => setAdding(true)}><Plus /> לקוח חדש</button>}
    </div>
    <div className="client-filter-panel card">
      <label className="client-directory-search search-box labeled-search"><span>חיפוש לקוחות</span><div><Search /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="שם, חברה, מייל, טלפון או תגית" aria-label="חיפוש לקוחות" /></div></label>
      <label className="client-filter-field"><span>סטטוס</span><BusinessSelect family="contact_status" label="סינון לפי סטטוס לקוח" value={statusFilter} onValueChange={setStatusFilter} legacy={contactStatuses(workspace)} emptyOption={{value:"הכל",label:"הכל"}} /></label>
      <label className="client-filter-field"><span>תגית</span><BusinessSelect family="contact_tag" label="סינון תגית" value={tagFilter} onValueChange={setTagFilter} legacy={availableTags} emptyOption={{value:"הכל",label:"הכל"}} /></label>
      <label className="client-filter-field"><span>תפקיד</span><BusinessSelect family="contact_role" label="סינון תפקיד" value={roleFilter} onValueChange={setRoleFilter} legacy={contactOptions(workspace.contacts, 'role')} emptyOption={{value:"הכל",label:"הכל"}} /></label>
      <label className="client-filter-field"><span>סוג חברה</span><BusinessSelect family="company_type" label="סינון סוג חברה" value={companyTypeFilter} onValueChange={setCompanyTypeFilter} legacy={contactOptions(workspace.contacts, 'companyType')} emptyOption={{value:"הכל",label:"הכל"}} /></label>
      <label className="client-filter-field"><span>פרויקט</span><select value={projectFilter} onChange={(e) => setProjectFilter(e.target.value)}><option value="הכל">כל הפרויקטים</option><option value="__none__">ללא פרויקט</option>{workspace.projects.map((project) => <option key={project.id} value={project.id}>{project.name} — {project.address || 'כתובת חסרה'}</option>)}</select></label>
      <label className="client-filter-field"><span>נוצר מתאריך</span><input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} /></label>
      <label className="client-filter-field"><span>נוצר עד תאריך</span><input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} /></label>
      <button type="button" className="secondary compact-filter-clear" onClick={() => { setQuery(''); setStatusFilter('הכל'); setTagFilter('הכל'); setRoleFilter('הכל'); setCompanyTypeFilter('הכל'); setProjectFilter('הכל'); setDateFrom(''); setDateTo('') }}>ניקוי סינון</button>
      <span className="filter-count">{rows.length} מתוך {workspace.contacts.length} לקוחות</span>
    </div>
    <ContactTable contacts={rows} onContact={onSelectClient} />
    {adding && <Modal title="לקוח חדש" onClose={() => setAdding(false)}><form className="form-grid" onSubmit={createClient}>
      <Field label="שם"><input name="name" required autoFocus /></Field>
      <Field label="חברה"><input name="company" /></Field>
      <Field label="טלפון"><input name="phone" type="tel" autoComplete="tel" /></Field>
      <Field label="מייל"><input name="email" type="email" autoComplete="email" /></Field>
      <ContactFields contacts={workspace.contacts} /><Field label="סטטוס"><BusinessSelect family="contact_status" label="סטטוס לקוח" name="status" defaultValue="ליד" legacy={contactStatuses(workspace)} /></Field>
      <ContactTags contacts={workspace.contacts} />
      <Field label="הערות"><textarea name="notes" rows={4} /></Field>
      <div className="form-actions"><button className="secondary" type="button" onClick={() => setAdding(false)}>ביטול</button><button className="primary">שמירה</button></div>
    </form></Modal>}
  </section>
}

function ClientWorkspace({ workspace, setWorkspace, onSelectClient, onProject, canEditContacts, canEditProjects, canEditTasks, canEditCommunication, canEditFinance, contactPermissions, projectPermissions, taskPermissions, communicationPermissions, financePermissions, calendarPermissions, filePermissions, isAdmin, actor, clientId }: Props & { clientId: string }) {
  const contactAccess: AreaPermissions = contactPermissions || { view: true, create: canEditContacts, edit: canEditContacts, status: canEditContacts, delete: canEditContacts }
  const projectAccess: AreaPermissions = projectPermissions || { view: true, create: canEditProjects, edit: canEditProjects, status: canEditProjects, delete: canEditProjects }
  const taskAccess: AreaPermissions = taskPermissions || { view: true, create: canEditTasks, edit: canEditTasks, status: canEditTasks, delete: canEditTasks }
  const communicationAccess: AreaPermissions = communicationPermissions || { view: true, create: canEditCommunication, edit: canEditCommunication, status: canEditCommunication, delete: canEditCommunication }
  const financeAccess: AreaPermissions = financePermissions || { view: true, create: canEditFinance, edit: canEditFinance, status: canEditFinance, delete: canEditFinance }
  const calendarAccess: AreaPermissions = calendarPermissions || { view: true, create: false, edit: false, status: false, delete: false }
  const fileAccess: AreaPermissions = filePermissions || { view: true, create: false, edit: false, status: false, delete: false }
  const canUpdateContacts = contactAccess.edit
  const canStatusContacts = contactAccess.status || contactAccess.edit
  const canCreateProjects = projectAccess.create
  const canUpdateProjects = projectAccess.edit
  const canStatusProjects = projectAccess.status || projectAccess.edit
  const canCreateTasks = taskAccess.create
  const canUpdateTasks = taskAccess.edit
  const canStatusTasks = taskAccess.status || taskAccess.edit
  const canCreateCommunication = communicationAccess.create
  const canUpdateCommunication = communicationAccess.edit
  const canDeleteCommunication = communicationAccess.delete
  const canUpdateFinance = financeAccess.edit
  const canStatusFinance = financeAccess.status || financeAccess.edit
  const [tab, setTab] = useState<ClientTab>('overview')
  const [editingClient, setEditingClient] = useState(false)
  const [addingProject, setAddingProject] = useState(false)
  const [addingTask, setAddingTask] = useState(false)
  const [addingQuote, setAddingQuote] = useState(false)
  const [addingNoteKind, setAddingNoteKind] = useState<ClientNote['kind'] | null>(null)
  const [editingNote, setEditingNote] = useState<ClientNote | null>(null)
  const [editingTask, setEditingTask] = useState<Task | null>(null)
  const [scheduleError, setScheduleError] = useState('')
  const canEditAnything = canUpdateContacts || canStatusContacts || canCreateProjects || canUpdateProjects || canStatusProjects || canCreateTasks || canUpdateTasks || canStatusTasks || canCreateCommunication || canUpdateCommunication || canDeleteCommunication || canUpdateFinance || canStatusFinance
  const contact = workspace.contacts.find((item) => item.id === clientId)

  if (!contact) return <section className="card"><EmptyState title="הלקוח לא נמצא" text="ייתכן שהלקוח נמחק או שהמידע השתנה." action={<button type="button" className="secondary" onClick={() => onSelectClient(null)}>חזרה ללקוחות</button>} /></section>

  const projects = workspace.projects.filter((project) => (project.clientIds.includes(contact.id) || project.contactIds?.includes(contact.id)))
  const projectIds = new Set(projects.map((project) => project.id))
  const tasks = workspace.tasks.filter((task) => task.projectId && projectIds.has(task.projectId))
  const openTasks = tasks.filter((task) => !['בוצע', 'סגור'].includes(task.status))
  const events = workspace.events.filter((event) => event.projectId && projectIds.has(event.projectId))
  const files = workspace.files.filter((file) => file.projectId && projectIds.has(file.projectId))
  const quotes = workspace.quotes.filter((quote) => quote.contactId === contact.id || (quote.projectId && projectIds.has(quote.projectId)))
  const notes = (workspace.clientNotes || []).filter((note) => note.contactId === contact.id)
  const relevantIds = new Set<string>([contact.id, ...projects.map((project) => project.id), ...tasks.map((task) => task.id)])
  const clientAudit = (workspace.audit || []).filter((entry) => entry.entityId ? relevantIds.has(entry.entityId) : false)

  const patchContact = (patch: Partial<Contact>) => setWorkspace((current) => ({
    ...current,
    contacts: current.contacts.map((item) => item.id === contact.id ? { ...item, ...patch } : item),
  }))

  const patchProject = (id: string, patch: Partial<Project>) => setWorkspace((current) => ({
    ...current,
    projects: current.projects.map((item) => item.id === id ? { ...item, ...patch } : item),
  }))

  const patchTask = (id: string, patch: Partial<Task>) => setWorkspace((current) => ({
    ...current,
    tasks: current.tasks.map((item) => item.id === id ? { ...item, ...patch } : item),
  }))

  const audit = (current: Workspace, action: string, entity: string, entityId: string): Workspace => ({
    ...current,
    audit: [{ id: uid('audit'), at: nowIso(), actor, action, entity, entityId }, ...(current.audit || [])].slice(0, 1000),
  })

  const saveClient = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!canUpdateContacts) return
    const data = new FormData(event.currentTarget)
    const next = {
      name: String(data.get('name') || ''),
      company: String(data.get('company') || ''),
      phone: String(data.get('phone') || ''),
      ...contactFormDetails(data),
      email: String(data.get('email') || ''),
      status: String(data.get('status') || 'פעיל'),
      tags: String(data.get('tags') || '').split(',').map((value) => value.trim()).filter(Boolean),
      notes: String(data.get('notes') || ''),
    }
    setWorkspace((current) => audit({ ...current, contacts: current.contacts.map((item) => item.id === contact.id ? { ...item, ...next } : item) }, 'עריכת פרטי לקוח', 'לקוח', contact.id))
    setEditingClient(false)
  }

  const createProject = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!canCreateProjects) return
    const data = new FormData(event.currentTarget)
    const address = String(data.get('address') || '').trim()
    if (!address) return
    const project: Project = {
      id: uid('project'),
      name: String(data.get('name') || '').trim(),
      address,
      clientIds: [contact.id],
      managerId: String(data.get('managerId') || '') || undefined,
      status: String(data.get('status') || 'בתכנון') as ProjectStatus,
      startDate: String(data.get('startDate') || '') || undefined,
      targetDate: String(data.get('targetDate') || '') || undefined,
      progress: 0,
      notes: String(data.get('notes') || ''),
      createdAt: nowIso(),
    }
    setWorkspace((current) => audit({ ...current, projects: [...current.projects, project] }, 'יצירת פרויקט ללקוח', 'פרויקט', project.id))
    setAddingProject(false)
  }

  const createTask = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!canCreateTasks) return
    const data = new FormData(event.currentTarget)
    const task: Task = {
      id: uid('task'),
      projectId: String(data.get('projectId') || '') || undefined,
      title: String(data.get('title') || ''),
      description: String(data.get('description') || ''),
      assigneeId: String(data.get('assigneeId') || '') || undefined,
      externalContactId: String(data.get('externalContactId') || '') || undefined,
      professionId: String(data.get('professionId') || '') || undefined,
      status: String(data.get('status') || workspace.taskStatuses[0] || 'טרם התחיל'),
      priority: String(data.get('priority') || 'רגילה') as Task['priority'],
      startDate: String(data.get('startDate') || '') || undefined,
      dueDate: String(data.get('dueDate') || '') || undefined,
      scheduledTime: String(data.get('scheduledTime') || '') || undefined,
      followUpDate: String(data.get('followUpDate') || '') || undefined,
      colorTag: String(data.get('colorTag') || '') || undefined,
      custom: {},
      order: workspace.tasks.length + 1,
      createdAt: nowIso(),
    }
    try { Object.assign(task,taskDeadlineFields(task.dueDate,String(data.get('dueTime') || ''),workspace.settings.timeZone)) } catch(error) { setScheduleError((error as Error).message); return }
    if (task.scheduledTime) {
      try { jerusalemInstant(task.startDate || task.dueDate || task.followUpDate || '', task.scheduledTime) } catch (e) { setScheduleError((e as Error).message); return }
    }
    setScheduleError('')
    setWorkspace((current) => audit({ ...current, tasks: [...current.tasks, task] }, 'יצירת משימה מכרטיס לקוח', 'משימה', task.id))
    setAddingTask(false)
  }

  const saveNote = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (editingNote ? !canUpdateCommunication : !canCreateCommunication) return
    const data = new FormData(event.currentTarget)
    const body = String(data.get('body') || '').trim()
    if (!body) return
    const projectId = String(data.get('projectId') || '') || undefined
    if (editingNote) {
      setWorkspace((current) => audit({
        ...current,
        clientNotes: (current.clientNotes || []).map((note) => note.id === editingNote.id ? { ...note, body, projectId } : note),
      }, editingNote.kind === 'message' ? 'עריכת הודעה פנימית' : 'עריכת עדכון ציר זמן', editingNote.kind === 'message' ? 'הודעה פנימית' : 'ציר זמן', editingNote.id))
      setEditingNote(null)
      return
    }
    if (!addingNoteKind) return
    const note: ClientNote = { id: uid('client-note'), contactId: contact.id, projectId, kind: addingNoteKind, body, createdAt: nowIso(), createdBy: actor }
    setWorkspace((current) => audit({ ...current, clientNotes: [note, ...(current.clientNotes || [])] }, note.kind === 'message' ? 'הוספת הודעה פנימית' : 'הוספת עדכון ציר זמן', note.kind === 'message' ? 'הודעה פנימית' : 'ציר זמן', note.id))
    setAddingNoteKind(null)
  }

  const saveTaskDetails = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!editingTask || (!canUpdateTasks && !canStatusTasks)) return
    const data = new FormData(event.currentTarget)
    const status = String(data.get('status') || editingTask.status)
    if (!canUpdateTasks) {
      setWorkspace((current) => audit({
        ...current,
        tasks: current.tasks.map((task) => task.id === editingTask.id ? {
          ...task,
          status,
          completedAt: ['בוצע', 'סגור'].includes(status) ? (task.completedAt || nowIso()) : undefined,
        } : task),
      }, 'שינוי סטטוס משימה מכרטיס לקוח', 'משימה', editingTask.id))
      setEditingTask(null)
      return
    }
    const custom = { ...editingTask.custom }
    workspace.taskColumns.filter((column) => column.key.startsWith('custom.')).forEach((column) => {
      custom[column.key.slice(7)] = String(data.get(`custom-${column.id}`) || '')
    })
    const next: Partial<Task> = {
      projectId: String(data.get('projectId') || '') || undefined,
      title: String(data.get('title') || '').trim(),
      description: String(data.get('description') || '').trim() || undefined,
      assigneeId: String(data.get('assigneeId') || '') || undefined,
      externalContactId: String(data.get('externalContactId') || '') || undefined,
      professionId: String(data.get('professionId') || '') || undefined,
      status,
      priority: String(data.get('priority') || 'רגילה') as Task['priority'],
      startDate: String(data.get('startDate') || '') || undefined,
      dueDate: String(data.get('dueDate') || '') || undefined,
      followUpDate: String(data.get('followUpDate') || '') || undefined,
      scheduledTime: String(data.get('scheduledTime') || '') || undefined,
      emailTo: String(data.get('emailTo') || '') || undefined,
      colorTag: String(data.get('colorTag') || '') || undefined,
      custom,
      completedAt: ['בוצע', 'סגור'].includes(status) ? (editingTask.completedAt || nowIso()) : undefined,
    }
    try { Object.assign(next,taskDeadlineFields(next.dueDate,String(data.get('dueTime') || ''),editingTask.dueTimeZone || workspace.settings.timeZone)) } catch(error) { setScheduleError((error as Error).message); return }
    if (next.scheduledTime) {
      try { jerusalemInstant(next.startDate || next.dueDate || next.followUpDate || '', next.scheduledTime) } catch (e) { setScheduleError((e as Error).message); return }
    }
    setScheduleError('')
    setWorkspace((current) => audit({ ...current, tasks: current.tasks.map((task) => task.id === editingTask.id ? { ...task, ...next } : task) }, 'עריכת משימה מכרטיס לקוח', 'משימה', editingTask.id))
    setEditingTask(null)
  }

  const removeNote = (note: ClientNote) => {
    if (!canDeleteCommunication || !confirmDelete(note.kind === 'message' ? 'ההודעה' : 'העדכון')) return
    setWorkspace((current) => audit({ ...current, clientNotes: (current.clientNotes || []).filter((item) => item.id !== note.id) }, note.kind === 'message' ? 'מחיקת הודעה פנימית' : 'מחיקת עדכון ציר זמן', note.kind === 'message' ? 'הודעה פנימית' : 'ציר זמן', note.id))
  }

  const tabs: { id: ClientTab; label: string; icon: typeof LayoutDashboard }[] = [
    { id: 'overview', label: 'סקירה', icon: LayoutDashboard },
    ...(projectAccess.view ? [{ id: 'projects' as ClientTab, label: 'פרויקטים', icon: FolderKanban }] : []),
    ...(taskAccess.view ? [{ id: 'tasks' as ClientTab, label: 'משימות', icon: ListChecks }] : []),
    ...((communicationAccess.view || calendarAccess.view || taskAccess.view) ? [{ id: 'timeline' as ClientTab, label: 'ציר זמן', icon: CalendarDays }] : []),
    ...(communicationAccess.view ? [{ id: 'messages' as ClientTab, label: 'תקשורת', icon: Mail }] : []),
    ...(fileAccess.view ? [{ id: 'files' as ClientTab, label: 'קבצים', icon: FileText }] : []),
    ...(financeAccess.view ? [{ id: 'finance' as ClientTab, label: 'כספים', icon: BarChart3 }] : []),
    ...(isAdmin ? [{ id: 'activity' as ClientTab, label: 'פעילות', icon: ListChecks }] : []),
  ]

  const timeline = [
    ...notes.filter((note) => note.kind === 'timeline').map((note) => ({ id: note.id, at: note.createdAt, title: 'עדכון פנימי', text: note.body, type: 'note' as const, note })),
    ...events.map((event) => ({ id: event.id, at: event.start, title: event.title, text: `${dateTimeLabel(event.start)}${event.location ? ` · ${event.location}` : ''}`, type: 'event' as const })),
    ...tasks.filter((task) => task.followUpDate || task.dueDate).map((task) => ({ id: task.id, at: task.followUpDate || task.dueDate || task.createdAt, title: task.title, text: `${task.status} · ${workspace.projects.find((project) => project.id === task.projectId)?.name || ''}`, type: 'task' as const })),
  ].sort((a, b) => String(b.at).localeCompare(String(a.at)))

  return <section className="client-workspace">
    <header className="client-workspace-header card">
      <button type="button" className="back-button" onClick={() => onSelectClient(null)}><ArrowRight /> לקוחות</button>
      <div className="client-title-row">
        <div className="client-identity"><span className="avatar large">{contact.name.slice(0, 2)}</span><div><h1><bdi>{contact.name}</bdi></h1><p><bdi>{contact.company || 'לקוח פרטי'}</bdi> · <bdi dir="ltr">{contact.phone || 'ללא טלפון'}</bdi> · <bdi dir="ltr">{contact.email || 'ללא מייל'}</bdi></p></div></div>
        <div className="client-header-actions">{contactAccess.delete && <DeleteButton label="מחיקת לקוח" message={`למחוק את הלקוח "${contact.name}"? ההודעות הפנימיות שלו יימחקו. פרויקטים והצעות יישמרו ללא שיוך ללקוח.`} onConfirm={() => setWorkspace((current) => deleteContact(current, contact.id))} />}{canUpdateContacts && <SaveButton />}{canStatusContacts ? <BusinessSelect family="contact_status" label="סטטוס לקוח" className="compact-select" value={contact.status} legacy={contactStatuses(workspace)} onValueChange={value => patchContact({status:value})} /> : <Chip tone={contact.status === 'פעיל' ? 'good' : contact.status === 'ליד' ? 'brand' : 'neutral'}>{contact.status}</Chip>}{canUpdateContacts && <button type="button" className="primary client-edit-button" onClick={() => setEditingClient(true)}><Settings2 /> עריכת לקוח</button>}</div>
      </div>
      {!canEditAnything && <div className="read-only-banner">צפייה בלבד</div>}
      <nav className="client-tabs" role="tablist" aria-label="חלקי כרטיס הלקוח">{tabs.map((item) => { const Icon = item.icon; return <button type="button" role="tab" aria-selected={tab === item.id} key={item.id} className={tab === item.id ? 'active' : ''} onClick={() => setTab(item.id)}><Icon /><span>{item.label}</span></button> })}</nav>
    </header>

    {tab === 'overview' && <div className="client-overview-grid">
      <section className="card client-metrics">
        {projectAccess.view && <button type="button" onClick={() => setTab('projects')}><small>פרויקטים</small><strong>{projects.length}</strong><span>{projects.filter((project) => project.status === 'בביצוע').length} בביצוע</span></button>}
        {taskAccess.view && <button type="button" onClick={() => setTab('tasks')}><small>משימות</small><strong>{openTasks.length}</strong><span>{openTasks.filter((task) => task.priority === 'דחופה' || task.status === 'דורש מעקב').length} דורשות טיפול</span></button>}
        {calendarAccess.view && <button type="button" onClick={() => setTab('timeline')}><small>אירועים</small><strong>{events.length}</strong><span>{events.filter((event) => new Date(event.start).getTime() > Date.now()).length} עתידיים</span></button>}
        {fileAccess.view && <button type="button" onClick={() => setTab('files')}><small>קבצים</small><strong>{files.length}</strong><span>{financeAccess.view ? `${quotes.length} מסמכים כספיים` : 'מסמכי פרויקט'}</span></button>}
      </section>
      <section className="card"><div className="card-head"><h2>פרטי קשר</h2>{canUpdateContacts && <button type="button" className="secondary" onClick={() => setEditingClient(true)}>עריכה</button>}</div><div className="client-detail-list"><div><span>טלפון</span><strong>{contact.phone ? <a href={`tel:${contact.phone}`}>{contact.phone}</a> : '—'}</strong></div><div><span>מייל</span><strong>{contact.email ? <button type="button" className="text-button" onClick={() => setTab('messages')}>{contact.email}</button> : '—'}</strong></div><div><span>חברה</span><strong>{contact.company || '—'}</strong></div>{contactFields.map(([key, label]) => contact[key] && <div key={key}><span>{label}</span><strong>{key === 'mobile' ? <a href={`tel:${contact[key]}`}>{contact[key]}</a> : contact[key]}</strong></div>)}{Object.entries(contact.importDetails || {}).map(([label, value]) => <div key={label}><span>{label}</span><strong>{value}</strong></div>)}<div><span>תגיות</span><strong>{contact.tags.length ? contact.tags.join(', ') : '—'}</strong></div></div>{contact.notes && <div className="client-notes-block"><strong>הערות</strong><p>{contact.notes}</p></div>}</section>
      {projectAccess.view && <section className="card"><div className="card-head"><h2>פרויקטים</h2>{canCreateProjects && <button type="button" className="primary" onClick={() => setAddingProject(true)}><Plus /> פרויקט</button>}</div><div className="compact-project-list">{projects.slice(0, 5).map((project) => <button key={project.id} onClick={() => onProject(project.id)}><div><strong>{project.name}</strong><small>{project.address || 'ללא כתובת'}</small></div><Chip tone={project.status === 'בביצוע' ? 'good' : 'brand'}>{project.status}</Chip></button>)}{!projects.length && <EmptyState title="אין פרויקטים ללקוח" text="ניתן ליצור פרויקט ישירות מכרטיס הלקוח." />}</div></section>}
      {taskAccess.view && <section className="card"><div className="card-head"><h2>לטיפול</h2></div><div className="compact-task-list">{openTasks.slice(0, 6).map((task) => <button type="button" key={task.id} onClick={() => setEditingTask(task)}><div><strong>{task.title}</strong><small>{workspace.projects.find((project) => project.id === task.projectId)?.name || ''}</small></div><Chip tone={task.priority === 'דחופה' || task.status === 'דורש מעקב' ? 'bad' : 'brand'}>{task.status}</Chip></button>)}{!openTasks.length && <div className="table-empty">אין משימות פתוחות.</div>}</div></section>}
    </div>}

    {tab === 'projects' && projectAccess.view && <section className="card"><div className="card-head"><h2>פרויקטים</h2>{canCreateProjects && <button type="button" className="primary" onClick={() => setAddingProject(true)}><Plus /> פרויקט חדש</button>}</div><div className="client-project-list">{canUpdateProjects && <details><summary>שיוך איש הקשר לפרויקטים נוספים</summary>{workspace.projects.map(project => <label key={project.id}><input type="checkbox" checked={project.contactIds?.includes(contact.id) || false} onChange={event => patchProject(project.id, { contactIds: event.target.checked ? [...(project.contactIds || []), contact.id] : project.contactIds?.filter(id => id !== contact.id) })} />{project.name}{project.clientIds.includes(contact.id) ? ' · גם לקוח הפרויקט' : ''}</label>)}</details>}{projects.map((project) => <article key={project.id}>
      <div className="client-project-main"><div><span className="project-site-label">פרויקט</span><strong>{project.name || 'פרויקט בנייה'}</strong><small className="client-project-address">{project.address || 'חסרה כתובת'}</small></div><button type="button" className="secondary" onClick={() => onProject(project.id)}><FolderKanban /> פתיחה</button></div>
      <div className="client-project-fields">
        {canStatusProjects ? <label>סטטוס<BusinessSelect family="project_status" label="סטטוס פרויקט" value={project.status} legacy={projectStatuses(workspace)} onValueChange={value => patchProject(project.id, { status: value as ProjectStatus })} /></label> : <div><span>סטטוס</span><strong>{project.status}</strong></div>}
        {canUpdateProjects ? <label>התקדמות<input type="number" min="0" max="100" value={project.progress} onChange={(e) => patchProject(project.id, { progress: Math.max(0, Math.min(100, Number(e.target.value))) })} /></label> : <div><span>התקדמות</span><strong>{project.progress}%</strong></div>}
        {canUpdateProjects ? <label>יעד<input type="date" value={project.targetDate || ''} onChange={(e) => patchProject(project.id, { targetDate: e.target.value || undefined })} /></label> : <div><span>יעד</span><strong>{dateLabel(project.targetDate)}</strong></div>}
      </div>
    </article>)}{!projects.length && <EmptyState title="אין פרויקטים" text="הלקוח עדיין לא משויך לפרויקט." />}</div></section>}

    {tab === 'tasks' && taskAccess.view && <section className="card"><div className="card-head"><h2>משימות</h2>{canCreateTasks && projects.length > 0 && <button type="button" className="primary" onClick={() => setAddingTask(true)}><Plus /> משימה חדשה</button>}</div><div className="client-task-table">{tasks.map((task) => <article key={task.id} style={{ borderInlineStartColor: clientTaskColor(task.colorTag).hex }}>
      <div className="client-task-title"><span>שם משימה{task.scheduledTime && <> · שעה <bdi dir="ltr">{task.scheduledTime}</bdi></>}</span>{canUpdateTasks ? <input aria-label={`שם משימה ${task.title}`} value={task.title} onChange={(e) => patchTask(task.id, { title: e.target.value })} /> : <strong>{task.title}</strong>}<small>{workspace.projects.find((project) => project.id === task.projectId)?.name || 'ללא פרויקט'}</small><button type="button" className="text-button" onClick={() => setEditingTask(task)}>כל הפרטים</button></div>
      <label className="inline-control-label"><span>סטטוס</span>{canStatusTasks ? <CreatableSelect label="סטטוס" value={task.status} options={textChoices(workspace.taskStatuses)} onValueChange={value => patchTask(task.id, { status: value })} onCreate={canCreateTasks && canUpdateTasks ? name => { setWorkspace(current => createTaskStatus(current, name)); return name } : undefined} /> : <Chip tone={task.status === 'דורש מעקב' ? 'bad' : 'brand'}>{task.status}</Chip>}</label>
      <label className="inline-control-label"><span>אחראי</span>{canUpdateTasks ? <select value={task.assigneeId || ''} onChange={(e) => patchTask(task.id, { assigneeId: e.target.value || undefined })}><option value="">ללא אחראי</option>{workspace.team.filter((member) => member.active).map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}</select> : <span>{workspace.team.find((member) => member.id === task.assigneeId)?.name || 'ללא אחראי'}</span>}</label>
      <label className="inline-control-label"><span>מעקב</span>{canUpdateTasks ? <input type="date" value={task.followUpDate || ''} onChange={(e) => patchTask(task.id, { followUpDate: e.target.value || undefined })} /> : <span>{dateLabel(task.followUpDate || task.dueDate)}</span>}</label>
      <label className="inline-control-label color-label"><span>צבע</span>{canUpdateTasks ? <select value={task.colorTag || ''} onChange={(e) => patchTask(task.id, { colorTag: e.target.value || undefined })}>{CLIENT_TASK_COLORS.map((item) => <option key={item.id || 'none'} value={item.id}>{item.label}</option>)}</select> : <span className="color-readonly"><i style={{ backgroundColor: clientTaskColor(task.colorTag).hex }} />{clientTaskColor(task.colorTag).label}</span>}</label>
    </article>)}{!tasks.length && <EmptyState title="אין משימות ללקוח" text={projects.length ? 'הוסיפו משימה לאחד הפרויקטים.' : 'כדי ליצור משימה ללקוח יש ליצור קודם פרויקט.'} />}</div></section>}

    {tab === 'timeline' && calendarAccess.view && <ContactCalendar key={contact.id} contacts={[contact]} />}
    {tab === 'timeline' && (communicationAccess.view || calendarAccess.view || taskAccess.view) && <section className="card"><div className="card-head"><h2>ציר זמן</h2>{canCreateCommunication && <button type="button" className="primary" onClick={() => setAddingNoteKind('timeline')}><Plus /> עדכון</button>}</div><div className="client-timeline">{timeline.map((item) => <article key={`${item.type}-${item.id}`}><span className={`timeline-dot ${item.type}`} /><div><small>{dateTimeLabel(item.at)}</small><strong>{item.title}</strong><p>{item.text}</p>{item.type === 'note' && (canUpdateCommunication || canDeleteCommunication) && <div className="timeline-actions">{canUpdateCommunication && <button type="button" className="text-button" onClick={() => setEditingNote(item.note)}>עריכה</button>}{canDeleteCommunication && <button type="button" className="text-button danger-text" onClick={() => removeNote(item.note)}>מחיקה</button>}</div>}</div></article>)}{!timeline.length && <EmptyState title="ציר הזמן ריק" text="הוסיפו עדכון או צרו משימות ואירועים בפרויקטים." />}</div></section>}

    {tab === 'messages' && communicationAccess.view && <ContactMail key={contact.id} contacts={[contact]} canSend={canCreateCommunication} files={files} />}
    {tab === 'messages' && communicationAccess.view && <div className="client-message-grid">
      <section className="card"><div className="card-head"><h2>הודעות פנימיות</h2>{canCreateCommunication && <button type="button" className="primary" onClick={() => setAddingNoteKind('message')}><Plus /> הודעה</button>}</div><div className="internal-message-list">{notes.filter((note) => note.kind === 'message').map((note) => <article key={note.id}><header><strong>{note.createdBy}</strong><span>{dateTimeLabel(note.createdAt)}</span></header><p>{note.body}</p>{note.projectId && <small>{workspace.projects.find((project) => project.id === note.projectId)?.name}</small>}{(canUpdateCommunication || canDeleteCommunication) && <footer>{canUpdateCommunication && <button type="button" className="text-button" onClick={() => setEditingNote(note)}>עריכה</button>}{canDeleteCommunication && <button type="button" className="text-button danger-text" onClick={() => removeNote(note)}>מחיקה</button>}</footer>}</article>)}{!notes.some((note) => note.kind === 'message') && <div className="table-empty">אין עדיין הודעות פנימיות.</div>}</div></section>
      <section className="card"><div className="card-head"><h2>משימות עם נמען</h2></div><div className="communication-list">{tasks.filter((task) => task.emailTo).map((task) => <article key={task.id}><div><Mail /><span><strong>{task.title}</strong><small>{task.emailTo || 'ללא כתובת'}</small></span></div>{task.projectId && <button type="button" className="secondary" onClick={() => onProject(task.projectId!)}>פתיחה</button>}</article>)}{!tasks.some((task) => task.emailTo) && <div className="table-empty">אין משימות עם כתובת נמען.</div>}</div></section>
    </div>}

    {tab === 'files' && fileAccess.view && <section className="card"><div className="card-head"><h2>קבצים</h2></div><div className="client-file-list">{files.map((file) => <StoredFileLink key={file.id} file={file}><span className="file-icon"><FileText /></span><div><strong>{file.name}</strong><small>{workspace.projects.find((project) => project.id === file.projectId)?.name || ''} · {dateLabel(file.uploadedAt)}</small></div><ExternalLink /></StoredFileLink>)}{!files.length && <EmptyState title="אין קבצים" text="קבצים שיועלו לפרויקטים של הלקוח יופיעו כאן אוטומטית." />}</div></section>}

    {tab === 'finance' && financeAccess.view && <section className="card"><div className="card-head"><h2>כספים</h2>{financeAccess.create && <button type="button" className="primary" onClick={()=>setAddingQuote(true)}><Plus />מסמך פיננסי חדש</button>}</div><div className="client-finance-list">{quotes.map((quote) => <article key={quote.id}><div><strong>{quote.title}</strong><small>{quote.number} · {workspace.projects.find((project) => project.id === quote.projectId)?.name || contact.name}</small></div><b>{money(quote.amount)}</b>{canUpdateFinance ? <label className="inline-control-label"><span>שולם</span><input type="number" min="0" value={quote.paidAmount} onChange={(e) => setWorkspace((current) => ({ ...current, quotes: current.quotes.map((item) => item.id === quote.id ? { ...item, paidAmount: Number(e.target.value) } : item) }))} /></label> : <span>שולם {money(quote.paidAmount)}</span>}{financeAccess.delete && <DeleteButton message={`למחוק את המסמך הכספי "${quote.title}"?`} onConfirm={() => setWorkspace((current) => ({ ...current, quotes: current.quotes.filter((item) => item.id !== quote.id) }))} />}{canStatusFinance ? <label className="inline-control-label"><span>סטטוס תשלום</span><BusinessSelect family="quote_status" label="סטטוס חיוב" value={quote.status} legacy={workspace.quotes.map(quote => quote.status)} onValueChange={value => setWorkspace(current => ({...current,quotes:current.quotes.map(item => item.id===quote.id ? {...item,status:value as typeof quote.status} : item)}))} /></label> : <Chip tone={quote.status === 'שולמה' ? 'good' : 'brand'}>{quote.status}</Chip>}</article>)}{!quotes.length && <EmptyState title="אין מסמכים כספיים" text="מסמכים שמקושרים ללקוח או לפרויקט שלו יופיעו כאן." />}</div></section>}

    {addingQuote && financeAccess.create && <Modal title="מסמך פיננסי חדש" onClose={()=>setAddingQuote(false)}><form className="form-grid" onSubmit={event=>{
      event.preventDefault(); const data=new FormData(event.currentTarget);const title=String(data.get('title')||'').trim();const amount=Number(data.get('amount'));if(!title||!Number.isFinite(amount)||amount<0)return
      const quote: Quote={id:uid('quote'),contactId:contact.id,projectId:String(data.get('projectId')||'')||undefined,title,number:String(data.get('number')||'').trim()||`Q-${Date.now()}`,amount,paidAmount:0,status:String(data.get('status')||'טיוטה') as Quote['status'],issuedAt:new Date().toISOString().slice(0,10)}
      setWorkspace(current=>({...current,quotes:[...current.quotes,quote]}));setAddingQuote(false)
    }}>
      <Field label="כותרת"><input name="title" required /></Field><Field label="מספר מסמך"><input name="number" /></Field><Field label="סכום"><input name="amount" type="number" min="0" step="0.01" required /></Field>
      <Field label="פרויקט"><LinkedRecordSelect family="project" label="פרויקט" workspace={workspace} setWorkspace={setWorkspace} contactId={contact.id} name="projectId" emptyOption={{value:"",label:"ללא פרויקט"}} /></Field>
      <Field label="סטטוס"><BusinessSelect family="quote_status" label="סטטוס חיוב" name="status" defaultValue="טיוטה" legacy={workspace.quotes.map(quote=>quote.status)} /></Field>
      <div className="form-actions"><button type="button" className="secondary" onClick={()=>setAddingQuote(false)}>ביטול</button><button type="submit" className="primary">שמירה</button></div>
    </form></Modal>}

    {tab === 'activity' && isAdmin && <section className="card"><div className="card-head"><h2>פעילות</h2></div><div className="client-audit-list">{clientAudit.map((entry) => <article key={entry.id}><span><ListChecks /></span><div><strong>{entry.action}</strong><small>{entry.actor} · {entry.entity} · {dateTimeLabel(entry.at)}</small></div></article>)}{!clientAudit.length && <div className="table-empty">אין עדיין רשומות פעילות ללקוח הזה.</div>}</div></section>}

    {canUpdateContacts && editingClient && <Modal title="עריכת לקוח" onClose={() => setEditingClient(false)}><form className="form-grid" onSubmit={saveClient}>
      <Field label="שם"><input name="name" required defaultValue={contact.name} /></Field>
      <Field label="חברה"><input name="company" defaultValue={contact.company} /></Field>
      <Field label="טלפון"><input name="phone" type="tel" autoComplete="tel" defaultValue={contact.phone} /></Field>
      <Field label="מייל"><input name="email" type="email" autoComplete="email" defaultValue={contact.email} /></Field>
      <ContactFields contact={contact} contacts={workspace.contacts} /><Field label="סטטוס"><BusinessSelect family="contact_status" label="סטטוס לקוח" name="status" defaultValue={contact.status} legacy={contactStatuses(workspace)} /></Field>
      <ContactTags contact={contact} contacts={workspace.contacts} />
      <Field label="הערות"><textarea name="notes" rows={5} defaultValue={contact.notes} /></Field>
      <div className="form-actions"><button className="secondary" type="button" onClick={() => setEditingClient(false)}>ביטול</button><button className="primary">שמירה</button></div>
    </form></Modal>}

    {canCreateProjects && addingProject && <Modal title="פרויקט חדש ללקוח" onClose={() => setAddingProject(false)} wide><form className="form-grid two-col" onSubmit={createProject}>
      <Field label="שם הפרויקט"><input name="name" required /></Field><Field label="כתובת *" hint="שדה חובה — התחילו להקליד ובחרו מההצעות"><AddressAutocomplete name="address" required existingAddresses={workspace.projects.map((item) => item.address)} placeholder="רחוב, מספר, עיר" /></Field>
      <ContactFields contacts={workspace.contacts} /><Field label="סטטוס"><BusinessSelect family="project_status" label="סטטוס פרויקט" name="status" defaultValue="בתכנון" legacy={projectStatuses(workspace)} /></Field>
      <Field label="מנהל פרויקט"><select name="managerId"><option value="">לא משויך</option>{workspace.team.filter((member) => member.active).map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}</select></Field>
      <Field label="תאריך התחלה"><input name="startDate" type="date" /></Field><Field label="יעד"><input name="targetDate" type="date" /></Field>
      <Field label="הערות"><textarea name="notes" rows={4} /></Field>
      <div className="form-actions full"><button className="secondary" type="button" onClick={() => setAddingProject(false)}>ביטול</button><button className="primary">יצירת פרויקט</button></div>
    </form></Modal>}

    {canCreateTasks && addingTask && <Modal title="משימה חדשה" onClose={() => setAddingTask(false)}><form className="form-grid" onSubmit={createTask}>
      <Field label="פרויקט"><CreatableSelect label="פרויקט" name="projectId" required emptyOption={{ value: '', label: 'בחירת פרויקט' }} options={projects.map(project => ({ value: project.id, label: `${project.name} — ${project.address || 'כתובת חסרה'}` }))} extraFields={[{ key: 'address', label: 'כתובת הפרויקט', required: true }]} onCreate={canCreateProjects ? (name, details) => { const id = uid('project'); setWorkspace(current => ({ ...current, projects: [...current.projects, { id, name, address: details.address.trim(), clientIds: [contact.id], status: 'בתכנון', progress: 0, createdAt: nowIso() }] })); return id } : undefined} /></Field>
      <Field label="משימה"><input name="title" required /></Field>
      <Field label="סטטוס"><CreatableSelect label="סטטוס" name="status" defaultValue={workspace.taskStatuses[0] || 'טרם התחיל'} options={textChoices(workspace.taskStatuses)} onCreate={canCreateTasks && canUpdateTasks ? name => { setWorkspace(current => createTaskStatus(current, name)); return name } : undefined} /></Field>
      <Field label="עדיפות"><BusinessSelect family="priority" label="עדיפות" legacy={workspace.tasks.map(task => task.priority)} name="priority" /></Field>
      <Field label="צבע / קטלוג"><select name="colorTag"><option value="">ללא צבע</option>{CLIENT_TASK_COLORS.filter((item) => item.id).map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></Field>
      <Field label="אחראי"><select name="assigneeId"><option value="">ללא אחראי</option>{workspace.team.filter((member) => member.active).map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}</select></Field>
      <ClientTaskAssociation workspace={workspace} setWorkspace={setWorkspace} contactId={contact.id} canCreateContact={contactAccess.create} canCreateProfession={canCreateTasks} />
      <Field label="תאריך התחלה"><input name="startDate" type="date" /></Field>
      <Field label="תאריך סיום"><input name="dueDate" type="date" /></Field><Field label="שעת יעד"><input name="dueTime" type="time" /></Field>
      <Field label="שעה"><input name="scheduledTime" type="time" /></Field>
      {scheduleError && <p role="alert">{scheduleError}</p>}
      <Field label="מועד מעקב"><input name="followUpDate" type="date" /></Field>
      <Field label="תיאור"><textarea name="description" rows={4} /></Field>
      <div className="form-actions"><button className="secondary" type="button" onClick={() => setAddingTask(false)}>ביטול</button><button className="primary">שמירה</button></div>
    </form></Modal>}

    {editingTask && <Modal title={(canUpdateTasks || canStatusTasks) ? 'פרטי משימה ועריכה' : 'פרטי משימה'} onClose={() => setEditingTask(null)} wide><form className="form-grid two-col" onSubmit={saveTaskDetails}>
      <Field label="פרויקט"><CreatableSelect label="פרויקט" name="projectId" defaultValue={editingTask.projectId || ''} disabled={!canUpdateTasks} emptyOption={{ value: '', label: 'ללא פרויקט' }} options={projects.map(project => ({ value: project.id, label: `${project.name} — ${project.address || 'כתובת חסרה'}` }))} extraFields={[{ key: 'address', label: 'כתובת הפרויקט', required: true }]} onCreate={canCreateProjects && canUpdateTasks ? (name, details) => { const id = uid('project'); setWorkspace(current => ({ ...current, projects: [...current.projects, { id, name, address: details.address.trim(), clientIds: [contact.id], status: 'בתכנון', progress: 0, createdAt: nowIso() }] })); return id } : undefined} /></Field>
      <Field label="שם המשימה"><input name="title" required defaultValue={editingTask.title} disabled={!canUpdateTasks} /></Field>
      <Field label="סטטוס"><CreatableSelect label="סטטוס" name="status" defaultValue={editingTask.status} disabled={!canStatusTasks} options={textChoices(workspace.taskStatuses)} onCreate={canCreateTasks && canUpdateTasks ? name => { setWorkspace(current => createTaskStatus(current, name)); return name } : undefined} /></Field>
      <Field label="עדיפות"><BusinessSelect family="priority" label="עדיפות" legacy={workspace.tasks.map(task => task.priority)} name="priority" defaultValue={editingTask.priority} disabled={!canUpdateTasks} /></Field>
      <Field label="צבע / קטלוג"><select name="colorTag" defaultValue={editingTask.colorTag || ''} disabled={!canUpdateTasks}>{CLIENT_TASK_COLORS.map((item) => <option key={item.id || 'none'} value={item.id}>{item.label}</option>)}</select></Field>
      <Field label="אחראי"><select name="assigneeId" defaultValue={editingTask.assigneeId || ''} disabled={!canUpdateTasks}><option value="">ללא אחראי</option>{workspace.team.filter((member) => member.active).map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}</select></Field>
      <ClientTaskAssociation workspace={workspace} setWorkspace={setWorkspace} task={editingTask} canCreateContact={contactAccess.create} canCreateProfession={canUpdateTasks} disabled={!canUpdateTasks} />
      <Field label="תאריך התחלה"><input name="startDate" type="date" defaultValue={editingTask.startDate || ''} disabled={!canUpdateTasks} /></Field>
      <Field label="יעד"><input name="dueDate" type="date" defaultValue={editingTask.dueDate || ''} disabled={!canUpdateTasks} /></Field><Field label="שעת יעד"><input name="dueTime" type="time" defaultValue={editingTask.dueTime || ''} disabled={!canUpdateTasks} /></Field>
      <Field label="מועד מעקב"><input name="followUpDate" type="date" defaultValue={editingTask.followUpDate || ''} disabled={!canUpdateTasks} /></Field>
      <Field label="שעה"><input name="scheduledTime" type="time" defaultValue={editingTask.scheduledTime || ''} disabled={!canUpdateTasks} /></Field>
      {scheduleError && <p role="alert">{scheduleError}</p>}
      <Field label="מייל"><input name="emailTo" type="email" defaultValue={editingTask.emailTo || ''} disabled={!canUpdateTasks} /></Field>
      {workspace.taskColumns.filter((column) => column.key.startsWith('custom.')).map((column) => <Field key={column.id} label={column.label}>{column.type === 'priority' ? <BusinessSelect family="priority" label={column.label} name={`custom-${column.id}`} defaultValue={editingTask.custom[column.key.slice(7)] || ''} disabled={!canUpdateTasks} emptyOption={{value:'',label:'ללא'}} legacy={workspace.tasks.map(task=>task.custom?.[column.key.slice(7)] || '')} /> : taskColumnChoices(column, workspace) !== undefined ? <CreatableSelect label={column.label} name={`custom-${column.id}`} defaultValue={editingTask.custom[column.key.slice(7)] || ''} disabled={!canUpdateTasks} emptyOption={{ value: '', label: 'ללא' }} options={textChoices(taskColumnChoices(column, workspace)!)} onCreate={canCreateTasks && canUpdateTasks ? name => { if (isProfessionColumn(column)) { const id = workspace.categories.find(category => category.name === name)?.id || uid('category'); setWorkspace(current => createProfession(current, name, id)); } else setWorkspace(current => createColumnOption(current, column.id, name)); return name } : undefined} /> : <input name={`custom-${column.id}`} defaultValue={editingTask.custom[column.key.slice(7)] || ''} disabled={!canUpdateTasks} />}</Field>)}
      <Field label="תיאור"><textarea name="description" rows={5} defaultValue={editingTask.description || ''} disabled={!canUpdateTasks} /></Field>
      <div className="form-actions full"><button type="button" className="secondary" onClick={() => setEditingTask(null)}>סגירה</button>{(canUpdateTasks || canStatusTasks) && <button className="primary">שמירת שינויים</button>}</div>
    </form></Modal>}

    {((addingNoteKind && canCreateCommunication) || (editingNote && canUpdateCommunication)) && <Modal title={editingNote ? (editingNote.kind === 'message' ? 'עריכת הודעה פנימית' : 'עריכת עדכון') : (addingNoteKind === 'message' ? 'הודעה פנימית חדשה' : 'עדכון חדש לציר הזמן')} onClose={() => { setAddingNoteKind(null); setEditingNote(null) }}><form className="form-grid" onSubmit={saveNote}>
      <Field label="פרויקט (אופציונלי)"><LinkedRecordSelect family="project" label="פרויקט" workspace={workspace} setWorkspace={setWorkspace} contactId={contact.id} name="projectId" defaultValue={editingNote?.projectId || ""} emptyOption={{value:"",label:"כללי ללקוח"}} /></Field>
      <Field label="תוכן"><textarea name="body" rows={6} required defaultValue={editingNote?.body || ''} autoFocus /></Field>
      <div className="form-actions"><button className="secondary" type="button" onClick={() => { setAddingNoteKind(null); setEditingNote(null) }}>ביטול</button><button className="primary">שמירה</button></div>
    </form></Modal>}
  </section>
}
