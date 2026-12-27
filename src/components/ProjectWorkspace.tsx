import ActionMenu from './ActionMenu'
import BoundedHeading from './BoundedHeading'
import InternalAssigneeSelect from './InternalAssigneeSelect'
import LinkedRecordSelect from './LinkedRecordSelect'
import BusinessSelect from './BusinessSelect'
import MeetingSummaries from './MeetingSummaries'
import { taskProfessionIds } from '../lib/taskProfession'
import ProjectReportTypes from './ProjectReportTypes'
import CreatableSelect, { textChoices } from './CreatableSelect'
import { projectStatuses } from '../lib/inlineChoices'
import DocumentColumns from './DocumentColumns'
import { meetingColumnDefaults } from '../lib/documentColumns'
import type { DocumentColumn } from '../types'
import ContactTable from './ContactTable'
import { jerusalemInstant, jerusalemDate, taskCalendarTime } from '../lib/taskTime'
import { taskCalendarDates } from '../lib/taskCalendar'
import { CategoryManager } from './Categories'
import ProjectMail from './ProjectMail'
import { useEffect, useMemo, useState, useRef, type FormEvent } from 'react'
import { ArrowRight, CalendarDays, ExternalLink, FileText, FolderKanban, HardDrive, ListChecks, Mail, Plus, RefreshCw, Settings2 } from 'lucide-react'
import { integrationsApi } from '../lib/api'
import type { CalendarEvent, Project, ProjectStatus, Task, Workspace } from '../types'
import type { AreaPermissions } from '../lib/permissions'
import { Chip, EmptyState, Field, Modal, dateLabel, dateTimeLabel, nowIso, uid } from './common'
import DeleteButton from './RecordDelete'
import { SaveButton } from './WorkspaceSave'
import { deleteProject } from '../lib/records'
import TaskBoard from './TaskBoard'
import { createReportFromTasks } from '../lib/reportTasks'
import ReportsPage from './Reports'
import { FilesPage } from './CalendarFiles'
import AddressAutocomplete from './AddressAutocomplete'
import ClientMultiPicker from './ClientMultiPicker'
import { ContactCalendar } from './GoogleCommunication'
import DriveConnection from './DriveConnection'
import { projectContacts } from '../../shared/projectContacts'

const hasHebrew = (value: string) => /[\u0590-\u05FF]/.test(value)
const projectAddressDisplay = (address?: string) => {
  const value = String(address || '').trim()
  if (!value) return 'חסרה כתובת'
  return hasHebrew(value) ? value : 'כתובת דורשת עדכון לעברית'
}

export function ProjectsPage({ workspace, setWorkspace, onOpen, startCreating = false, canEdit = true, canCreateContacts = false }: { workspace: Workspace; setWorkspace: React.Dispatch<React.SetStateAction<Workspace>>; onOpen: (id: string) => void; startCreating?: boolean; canEdit?: boolean; canCreateContacts?: boolean }) {
  const [adding, setAdding] = useState(startCreating && canEdit)
  const [meetingColumns, setMeetingColumns] = useState<DocumentColumn[] | undefined>()
  const [reportTemplateIds, setReportTemplateIds] = useState<string[]>([])
  const [search, setSearch] = useState('')
  const [addressFilter, setAddressFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('הכל')
  const [managerFilter, setManagerFilter] = useState('הכל')
  const [clientFilter, setClientFilter] = useState('הכל')
  const [professionFilter, setProfessionFilter] = useState('')
  const [clientSearch, setClientSearch] = useState('')
  const [dateField, setDateField] = useState<'start' | 'target' | 'created'>('start')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')

  const filteredProjects = useMemo(() => {
    const general = search.trim().toLowerCase()
    const address = addressFilter.trim().toLowerCase()
    return workspace.projects.filter((project) => {
      const clientNames = project.clientIds.map((id) => workspace.contacts.find((contact) => contact.id === id)?.name || '').join(' ')
      const haystack = `${project.name} ${project.address || ''} ${clientNames}`.toLowerCase()
      if (general && !haystack.includes(general)) return false
      if (clientSearch.trim() && !clientNames.toLowerCase().includes(clientSearch.trim().toLowerCase())) return false
      if (address && !(project.address || '').toLowerCase().includes(address)) return false
      if (statusFilter !== 'הכל' && project.status !== statusFilter) return false
      if (professionFilter && !project.categoryIds?.includes(professionFilter)) return false
      if (managerFilter !== 'הכל') {
        if (managerFilter === '__none__' && project.managerId) return false
        if (managerFilter !== '__none__' && project.managerId !== managerFilter) return false
      }
      if (clientFilter !== 'הכל') {
        if (clientFilter === '__none__' && project.clientIds.length) return false
        if (clientFilter !== '__none__' && !project.clientIds.includes(clientFilter)) return false
      }
      const selectedDate = dateField === 'start' ? project.startDate : dateField === 'target' ? project.targetDate : project.createdAt.slice(0, 10)
      if (dateFrom && (!selectedDate || selectedDate < dateFrom)) return false
      if (dateTo && (!selectedDate || selectedDate > dateTo)) return false
      return true
    })
  }, [workspace.projects, workspace.contacts, search, addressFilter, statusFilter, managerFilter, clientFilter, professionFilter, clientSearch, dateField, dateFrom, dateTo])

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const address = String(data.get('address') || '').trim()
    if (!address) return
    const project: Project = {
      id: uid('project'),
      name: String(data.get('name') || '').trim(),
      address,
      clientIds: data.getAll('clientIds').map(String),
      managerId: String(data.get('managerId') || '') || undefined,
      status: String(data.get('status') || 'בתכנון') as ProjectStatus,
      startDate: String(data.get('startDate') || '') || undefined,
      targetDate: String(data.get('targetDate') || '') || undefined,
      progress: 0,
      notes: String(data.get('notes') || ''),
      meetingTemplate: String(data.get('meetingTemplate') || ''),
      meetingColumns,
      reportTemplateIds,
      reportTemplateId: String(data.get('reportTemplateId') || '') || undefined,
      createdAt: nowIso(),
    }
    setWorkspace((current) => ({ ...current, projects: [...current.projects, project] }))
    setAdding(false)
    onOpen(project.id)
  }

  return <>
    <div className="projects-page-toolbar card">
      <div className="projects-filter-grid compact-project-filters">
        <label className="project-filter-field"><span>חיפוש פרויקט</span><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="שם פרויקט, כתובת או לקוח" /></label>
        <label className="project-filter-field"><span>סטטוס</span><BusinessSelect family="project_status" label="סינון לפי סטטוס פרויקט" value={statusFilter} onValueChange={setStatusFilter} legacy={projectStatuses(workspace)} emptyOption={{value:"הכל",label:"הכל"}} /></label>
<details className="project-advanced-filters"><summary>מסננים נוספים {([addressFilter, managerFilter !== 'הכל' ? managerFilter : '', clientFilter !== 'הכל' ? clientFilter : '', professionFilter, clientSearch, dateFrom, dateTo].filter(Boolean).length) > 0 && <span className="filter-active-count">{[addressFilter, managerFilter !== 'הכל' ? managerFilter : '', clientFilter !== 'הכל' ? clientFilter : '', professionFilter, clientSearch, dateFrom, dateTo].filter(Boolean).length} פעילים</span>}</summary><div className="advanced-filter-grid">        <label className="project-filter-field"><span>כתובת</span><input value={addressFilter} onChange={(e) => setAddressFilter(e.target.value)} placeholder="סינון לפי רחוב, עיר או כתובת" /></label>
        <label className="project-filter-field"><span>מנהל פרויקט</span><select value={managerFilter} onChange={(e) => setManagerFilter(e.target.value)}><option value="הכל">כל המנהלים</option><option value="__none__">ללא מנהל</option>{workspace.team.filter((member) => member.active).map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}</select></label>
        <label className="project-filter-field"><span>חיפוש לפי שם לקוח</span><input aria-label="חיפוש פרויקטים לפי שם לקוח" value={clientSearch} onChange={event => setClientSearch(event.target.value)} placeholder="הקלידו שם לקוח" /></label>
        <label className="project-filter-field"><span>לקוח</span><select value={clientFilter} onChange={(e) => setClientFilter(e.target.value)}><option value="הכל">כל הלקוחות</option><option value="__none__">ללא לקוח</option>{workspace.contacts.map((contact) => <option key={contact.id} value={contact.id}>{contact.name}</option>)}</select></label>
        <label className="project-filter-field"><span>מקצוע</span><select aria-label="סינון פרויקטים לפי מקצוע" value={professionFilter} onChange={event => setProfessionFilter(event.target.value)}><option value="">כל המקצועות</option>{workspace.categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
        <label className="project-filter-field"><span>תאריך לפי</span><select value={dateField} onChange={(e) => setDateField(e.target.value as 'start' | 'target' | 'created')}><option value="start">תאריך התחלה</option><option value="target">תאריך יעד</option><option value="created">תאריך יצירה</option></select></label>
        <label className="project-filter-field"><span>מתאריך</span><input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} /></label>
        <label className="project-filter-field"><span>עד תאריך</span><input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} /></label></div></details>
        <div className="project-filter-actions"><button type="button" className="secondary compact-filter-clear" onClick={() => { setSearch(''); setAddressFilter(''); setStatusFilter('הכל'); setManagerFilter('הכל'); setClientFilter('הכל'); setProfessionFilter(''); setClientSearch(''); setDateFrom(''); setDateTo('') }}>ניקוי סינון</button><span>{filteredProjects.length} מתוך {workspace.projects.length} פרויקטים</span>{canEdit && <button className="primary" onClick={() => setAdding(true)}><Plus /> פרויקט חדש</button>}</div>
      </div>
    </div>

    {!!filteredProjects.length && <div className="project-list-heading" aria-hidden="true"><span>פרויקט / כתובת</span><span>סטטוס</span><span>מנהל פרויקט</span><span>משימות פתוחות</span><span>תאריך יעד</span></div>}
    <div className="project-card-grid">{filteredProjects.map((project) => {
      const open = workspace.tasks.filter((task) => task.projectId === project.id && !['בוצע', 'סגור'].includes(task.status)).length
      const missingAddress = !project.address?.trim()
      return <button className={`project-card card ${missingAddress ? 'missing-address' : ''}`} key={project.id} onClick={() => onOpen(project.id)}>
        <div className="project-list-name">
        <h2>{project.name || 'פרויקט בנייה'}</h2>
        <p className={`project-card-address ${project.address && !hasHebrew(project.address) ? 'needs-hebrew' : ''}`}>{projectAddressDisplay(project.address)}</p>
        {missingAddress && <span className="address-required-warning">יש לעדכן כתובת לפני המשך ניהול הפרויקט</span>}
        </div>
        <div className="project-list-value"><small>סטטוס</small><span className={`project-status-badge ${project.status === 'בביצוע' ? 'good' : project.status === 'מוקפא' ? 'bad' : 'brand'}`}>{project.status}</span></div>
        <div className="project-list-value"><small>מנהל פרויקט</small>{workspace.team.find(member => member.id === project.managerId)?.name || 'לא משויך'}</div>
        <div className="project-list-value"><small>משימות פתוחות</small><b>{open}</b></div>
        <div className="project-list-value"><small>תאריך יעד</small>{project.targetDate ? dateLabel(project.targetDate) : 'ללא יעד'}</div>
      </button>
    })}{!filteredProjects.length && <div className="card project-empty"><EmptyState title={workspace.projects.length ? 'לא נמצאו פרויקטים' : 'אין פרויקטים'} text={workspace.projects.length ? 'שנו את החיפוש או מסנני הכתובת והסטטוס.' : 'כל פרויקט מרכז משימות, מיילים, פגישות, דוחות, תמונות ומסמכים.'} action={!workspace.projects.length && canEdit ? <button className="primary" onClick={() => setAdding(true)}><Plus /> יצירת פרויקט ראשון</button> : undefined} /></div>}</div>

    {canEdit && adding && <Modal title="פרויקט חדש" onClose={() => setAdding(false)} wide><form className="form-grid two-col workflow-form" onSubmit={submit}><p className="full form-intro">התחילו בשם ובכתובת האתר. אפשר להגדיר תבניות ומסמכים גם בהמשך.</p>
      <Field label="שם הפרויקט"><input name="name" required /></Field>
      <Field label="כתובת *" hint="שדה חובה — אפשר להזין כתובת מלאה או לבחור הצעה"><AddressAutocomplete name="address" required existingAddresses={workspace.projects.map((item) => item.address)} placeholder="רחוב, מספר, עיר" /></Field>
      <Field label="סטטוס"><BusinessSelect family="project_status" label="סטטוס פרויקט" name="status" defaultValue="בתכנון" legacy={projectStatuses(workspace)} /></Field>
      <Field label="מנהל פרויקט"><InternalAssigneeSelect workspace={workspace} setWorkspace={setWorkspace} name="managerId" /></Field>
      <Field label="תאריך התחלה"><input name="startDate" type="date" /></Field>
      <Field label="יעד"><input name="targetDate" type="date" /></Field>
      <div className="field client-picker-field full"><span>לקוחות</span><ClientMultiPicker contacts={workspace.contacts} name="clientIds" onCreateContact={canCreateContacts ? (name, email) => { const id = uid('contact'); setWorkspace(current => ({ ...current, contacts: [...current.contacts, { id, name, email, status: 'פעיל', tags: [], createdAt: nowIso() }] })); return id } : undefined} /><small>אפשר לחפש ולבחור מספר לקוחות</small></div>
<details className="workflow-advanced full"><summary>תבניות, סוגי דוחות ופרטים נוספים</summary><div className="form-grid two-col">      <Field label="תבנית סיכום פגישה"><textarea name="meetingTemplate" rows={4} /></Field>
      <Field label="תבנית דוח ברירת מחדל"><LinkedRecordSelect family="report_template" label="תבנית דוח" ariaLabel="תבנית דוח ברירת מחדל" workspace={workspace} setWorkspace={setWorkspace} name="reportTemplateId" emptyOption={{value:"",label:"ברירת המחדל של הארגון"}} /></Field>
      <ProjectReportTypes templates={workspace.reportTemplates} value={reportTemplateIds} onChange={setReportTemplateIds} />
      <DocumentColumns value={meetingColumns} defaults={meetingColumnDefaults} onChange={setMeetingColumns} />
      <Field label="הערות"><textarea name="notes" rows={4} /></Field></div></details>
      <div className="form-actions full"><button type="button" className="secondary" onClick={()=>setAdding(false)}>ביטול</button><button className="primary">יצירת פרויקט</button></div>
    </form></Modal>}
  </>
}

type ProjectTab = 'summary' | 'tasks' | 'mail' | 'calendar' | 'drive' | 'reports' | 'files' | 'contacts' | 'categories' | 'meetings'
export function ProjectWorkspace({ canInviteExternal = false, canCreateContacts = false, projectId, workspace, setWorkspace, orgId, onBack, onClient, onTabChange, initialTab = 'summary', initialEmailTask, canEditProject = true, canEditTasks = true, canEditCalendar = true, canEditFiles = true, canEditReports = true, canEditMail = true, projectPermissions, taskPermissions, calendarPermissions, filePermissions, reportPermissions, communicationPermissions }: { canInviteExternal?: boolean; canCreateContacts?: boolean; projectId: string; workspace: Workspace; setWorkspace: React.Dispatch<React.SetStateAction<Workspace>>; orgId: string; onBack: () => void; onClient?: (id: string) => void; onTabChange?: (tab: ProjectTab) => void; initialTab?: ProjectTab; initialEmailTask?: Task | null; canEditProject?: boolean; canEditTasks?: boolean; canEditCalendar?: boolean; canEditFiles?: boolean; canEditReports?: boolean; canEditMail?: boolean; projectPermissions?: AreaPermissions; taskPermissions?: AreaPermissions; calendarPermissions?: AreaPermissions; filePermissions?: AreaPermissions; reportPermissions?: AreaPermissions; communicationPermissions?: AreaPermissions }) {
  const projectAccess: AreaPermissions = projectPermissions || { view: true, create: canEditProject, edit: canEditProject, status: canEditProject, delete: canEditProject }
  const taskAccess: AreaPermissions = taskPermissions || { view: true, create: canEditTasks, edit: canEditTasks, status: canEditTasks, delete: canEditTasks }
  const calendarAccess: AreaPermissions = calendarPermissions || { view: true, create: canEditCalendar, edit: canEditCalendar, status: canEditCalendar, delete: canEditCalendar }
  const fileAccess: AreaPermissions = filePermissions || { view: true, create: canEditFiles, edit: canEditFiles, status: canEditFiles, delete: canEditFiles }
  const reportAccess: AreaPermissions = reportPermissions || { view: true, create: canEditReports, edit: canEditReports, status: canEditReports, delete: canEditReports }
  const communicationAccess: AreaPermissions = communicationPermissions || { view: true, create: canEditMail, edit: canEditMail, status: canEditMail, delete: canEditMail }
  const canUpdateProject = projectAccess.edit
  const canStatusProject = projectAccess.status || projectAccess.edit
  const addContact = (name: string, email: string) => {
    const id = uid('contact')
    setWorkspace(current => ({ ...current, contacts: [...current.contacts, { id, name, email, status: 'פעיל', tags: [], createdAt: nowIso() }] }))
    return id
  }
  const project = workspace.projects.find((item) => item.id === projectId)
  const tabAllowed = (candidate: ProjectTab) => candidate === 'summary'
    || (candidate === 'contacts' && projectAccess.view)
    || (candidate === 'categories' && taskAccess.view)
    || ((candidate === 'tasks' || candidate === 'meetings') && taskAccess.view)
    || (candidate === 'mail' && communicationAccess.view)
    || (candidate === 'calendar' && calendarAccess.view)
    || ((candidate === 'drive' || candidate === 'files') && fileAccess.view)
    || (candidate === 'reports' && reportAccess.view)
  const [tab, setTab] = useState<ProjectTab>(tabAllowed(initialTab) ? initialTab : 'summary')
  useEffect(() => setTab(tabAllowed(initialTab) ? initialTab : 'summary'), [initialTab, taskAccess.view, communicationAccess.view, calendarAccess.view, fileAccess.view, reportAccess.view])
  const selectTab = (next: ProjectTab) => { if (!tabAllowed(next)) return; setTab(next); onTabChange?.(next) }
  const [openedCategory, setOpenedCategory] = useState('')
  const [emailTask, setEmailTask] = useState<Task | null>(initialEmailTask || null)
  const [focusedTaskId, setFocusedTaskId] = useState<string | null>(null)
  const [createdReportId, setCreatedReportId] = useState<string | null>(null)
  const [driveProfession, setDriveProfession] = useState('')
  const [editingDetails, setEditingDetails] = useState(false)
  if (!project) return <EmptyState title="הפרויקט לא נמצא" text="ייתכן שהפרויקט נמחק או שהמידע השתנה." action={<button className="secondary" onClick={onBack}>חזרה</button>} />
  const tasks = workspace.tasks.filter((task) => task.projectId === project.id); const events = workspace.events.filter((event) => event.projectId === project.id); const files = workspace.files.filter((file) => file.projectId === project.id); const reports = workspace.reports.filter((report) => report.projectId === project.id)
  const open = tasks.filter((task) => !['בוצע', 'סגור'].includes(task.status)); const attention = open.filter((task) => task.status === 'דורש מעקב' || task.priority === 'דחופה' || (task.followUpDate && new Date(task.followUpDate).getTime() < Date.now())); const openReportItems = reports.flatMap((report) => report.sections.flatMap((section) => section.items)).filter((item) => !['תקין', 'בוצע', 'סגור'].includes(item.status))
  const patchProject = (patch: Partial<Project>) => {
    if ('address' in patch && !String(patch.address || '').trim()) return
    setWorkspace((current) => ({ ...current, projects: current.projects.map((item) => item.id === project.id ? { ...item, ...patch } : item) }))
  }
  const tabs: [ProjectTab, string, typeof FolderKanban][] = ([
    ['summary', 'סקירה', FolderKanban],
    ['tasks', 'משימות', ListChecks],
    ['meetings', 'סיכומי פגישה', FileText],
    ['categories', 'תחומי עבודה בפרויקט', ListChecks],
    ['contacts', 'אנשי קשר', ListChecks],
    ['mail', 'מייל', Mail],
    ['calendar', 'יומן', CalendarDays],
    ['drive', 'דרייב', HardDrive],
    ['reports', 'דוחות', FileText],
    ['files', 'קבצים', FileText],
  ] as [ProjectTab, string, typeof FolderKanban][]).filter(([id]) => tabAllowed(id))
  return <div className="project-workspace"><div className="project-header card"><div className="project-header-top"><button type="button" className="back-button" onClick={onBack}><ArrowRight /> פרויקטים</button><ActionMenu label="פעולות פרויקט">{({close,confirmDelete})=><>{canUpdateProject && <SaveButton />}{canUpdateProject && <button type="button" className={editingDetails ? 'secondary project-edit-button active' : 'primary project-edit-button'} aria-expanded={editingDetails} onClick={() => {close();setEditingDetails((value) => !value)}}><Settings2 /> {editingDetails ? 'סיום עריכה' : 'עריכת פרויקט'}</button>}{projectAccess.delete && <button type="button" className="danger" onClick={()=>confirmDelete(`למחוק את הפרויקט "${project.name}"? המשימות, הדוחות והקבצים יישמרו ללא שיוך לפרויקט. קבצי Google Drive לא יימחקו.`,()=>setWorkspace(current=>deleteProject(current, project.id)))}>מחיקת פרויקט</button>}</>}</ActionMenu></div><div className="project-title"><div className="project-title-main"><span className="project-site-label">פרויקט</span><BoundedHeading text={project.name || 'פרויקט בנייה'}/><p className="project-title-address">{project.address || 'חסרה כתובת'}</p><p className="project-title-manager">מנהל: {workspace.team.find((member) => member.id === project.managerId)?.name || 'לא משויך'}</p></div>{(canUpdateProject || canStatusProject) && <div className="project-quick-controls">{canStatusProject && <label className="project-quick-field"><span>סטטוס</span><BusinessSelect family="project_status" label="סטטוס פרויקט" value={project.status} legacy={projectStatuses(workspace)} onValueChange={value => patchProject({ status: value as ProjectStatus })} /></label>}{canUpdateProject && <label className="project-quick-field project-progress-field"><span>התקדמות</span><div className="progress-input"><input type="number" min="0" max="100" value={project.progress} onChange={(e) => patchProject({ progress: Math.max(0, Math.min(100, Number(e.target.value))) })} /><b>%</b></div></label>}</div>}</div><label className="project-mobile-navigation">מעבר בפרויקט<select aria-label="מעבר בפרויקט" value={tab} onChange={event => selectTab(event.target.value as ProjectTab)}>{tabs.map(([id,label]) => <option key={id} value={id}>{label}</option>)}</select></label><nav className="project-tabs" role="tablist" aria-label="חלקי הפרויקט">{tabs.map(([id, label, Icon]) => <button type="button" role="tab" aria-selected={tab === id} key={id} className={tab === id ? 'active' : ''} onClick={() => selectTab(id)}><Icon /><span>{label}</span></button>)}</nav></div>{!project.address.trim() && <div className="missing-address-banner" role="alert"><strong>לפרויקט הזה חסרה כתובת.</strong><span>כתובת היא שדה חובה ומשמשת כמזהה הראשי של אתר הבנייה. יש לעדכן אותה בפרטי הפרויקט.</span></div>}{project.clientIds.length > 0 && <div className="context-links project-client-links"><span>לקוחות:</span>{project.clientIds.map((id) => { const client = workspace.contacts.find((item) => item.id === id); return client && <button type="button" key={id} onClick={() => onClient?.(id)}>{client.name}</button> })}</div>}
    {canUpdateProject && editingDetails && <section className="card settings-card"><div className="card-head"><h2>פרטי הפרויקט</h2><SaveButton /><button type="button" className="secondary" onClick={() => setEditingDetails(false)}>סגירה</button></div><div className="settings-form"><Field label="שם הפרויקט"><input value={project.name} onChange={(e) => patchProject({ name: e.target.value })} /></Field><Field label="כתובת *" hint="כתובת חובה לכל פרויקט — התחילו להקליד ובחרו מההצעות"><AddressAutocomplete value={project.address} required existingAddresses={workspace.projects.filter((item) => item.id !== project.id).map((item) => item.address)} onValueChange={(address) => patchProject({ address })} placeholder="רחוב, מספר, עיר" /></Field><Field label="מנהל פרויקט"><InternalAssigneeSelect workspace={workspace} setWorkspace={setWorkspace} value={project.managerId || ''} onValueChange={value => patchProject({ managerId: value || undefined })} /></Field><Field label="תאריך התחלה"><input type="date" value={project.startDate || ''} onChange={(e) => patchProject({ startDate: e.target.value || undefined })} /></Field><Field label="תאריך יעד"><input type="date" value={project.targetDate || ''} onChange={(e) => patchProject({ targetDate: e.target.value || undefined })} /></Field><div className="field client-picker-field"><span>לקוחות משויכים</span><ClientMultiPicker onContact={onClient} contacts={workspace.contacts} selectedIds={project.clientIds} onChange={(clientIds) => patchProject({ clientIds })} onCreateContact={canCreateContacts ? addContact : undefined} /><small>חפשו וסמנו את הלקוחות המשויכים לפרויקט</small></div><Field label="תבנית סיכום פגישה"><textarea rows={4} value={project.meetingTemplate || ''} onChange={e => patchProject({ meetingTemplate: e.target.value })} /></Field><Field label="תבנית דוח ברירת מחדל"><LinkedRecordSelect family="report_template" label="תבנית דוח" ariaLabel="תבנית דוח ברירת מחדל" workspace={workspace} setWorkspace={setWorkspace} value={project.reportTemplateId || ""} onValueChange={value => patchProject({reportTemplateId:value || undefined})} emptyOption={{value:"",label:"ברירת המחדל של הארגון"}} /></Field><ProjectReportTypes templates={workspace.reportTemplates} value={project.reportTemplateIds} onChange={reportTemplateIds => patchProject({ reportTemplateIds })} /><DocumentColumns value={project.meetingColumns} defaults={meetingColumnDefaults} onChange={meetingColumns => patchProject({ meetingColumns })} /><Field label="הערות"><textarea rows={5} value={project.notes || ''} onChange={(e) => patchProject({ notes: e.target.value })} /></Field></div></section>}
    {tab === 'summary' && <div className="project-summary"><div className="metric-grid project-summary-metrics">{taskAccess.view && <button type="button" className="metric card metric-link project-summary-metric tasks" onClick={() => selectTab('tasks')}><span className="metric-icon good"><ListChecks /></span><div><small>משימות</small><strong>{open.length}</strong><span className="metric-note">{attention.length} לטיפול</span></div></button>}{reportAccess.view && <button type="button" className="metric card metric-link project-summary-metric reports" onClick={() => selectTab('reports')}><span className="metric-icon warn"><FileText /></span><div><small>פיקוח</small><strong>{openReportItems.length}</strong><span className="metric-note">{reports.length} דוחות</span></div></button>}{calendarAccess.view && <button type="button" className="metric card metric-link project-summary-metric calendar" onClick={() => selectTab('calendar')}><span className="metric-icon neutral"><CalendarDays /></span><div><small>יומן</small><strong>{events.length}</strong><span className="metric-note">{events.filter((event) => new Date(event.start).getTime() > Date.now()).length} קרובים</span></div></button>}{fileAccess.view && <button type="button" className="metric card metric-link project-summary-metric files" onClick={() => selectTab('files')}><span className="metric-icon brand"><HardDrive /></span><div><small>קבצים</small><strong>{files.length}</strong><span className="metric-note">קבצים ותיקיית Drive</span></div></button>}</div>{project.notes && <section className="card"><div className="card-head"><h2>הערות</h2>{canUpdateProject && <button type="button" className="secondary" onClick={() => setEditingDetails(true)}>עריכה</button>}</div><div className="card-body"><p className="project-notes">{project.notes}</p></div></section>}{taskAccess.view && <section className="card"><div className="card-head"><h2>משימות פתוחות · הפעולה הבאה</h2><button type="button" className="primary" onClick={() => selectTab('tasks')}>ללוח המשימות</button></div><div className="summary-open-list project-next-work">{open.slice(0, 12).map((task) => <button key={task.id} onClick={() => { setFocusedTaskId(task.id); selectTab('tasks') }}><div><strong>{task.title}</strong><small>{workspace.team.find((member) => member.id === task.assigneeId)?.name || 'ללא אחראי'} · התחלה {dateLabel(task.startDate)}</small></div><Chip tone={task.status === 'דורש מעקב' || task.priority === 'דחופה' ? 'bad' : 'brand'}>{task.status}</Chip><span>{dateLabel(task.followUpDate || task.dueDate)}</span></button>)}{!open.length && <EmptyState title="אין משימות פתוחות" text="הפרויקט מעודכן ואין כרגע משימות פתוחות." />}</div></section>}</div>}
    {tab === 'contacts' && <section className="card settings-card"><h2>אנשי קשר בפרויקט</h2>{canUpdateProject && <ClientMultiPicker onContact={onClient} contacts={workspace.contacts} label="אנשי קשר" selectedIds={project.contactIds || []} onChange={contactIds => patchProject({ contactIds })} onCreateContact={canCreateContacts ? addContact : undefined} />}<ContactTable title={`רשימת יועצים — ${project.name} — ${project.address}`} contacts={workspace.contacts.filter(contact => [...project.clientIds, ...(project.contactIds || [])].includes(contact.id))} onContact={onClient} /></section>}
    {tab === 'categories' && <section className="card settings-card"><CategoryManager workspace={workspace} setWorkspace={setWorkspace} projectId={project.id} canEdit={projectAccess.edit && taskAccess.edit} canDelete={taskAccess.delete} />{workspace.categories.filter(category => project.categoryIds?.includes(category.id)).map(category => <details key={category.id} onToggle={event => { if (event.currentTarget.open) setOpenedCategory(category.id); else setOpenedCategory(current => current === category.id ? '' : current) }}><summary>{category.name} · {tasks.filter(task => taskProfessionIds(task, workspace).includes(category.id) && !['בוצע', 'סגור'].includes(task.status)).length} פתוחות</summary>{tasks.filter(task => taskProfessionIds(task, workspace).includes(category.id)).map(task => <button type="button" className="secondary" key={task.id} onClick={() => { setFocusedTaskId(task.id); selectTab('tasks') }}>{task.title} · {task.status}</button>)}{openedCategory === category.id && communicationAccess.view && <ProjectMail workspace={workspace} orgId={orgId} project={project} permissions={communicationAccess} initialCategoryFilter={category.id} />}</details>)}</section>}
    {tab === 'tasks'  && taskAccess.view && <section className="card board-card"><TaskBoard canCreateContacts={canCreateContacts} canCreateProjects={projectAccess.create} canSendMail={communicationAccess.create} canUploadFiles={fileAccess.create} onContact={onClient} canInviteExternal={canInviteExternal} orgId={orgId} canEditProject={projectAccess.edit} workspace={workspace} setWorkspace={setWorkspace} projectId={project.id} permissions={taskAccess} focusTaskId={focusedTaskId} onEmail={communicationAccess.view ? (task) => { setEmailTask(task); selectTab('mail') } : undefined}
      onCreateReportFromTasks={reportAccess.create && reportAccess.view ? (ids, options) => {
        const draft = createReportFromTasks(workspace, project.id, ids, options)
        setWorkspace((current) => ({ ...current, reports: [...current.reports, draft] }))
        setCreatedReportId(draft.id)
        selectTab('reports')
      } : undefined} /></section>}
    {tab === 'meetings' && taskAccess.view && <MeetingSummaries workspace={workspace} setWorkspace={setWorkspace} projectId={project.id} orgId={orgId} selectedTaskIds={[]} canEdit={taskAccess.create && taskAccess.edit} canDelete={taskAccess.delete} canUploadFiles={fileAccess.create} />}
    {tab === 'mail' && communicationAccess.view && <ProjectMail canCreateProject={projectAccess.create} canCreateContact={canCreateContacts} setWorkspace={setWorkspace} canCreateTask={taskAccess.create} project={project} workspace={workspace} orgId={orgId} initialTask={emailTask} onTask={taskAccess.view ? id => { setFocusedTaskId(id); selectTab('tasks') } : undefined} permissions={communicationAccess} />}
    {tab === 'calendar' && calendarAccess.view && <ProjectCalendar orgId={orgId} project={project} workspace={workspace} setWorkspace={setWorkspace} canEdit={calendarAccess.create} />}
    {tab === 'drive' && fileAccess.view && <DriveConnection initialCategoryId={driveProfession} orgId={orgId} workspace={workspace} project={project} canCreateFolder={fileAccess.create && projectAccess.edit} canUnlinkFolder={fileAccess.delete} canShare={fileAccess.edit} />}
    {tab === 'reports' && reportAccess.view && <ReportsPage workspace={workspace} setWorkspace={setWorkspace} orgId={orgId} projectId={project.id} permissions={reportAccess} canUploadFiles={fileAccess.create} initialReportId={createdReportId} onSelectReport={setCreatedReportId} />}
    {tab === 'files' && fileAccess.view && <FilesPage workspace={workspace} setWorkspace={setWorkspace} orgId={orgId} projectId={project.id} permissions={fileAccess} onManageFolders={categoryId => {setDriveProfession(categoryId || '');selectTab('drive')}} onManageProfessions={taskAccess.view ? () => selectTab('categories') : undefined} />}
  </div>
}

function ProjectCalendar({ orgId, project, workspace, setWorkspace, canEdit }: { orgId: string; project: Project; workspace: Workspace; setWorkspace: React.Dispatch<React.SetStateAction<Workspace>>; canEdit: boolean }) {
  const [addingEvent,setAddingEvent]=useState(false)
  const [eventBusy,setEventBusy]=useState(false)
  const eventLock=useRef(false)
  const createProjectEvent=async (event: FormEvent<HTMLFormElement>)=>{
    event.preventDefault()
    if(eventLock.current)return
    const form=new FormData(event.currentTarget)
    try {
      const rawStart=String(form.get('start')),rawEnd=String(form.get('end') || '')
      const start=jerusalemInstant(rawStart.slice(0,10),rawStart.slice(11,16))
      const end=rawEnd?jerusalemInstant(rawEnd.slice(0,10),rawEnd.slice(11,16)):undefined
      if(end && Date.parse(end)<=Date.parse(start))throw new Error('מועד הסיום חייב להיות אחרי מועד ההתחלה')
      const title=String(form.get('title') || '').trim()
      if(!title)throw new Error('יש להזין כותרת לאירוע')
      eventLock.current=true;setEventBusy(true);setError('');setReminderNotice('')
      const item:CalendarEvent={id:uid('event'),projectId:project.id,title,start,end,location:String(form.get('location') || ''),notes:String(form.get('notes') || '')}
      setWorkspace(current=>({...current,events:[...current.events,item]}))
      if(form.get('google')==='on') {
        try {
          await integrationsApi.createCalendarEvent({orgId,projectId:project.id,localEventId:item.id,requestKey:item.id,summary:item.title,start,end,description:item.notes,location:item.location})
          setReminderNotice('האירוע נוצר בפרויקט וב-Google Calendar שלך.');window.dispatchEvent(new Event('rameng-calendar-synced'))
        }catch(error){setError(`האירוע נשמר בפרויקט. Google Calendar לא עודכן: ${error instanceof Error?error.message:'שגיאה לא ידועה'}`)}
      }else setReminderNotice('האירוע נוצר בפרויקט.')
      setAddingEvent(false)
    }catch(error){setError(error instanceof Error?error.message:'יצירת האירוע נכשלה')}
    finally{eventLock.current=false;setEventBusy(false)}
  }
  const events = [...workspace.events.filter(event => event.projectId === project.id), ...workspace.tasks.filter(task => task.projectId === project.id).flatMap(task => [...new Set(taskCalendarDates(task).map(item => item.date))].filter(date => !workspace.events.some(event => event.taskId === task.id && jerusalemDate(event.start) === date)).map(date => ({ id: `task-date-${task.id}-${date}`, projectId: project.id, taskId: task.id, title: `${task.title} · ${taskCalendarDates(task).filter(item => item.date === date).map(item => item.label).join(' / ')} · ${task.status}`, start: jerusalemInstant(date, taskCalendarTime(task, date) || '09:00'), googleHtmlLink: undefined, location: undefined })))].sort((a, b) => a.start.localeCompare(b.start)); const [addingTask, setAddingTask] = useState(''); const [error, setError] = useState('')
  const [reminderBusy, setReminderBusy] = useState(false)
  const [reminderNotice, setReminderNotice] = useState('')
  const creatingReminder = useRef(false)
  const createFromTask = async () => {
    if (creatingReminder.current) return
    const task = workspace.tasks.find((item) => item.id === addingTask); if (!task) return
    let start: string
    try { start = jerusalemInstant(task.startDate || task.dueDate || task.followUpDate || new Date(Date.now() + 86400000).toISOString().slice(0, 10), task.scheduledTime || '09:00') } catch (e) { setError((e as Error).message); return }
    const existingReminder=workspace.events.find(event => event.taskId===task.id && event.start===start)
    creatingReminder.current=true;setReminderBusy(true);setReminderNotice('')
    const localId = existingReminder?.id || uid('event')
    const localEvent: CalendarEvent = { id: localId, projectId: project.id, taskId: task.id, title: task.title, start, notes: task.description }
    if (!existingReminder) { setWorkspace((current) => ({ ...current, events: [...current.events, localEvent] })) }; setAddingTask(''); setError('')
    try {
      await integrationsApi.createCalendarEvent({ orgId, projectId:project.id, localEventId:localId, requestKey:`task-${task.id}-${start}`, summary: `${project.name}: ${task.title}`, start, description: task.description })
      setReminderNotice('התזכורת קיימת במערכת ונשמרה גם ביומן Google שלך.')
    } catch (e) {
      setError(`התזכורת נשמרה במערכת. Google Calendar לא עודכן: ${e instanceof Error ? e.message : 'שגיאה לא ידועה'}`)
    } finally {creatingReminder.current=false;setReminderBusy(false)}
  }
  return <div className="google-communication-stack"><ContactCalendar contacts={projectContacts(workspace,project.id)} orgId={orgId} projectId={project.id} /><section className="card project-module-card project-calendar-card"><div className="card-head"><h2>יומן</h2>{canEdit && <button type="button" className="primary" onClick={()=>{setError('');setAddingEvent(true)}}>אירוע חדש בפרויקט</button>}{canEdit && <div className="inline-create"><label className="inline-control-label"><span>משימה לתזכורת</span><LinkedRecordSelect family="task" label="משימה" ariaLabel="בחירת משימה לתזכורת" workspace={workspace} setWorkspace={setWorkspace} projectId={project.id} value={addingTask} onValueChange={setAddingTask} emptyOption={{value:"",label:"בחירת משימה"}} /></label><button type="button" className="secondary" disabled={!addingTask || reminderBusy} onClick={() => void createFromTask()}><CalendarDays /> {reminderBusy ? 'יוצר...' : 'יצירה ביומן'}</button></div>}</div>{reminderNotice && <p role="status" className="success-banner">{reminderNotice}</p>}{error && <div className="error-banner">{error}</div>}<div className="calendar-list">{events.map((event) => <article key={event.id}><div className="calendar-date"><strong>{new Date(event.start).getDate()}</strong><span>{new Intl.DateTimeFormat('he-IL', { month: 'short' }).format(new Date(event.start))}</span></div><div><strong>{event.title}</strong><small>{dateTimeLabel(event.start)}{event.location ? ` · ${event.location}` : ''}</small></div>{event.googleHtmlLink && <a className="icon-btn" href={event.googleHtmlLink} target="_blank" rel="noreferrer" aria-label={`פתיחת ${event.title} ב-Google Calendar`}><ExternalLink /></a>}</article>)}{!events.length && <EmptyState title="אין אירועים בפרויקט" text="ניתן ליצור פגישה או תזכורת ישירות ממשימה." />}</div></section>{addingEvent && <Modal title="אירוע חדש בפרויקט" onClose={()=>!eventBusy && setAddingEvent(false)}><form className="form-grid" onSubmit={createProjectEvent}>{error && <p role="alert" className="error-banner">{error}</p>}<p>פרויקט: {project.name}</p><Field label="כותרת"><input name="title" required /></Field><Field label="התחלה"><input name="start" type="datetime-local" required /></Field><Field label="סיום"><input name="end" type="datetime-local" /></Field><Field label="מיקום"><input name="location" /></Field><Field label="הערות"><textarea name="notes" /></Field><label className="check-line"><input name="google" type="checkbox" defaultChecked /> יצירה גם ב-Google Calendar</label><div className="form-actions"><button type="button" className="secondary" disabled={eventBusy} onClick={()=>setAddingEvent(false)}>ביטול</button><button className="primary" disabled={eventBusy}>{eventBusy?'שומר...':'שמירת אירוע'}</button></div></form></Modal>}</div>
}
