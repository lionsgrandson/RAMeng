import ActionMenu from './ActionMenu'
import BoundedSelect from './BoundedSelect'
import { taskDeadlineFields, isTaskOverdue } from '../lib/taskTime'
import { choiceKey } from '../lib/businessOptions'
import BusinessSelect from './BusinessSelect'
import { useMemo, useState, type FormEvent } from 'react'
import { AlertTriangle, ArrowLeft, ArrowRight, BriefcaseBusiness, CalendarDays, CircleDollarSign, FileSpreadsheet, ListChecks, Plus, Search, Sparkles, Upload, UsersRound } from 'lucide-react'
import type { Contact, Deal, DealStage, Quote, Task, TeamMember, Workspace } from '../types'
import { integrationsApi } from '../lib/api'
import { ContactTags, ContactFields, contactFormDetails } from './ContactFields'
import { appendUniqueContacts, planProjectContactImport, appendUniqueTasks, mapContactImportRows, readImportRows, validateImportFile, resolveTaskProjectReference } from '../lib/imports'
import CreatableSelect, { textChoices } from './CreatableSelect'
import { contactStatuses } from '../lib/inlineChoices'
import { downloadTaskImportSample, downloadTaskImportExcel } from '../lib/importSample'
import { Chip, EmptyState, Field, Modal, dateLabel, money, nowIso, uid } from './common'

type DashboardPage = 'clients' | 'projects' | 'tasks' | 'calendar' | 'reports'
export function Dashboard({ workspace, onProject, onTask, onReport, onPage, onCreate, onUrgent, canCreate, canView }: { workspace: Workspace; onProject: (id: string) => void; onTask: (id: string) => void; onReport: (reportId: string, itemId: string) => void; onPage: (page: DashboardPage) => void; onCreate: (page: DashboardPage) => void; onUrgent: () => void; canCreate: Partial<Record<DashboardPage, boolean>>; canView: Partial<Record<DashboardPage, boolean>> }) {
  const openTasks = workspace.tasks.filter((task) => !['בוצע', 'סגור'].includes(task.status))
  const urgentTasks = openTasks.filter((task) => task.status === 'דורש מעקב' || task.priority === 'דחופה' || (task.followUpDate && new Date(task.followUpDate).getTime() < Date.now()))
  const openReportItems = workspace.reports.flatMap((report) => report.sections.flatMap((section) => section.items.map((item) => ({ ...item, report })))).filter((item) => !['בוצע', 'תקין', 'סגור'].includes(item.status))
  const activeProjects = [...workspace.projects].filter((project) => project.status !== 'הושלם').sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const upcoming = workspace.events.filter((event) => new Date(event.start).getTime() >= Date.now()).length

  return <>
    {Object.values(canCreate).some(Boolean) && <div className="dashboard-actions" aria-label="פעולות מהירות">{canCreate.tasks && <button type="button" className="primary" onClick={() => onCreate('tasks')}><Plus /> משימה חדשה</button>}<ActionMenu label="פעולות נוספות">{({close})=><>{canCreate.projects && <button type="button" className="secondary" onClick={()=>{close();onCreate('projects')}}><Plus /> פרויקט חדש</button>}{canCreate.clients && <button type="button" className="secondary" onClick={()=>{close();onCreate('clients')}}><Plus /> לקוח חדש</button>}{canCreate.reports && <button type="button" className="secondary" onClick={()=>{close();onCreate('reports')}}><Plus /> דוח חדש</button>}{canCreate.calendar && <button type="button" className="secondary" onClick={()=>{close();onCreate('calendar')}}><Plus /> אירוע חדש</button>}</>}</ActionMenu></div>}
    <div className="metric-grid dashboard-metrics">
      {canView.projects && <button type="button" className="metric card metric-link" onClick={() => onPage('projects')}><span className="metric-icon brand"><BriefcaseBusiness /></span><div><small>פרויקטים</small><strong>{activeProjects.length}</strong></div></button>}
      {canView.tasks && <button type="button" className="metric card metric-link" onClick={onUrgent}><span className="metric-icon warn"><AlertTriangle /></span><div><small>משימות לטיפול</small><strong>{urgentTasks.length}</strong></div></button>}
      {canView.tasks && <button type="button" className="metric card metric-link" onClick={() => onPage('tasks')}><span className="metric-icon good"><ListChecks /></span><div><small>משימות</small><strong>{openTasks.length}</strong></div></button>}
      {canView.calendar && <button type="button" className="metric card metric-link" onClick={() => onPage('calendar')}><span className="metric-icon neutral"><CalendarDays /></span><div><small>יומן</small><strong>{upcoming}</strong></div></button>}
    </div>
    <div className="dashboard-grid compact-dashboard">
      {canView.projects && <section className="card"><div className="card-head"><h2>פרויקטים אחרונים</h2><button type="button" className="text-button" onClick={() => onPage('projects')}>כל הפרויקטים</button></div><div className="card-body project-health-list">{activeProjects.length ? activeProjects.slice(0, 10).map((project) => {
        const tasks = openTasks.filter((task) => task.projectId === project.id)
        const urgent = tasks.filter((task) => task.priority === 'דחופה' || task.status === 'דורש מעקב').length
        return <button className="project-health" key={project.id} onClick={() => onProject(project.id)}><div className="project-health-main"><strong>{project.name || 'פרויקט בנייה'}</strong><span>{project.address || 'חסרה כתובת'}</span></div><div className="project-progress-cell"><div className="progress"><i style={{ width: `${project.progress}%` }} /></div><span>{project.progress}%</span></div><div className={`project-task-count ${urgent ? 'urgent' : ''}`}><b>{tasks.length}</b><span>משימות</span>{urgent > 0 && <small>{urgent} לטיפול</small>}</div></button>
      }) : <EmptyState title="אין פרויקטים" text={canCreate.projects ? 'צרו פרויקט ראשון.' : 'פרויקטים שיוספו למערכת יופיעו כאן.'} />}</div></section>}
      <section className="card"><div className="card-head"><h2>דורש טיפול</h2>{canView.tasks && <button type="button" className="text-button" onClick={onUrgent}>כל המשימות לטיפול</button>}</div><div className="card-body attention-list">{[
        ...urgentTasks.slice(0, 6).map((task) => ({ id: task.id, title: task.title, text: [workspace.projects.find(project => project.id === task.projectId)?.name, workspace.team.find(member => member.id === task.assigneeId)?.name || 'ללא אחראי', task.status, dateLabel(task.followUpDate || task.dueDate)].filter(Boolean).join(' · '), tone: 'bad' as const, action: () => onTask(task.id) })),
        ...openReportItems.slice(0, 6).map((item) => ({ id: `${item.report.id}-${item.id}`, title: item.description, text: item.report.title, tone: 'warn' as const, action: () => onReport(item.report.id, item.id) })),
      ].slice(0, 10).map((item) => <button type="button" className="attention-item attention-action" key={item.id} onClick={item.action}><span className={`dot ${item.tone}`} /><div><strong>{item.title}</strong><small>{item.text}</small></div><ArrowLeft aria-hidden="true" /></button>)}{!urgentTasks.length && !openReportItems.length && <EmptyState title="הכול מעודכן" text="אין כרגע פריטים דחופים." />}</div></section>
      {canView.calendar && <section className="card dashboard-agenda"><div className="card-head"><h2>האירועים הקרובים</h2><button type="button" className="text-button" onClick={() => onPage('calendar')}>פתיחת היומן</button></div><div className="card-body">{workspace.events.filter(event => new Date(event.start).getTime() >= Date.now()).sort((a,b) => a.start.localeCompare(b.start)).slice(0,5).map(event => <button type="button" className="agenda-row" key={event.id} onClick={() => onPage('calendar')}><strong>{event.title}</strong><span>{dateLabel(event.start)} · {workspace.projects.find(project => project.id === event.projectId)?.name || 'ללא פרויקט'}</span></button>)}{!upcoming && <EmptyState title="אין אירועים קרובים במערכת" text="לצפייה ביומן המחובר וליצירת פגישה, פתחו את היומן." />}</div></section>}
    </div>
  </>
}

export function ClientsPage({ workspace, setWorkspace }: { workspace: Workspace; setWorkspace: React.Dispatch<React.SetStateAction<Workspace>> }) {
  const [editing, setEditing] = useState<Contact | null>(null)
  const [query, setQuery] = useState('')
  const rows = workspace.contacts.filter((contact) => !query || `${contact.name} ${contact.company || ''} ${contact.email || ''} ${contact.phone || ''}`.toLowerCase().includes(query.toLowerCase()))
  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); const data = new FormData(event.currentTarget)
    const next: Contact = { ...editing, ...contactFormDetails(data), id: editing?.id || uid('contact'), name: String(data.get('name') || ''), company: String(data.get('company') || ''), phone: String(data.get('phone') || ''), email: String(data.get('email') || ''), status: String(data.get('status') || 'פעיל') as Contact['status'], tags: String(data.get('tags') || '').split(',').map((value) => value.trim()).filter(Boolean), notes: String(data.get('notes') || ''), createdAt: editing?.createdAt || nowIso() }
    setWorkspace((current) => ({ ...current, contacts: editing?.id ? current.contacts.map((item) => item.id === editing.id ? next : item) : [...current.contacts, next] })); setEditing(null)
  }
  return <section className="card"><div className="card-head"><div><h2>לקוחות ולידים</h2><p>אנשי קשר, פרטי תקשורת, תגיות והערות</p></div><button className="primary" onClick={() => setEditing({ id: '', name: '', status: 'פעיל', tags: [], createdAt: nowIso() })}><Plus /> לקוח חדש</button></div><div className="list-toolbar"><div className="search-box"><Search /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="חיפוש לקוח..." /></div></div><div className="table-scroll"><table className="data-table"><thead><tr><th>שם</th><th>חברה</th><th>טלפון</th><th>מייל</th><th>סטטוס</th><th>תגיות</th></tr></thead><tbody>{rows.map((contact) => <tr key={contact.id} onClick={() => setEditing(contact)} className="click-row"><td><strong>{contact.name}</strong></td><td>{contact.company}</td><td>{contact.phone}</td><td>{contact.email}</td><td><Chip tone={contact.status === 'פעיל' ? 'good' : 'neutral'}>{contact.status}</Chip></td><td>{contact.tags.join(', ')}</td></tr>)}</tbody></table>{!rows.length && <EmptyState title="אין לקוחות להצגה" text="הוסיפו לקוח ידנית או ייבאו קובץ Excel/CSV." />}</div>
    {editing && <Modal title={editing.id ? 'עריכת לקוח' : 'לקוח חדש'} onClose={() => setEditing(null)}><form className="form-grid" onSubmit={save}><Field label="שם"><input name="name" required defaultValue={editing.name} /></Field><Field label="חברה"><input name="company" defaultValue={editing.company} /></Field><Field label="טלפון"><input name="phone" defaultValue={editing.phone} /></Field><Field label="מייל"><input name="email" type="email" defaultValue={editing.email} /></Field><ContactFields contact={editing} contacts={workspace.contacts} /><Field label="סטטוס"><BusinessSelect family="contact_status" label="סטטוס לקוח" name="status" defaultValue={editing.status} legacy={contactStatuses(workspace)} /></Field><ContactTags contact={editing} contacts={workspace.contacts} /><Field label="הערות"><textarea name="notes" defaultValue={editing.notes} rows={4} /></Field><div className="form-actions"><button className="secondary" type="button" onClick={() => setEditing(null)}>ביטול</button><button className="primary" type="submit">שמירה</button></div></form></Modal>}
  </section>
}

const stages: DealStage[] = ['חדש', 'פגישה', 'הצעה', 'משא ומתן', 'זכייה', 'נסגר']
export function PipelinePage({ workspace, setWorkspace }: { workspace: Workspace; setWorkspace: React.Dispatch<React.SetStateAction<Workspace>> }) {
  const [adding, setAdding] = useState(false)
  const move = (deal: Deal, delta: number) => { const index = stages.indexOf(deal.stage); const stage = stages[Math.max(0, Math.min(stages.length - 1, index + delta))]; setWorkspace((current) => ({ ...current, deals: current.deals.map((item) => item.id === deal.id ? { ...item, stage } : item) })) }
  const submit = (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); const data = new FormData(event.currentTarget); setWorkspace((current) => ({ ...current, deals: [...current.deals, { id: uid('deal'), title: String(data.get('title') || ''), contactId: String(data.get('contactId') || '') || undefined, amount: Number(data.get('amount') || 0), stage: 'חדש', probability: 20, nextAction: String(data.get('nextAction') || '') }] })); setAdding(false) }
  return <><div className="page-action-row"><button className="primary" onClick={() => setAdding(true)}><Plus /> הזדמנות חדשה</button></div><div className="kanban">{stages.map((stage) => <section className="kanban-column" key={stage}><header><strong>{stage}</strong><span>{workspace.deals.filter((deal) => deal.stage === stage).length}</span></header><div>{workspace.deals.filter((deal) => deal.stage === stage).map((deal) => <article className="deal-card" key={deal.id}><strong>{deal.title}</strong><p>{workspace.contacts.find((contact) => contact.id === deal.contactId)?.name || 'ללא לקוח'}</p><b>{money(deal.amount)}</b><small>{deal.nextAction || 'לא הוגדרה פעולה הבאה'}</small><footer><button className="icon-btn" disabled={stage === stages[0]} onClick={() => move(deal, -1)}><ArrowRight /></button><button className="icon-btn" disabled={stage === stages[stages.length - 1]} onClick={() => move(deal, 1)}><ArrowLeft /></button></footer></article>)}</div></section>)}</div>{adding && <Modal title="הזדמנות חדשה" onClose={() => setAdding(false)}><form className="form-grid" onSubmit={submit}><Field label="שם ההזדמנות"><input name="title" required /></Field><Field label="לקוח"><CreatableSelect label="לקוח" name="contactId" emptyOption={{ value: '', label: 'ללא' }} options={workspace.contacts.map(contact => ({ value: contact.id, label: contact.name }))} extraFields={[{ key: 'email', label: 'מייל (אופציונלי)', type: 'email' }]} onCreate={(name, details) => { const id = uid('contact'); setWorkspace(current => ({ ...current, contacts: [...current.contacts, { id, name, email: details.email || '', status: 'פעיל', tags: [], createdAt: nowIso() }] })); return id }} /></Field><Field label="סכום"><input name="amount" type="number" min="0" /></Field><Field label="פעולה הבאה"><input name="nextAction" /></Field><div className="form-actions"><button className="primary">שמירה</button></div></form></Modal>}</>
}

export function FinancePage({ workspace, setWorkspace }: { workspace: Workspace; setWorkspace: React.Dispatch<React.SetStateAction<Workspace>> }) {
  const [adding, setAdding] = useState(false)
  const total = workspace.quotes.reduce((sum, quote) => sum + quote.amount, 0); const paid = workspace.quotes.reduce((sum, quote) => sum + quote.paidAmount, 0)
  const submit = (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); const data = new FormData(event.currentTarget); const quote: Quote = { id: uid('quote'), number: String(data.get('number') || `R-${new Date().getFullYear()}-${workspace.quotes.length + 1}`), title: String(data.get('title') || ''), amount: Number(data.get('amount') || 0), status: 'טיוטה', issuedAt: new Date().toISOString().slice(0, 10), paidAmount: 0, contactId: String(data.get('contactId') || '') || undefined, projectId: String(data.get('projectId') || '') || undefined }; setWorkspace((current) => ({ ...current, quotes: [...current.quotes, quote] })); setAdding(false) }
  return <><div className="metric-grid two"><article className="metric card"><span className="metric-icon brand"><CircleDollarSign /></span><div><small>הצעות / חיובים</small><strong>{money(total)}</strong><p>{workspace.quotes.length} מסמכים</p></div></article><article className="metric card"><span className="metric-icon good"><CircleDollarSign /></span><div><small>שולם</small><strong>{money(paid)}</strong><p>{money(Math.max(0, total - paid))} פתוח</p></div></article></div><section className="card"><div className="card-head"><div><h2>הצעות מחיר וחיובים</h2><p>ניהול מסמכים וסטטוס תשלום</p></div><button className="primary" onClick={() => setAdding(true)}><Plus /> מסמך חדש</button></div><div className="table-scroll"><table className="data-table"><thead><tr><th>מספר</th><th>כותרת</th><th>לקוח / פרויקט</th><th>סכום</th><th>שולם</th><th>סטטוס</th></tr></thead><tbody>{workspace.quotes.map((quote) => <tr key={quote.id}><td>{quote.number}</td><td><strong>{quote.title}</strong></td><td>{workspace.projects.find((project) => project.id === quote.projectId)?.name || workspace.contacts.find((contact) => contact.id === quote.contactId)?.name}</td><td>{money(quote.amount)}</td><td><input className="cell-input money-input" type="number" value={quote.paidAmount} onChange={(e) => setWorkspace((current) => ({ ...current, quotes: current.quotes.map((item) => item.id === quote.id ? { ...item, paidAmount: Number(e.target.value) } : item) }))} /></td><td><BusinessSelect family="quote_status" label="סטטוס חיוב" className="cell-input" value={quote.status} legacy={workspace.quotes.map(quote => quote.status)} onValueChange={value => setWorkspace(current => ({...current,quotes:current.quotes.map(item => item.id===quote.id ? {...item,status:value as Quote["status"]} : item)}))} /></td></tr>)}</tbody></table>{!workspace.quotes.length && <EmptyState title="אין מסמכים פיננסיים" text="ניתן לשמור הצעות מחיר, סכומים וסטטוסי תשלום במערכת." />}</div></section>{adding && <Modal title="מסמך פיננסי חדש" onClose={() => setAdding(false)}><form className="form-grid" onSubmit={submit}><Field label="כותרת"><input name="title" required /></Field><Field label="מספר"><input name="number" placeholder="נוצר אוטומטית אם ריק" /></Field><Field label="סכום"><input name="amount" type="number" min="0" required /></Field><Field label="לקוח"><CreatableSelect label="לקוח" name="contactId" emptyOption={{ value: '', label: 'ללא' }} options={workspace.contacts.map(contact => ({ value: contact.id, label: contact.name }))} extraFields={[{ key: 'email', label: 'מייל (אופציונלי)', type: 'email' }]} onCreate={(name, details) => { const id = uid('contact'); setWorkspace(current => ({ ...current, contacts: [...current.contacts, { id, name, email: details.email || '', status: 'פעיל', tags: [], createdAt: nowIso() }] })); return id }} /></Field><Field label="פרויקט"><CreatableSelect label="פרויקט" name="projectId" emptyOption={{ value: '', label: 'ללא' }} options={workspace.projects.map(project => ({ value: project.id, label: project.name }))} extraFields={[{ key: 'address', label: 'כתובת הפרויקט', required: true }]} onCreate={(name, details) => { const id = uid('project'); setWorkspace(current => ({ ...current, projects: [...current.projects, { id, name, address: details.address.trim(), clientIds: [], status: 'בתכנון', progress: 0, createdAt: nowIso() }] })); return id }} /></Field><div className="form-actions"><button className="primary">שמירה</button></div></form></Modal>}</>
}

export function TeamPage({ workspace, setWorkspace }: { workspace: Workspace; setWorkspace: React.Dispatch<React.SetStateAction<Workspace>> }) {
  const [adding, setAdding] = useState(false)
  const submit = (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); const data = new FormData(event.currentTarget); const member: TeamMember = { id: uid('member'), name: String(data.get('name') || ''), email: String(data.get('email') || ''), role: String(data.get('role') || 'מפקח') as TeamMember['role'], active: true }; setWorkspace((current) => ({ ...current, team: [...current.team, member] })); setAdding(false) }
  return <section className="card"><div className="card-head"><div><h2>צוות והרשאות</h2><p>אחראים למשימות, תפקידים ונראות</p></div><button className="primary" onClick={() => setAdding(true)}><Plus /> איש צוות</button></div><div className="team-grid">{workspace.team.map((member) => <article className="team-card" key={member.id}><span className="avatar large">{member.name.slice(0, 2)}</span><strong>{member.name}</strong><span>{member.email}</span><Chip tone={member.active ? 'good' : 'neutral'}>{member.role}</Chip><label className="switch-line"><input type="checkbox" checked={member.active} onChange={(e) => setWorkspace((current) => ({ ...current, team: current.team.map((item) => item.id === member.id ? { ...item, active: e.target.checked } : item) }))} /> פעיל</label></article>)}{!workspace.team.length && <EmptyState title="הצוות עדיין ריק" text="הוסיפו את האנשים שיופיעו כאחראים במשימות ובדוחות." />}</div>{adding && <Modal title="איש צוות חדש" onClose={() => setAdding(false)}><form className="form-grid" onSubmit={submit}><Field label="שם"><input name="name" required /></Field><Field label="מייל"><input name="email" type="email" required /></Field><Field label="תפקיד"><select name="role"><option>מנהל</option><option>מפקח</option><option>מהנדס</option><option>משרד</option><option>צפייה</option></select></Field><div className="form-actions"><button className="primary">שמירה</button></div></form></Modal>}</section>
}

export function ImportCenter({ workspace, setWorkspace, canImport }: { workspace: Workspace; setWorkspace: React.Dispatch<React.SetStateAction<Workspace>>; canImport: boolean }) {
  const [sampleProjectId, setSampleProjectId] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [pending, setPending] = useState<{ contacts: Contact[]; files: string[] } | null>(null)
  const [pendingTasks, setPendingTasks] = useState<{ tasks: Task[]; fileName: string } | null>(null)

  const importFile = async (file: File, kind: 'contacts' | 'tasks') => {
    if (!canImport || busy) return
    setMessage('')
    setError('')
    setBusy(true)
    try {
      validateImportFile(file)
      const buffer = await file.arrayBuffer()
      const rows = await readImportRows(buffer, /\.csv$/i.test(file.name), kind)

      if (kind === 'contacts') {
        const contacts: Contact[] = mapContactImportRows(rows).map((contact) => ({ ...contact, id: uid('contact'), createdAt: nowIso() }))
        if (!contacts.length) throw new Error('לא נמצאה עמודת שם תקינה')
        setPending({ contacts, files: [file.name] })
      } else {
        const tasks: Task[] = rows.map((row, index): Task | null => {
          const title = String(row['משימה'] || row.title || row.Task || '').trim()
          if (!title) return null
          const projectReference = row['projectId'] || row['פרויקט'] || row['שם פרויקט'] || row['project'] || ''
          let projectId: string | undefined
          try { projectId = resolveTaskProjectReference(workspace.projects, projectReference) }
          catch (e) { throw new Error(`רשומה ${index + 1}: ${e instanceof Error ? e.message : 'פרויקט לא תקין'}`) }
          const requestedStatus = String(row['סטטוס'] || 'טרם התחיל')
          const status = workspace.taskStatuses.find(value=>choiceKey(value)===choiceKey(requestedStatus))
          if (!status) throw new Error(`רשומה ${index + 1}: הסטטוס "${requestedStatus}" אינו מוגדר. יש להוסיף אותו בהגדרות המשימות לפני הייבוא.`)
          return {
            id: uid('task'), projectId, title,
            description: String(row['הערות'] || row.notes || ''),
            status, priority: 'רגילה',
            startDate: String(row['תאריך התחלה'] || '') || undefined,
            ...taskDeadlineFields(String(row['תאריך סיום'] || ''),String(row['שעת יעד'] || ''),workspace.settings.timeZone),
            followUpDate: String(row['מועד מעקב'] || '') || undefined,
            emailTo: String(row['מייל'] || '') || undefined, custom: {},
            order: workspace.tasks.length + index + 1, createdAt: nowIso(),
          }
        }).filter((task): task is Task => task !== null)
        if (!tasks.length) throw new Error('לא נמצאו משימות תקינות')
        setPendingTasks({ tasks, fileName: file.name })
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'ייבוא הקובץ נכשל')
    } finally { setBusy(false) }
  }

  const onPick = (event: React.ChangeEvent<HTMLInputElement>, kind: 'contacts' | 'tasks') => {
    const files = Array.from(event.currentTarget.files || [])
    event.currentTarget.value = ''
    if (!canImport || busy || !files.length) return
    if (kind === 'tasks') { void importFile(files[0], kind); return }
    setMessage(''); setError(''); setPending(null); setBusy(true)
    void Promise.all(files.map(async (file) => {
      validateImportFile(file)
      const rows = await readImportRows(await file.arrayBuffer(), /\.csv$/i.test(file.name), 'contacts')
      const contacts = mapContactImportRows(rows).map((contact) => ({ ...contact, id: uid('contact'), createdAt: nowIso() }))
      if (!contacts.length) throw new Error(`${file.name}: לא נמצאו אנשי קשר לייבוא`)
      return contacts
    })).then((contacts) => setPending({ contacts: contacts.flat(), files: files.map((file) => file.name) }))
      .catch((e) => setError(e instanceof Error ? e.message : 'ייבוא הקובץ נכשל'))
      .finally(() => setBusy(false))
  }

  const preview = pending ? planProjectContactImport(workspace.contacts, workspace.projects, pending.contacts) : null
  const taskPreview = pendingTasks ? appendUniqueTasks(workspace.tasks, pendingTasks.tasks) : null

  return <div className="import-grid">
    {!canImport && <div className="info-banner"><FileSpreadsheet /> קיימת הרשאת צפייה בלבד. כדי לייבא קבצים נדרשת גם הרשאת הוספה.</div>}
    <section className="card import-card"><button type="button" className="secondary" disabled={!canImport || busy} onClick={() => setPending({contacts:workspace.contacts,files:['בדיקת הפניות פרויקט באנשי קשר קיימים']})}>בדיקה ותיקון שיוכי פרויקטים קיימים</button><span><UsersRound /></span><h2>ייבוא לקוחות</h2><p>Excel או CSV, כולל רשימות עורכי דין ואנשי קשר. הכותרות מזוהות אוטומטית גם אחרי שורות כותרת. ניתן לבחור כמה קבצים יחד.</p><label className="upload-button" aria-disabled={!canImport}><Upload /> בחירת קובץ<input disabled={!canImport || busy} aria-label="ייבוא קובץ לקוחות" multiple type="file" accept=".xlsx,.xls,.csv" onChange={(e) => onPick(e, 'contacts')} /></label></section>
    <section className="card import-card"><span><ListChecks /></span><h2>ייבוא משימות</h2><p>1. הורידו דוגמה ומלאו את המשימות. 2. בחרו קובץ. 3. בדקו את התצוגה המקדימה ואשרו את הייבוא.</p>
      <label>פרויקט לדוגמה<BoundedSelect aria-label="פרויקט לדוגמה" value={sampleProjectId} onChange={event => setSampleProjectId(event.target.value)}><option value="">ללא שיוך לפרויקט</option>{workspace.projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}</BoundedSelect></label>
      <button type="button" className="secondary" onClick={() => downloadTaskImportSample(sampleProjectId)}>הורדת CSV לדוגמה בעברית</button>
      <button type="button" className="secondary" onClick={() => void downloadTaskImportExcel(sampleProjectId).catch(() => setError('הורדת Excel נכשלה. ניתן להשתמש בדוגמת CSV.'))}>הורדת Excel לדוגמה בעברית</button>
      <p>עמודת חובה: <strong>משימה</strong>. עמודות רשות: פרויקט, סטטוס, תאריך התחלה, תאריך סיום, מועד מעקב, הערות, מייל. ניתן להשתמש גם בכותרות באנגלית: Task, Project, Status, Start Date, Due Date, Follow Up Date, Description, Email.</p>
      <p>פרויקט: שם מדויק וחד־משמעי או מזהה קיים. {sampleProjectId ? <>בדוגמה שנבחרה: <bdi>{sampleProjectId}</bdi> = {workspace.projects.find(project => project.id === sampleProjectId)?.name}.</> : 'תא ריק ייצור משימה ללא פרויקט. בחרו פרויקט לעיל כדי לכלול בדוגמה מזהה תקין.'} פרויקט לא מוכר או שם כפול יעצרו את הייבוא.</p>
      <p>תאריכים: <bdi>2026-10-27</bdi>, <bdi>27/10/2026</bdi> או <bdi>27.10.2026</bdi>. ב־Excel אפשר גם תא תאריך. סטטוס ריק יקבל “טרם התחיל”; ערכים מותרים: {workspace.taskStatuses.join(' · ')}.</p>
      <p>שמרו CSV בקידוד UTF-8 (עם BOM או בלעדיו). Excel נקרא מכל גיליונות הנתונים. עד 10 MB ועד 20,000 רשומות. שורות ריקות וכותרות חוזרות ידולגו; כפילויות יוצגו לפני האישור ומשימות קיימות יישמרו.</p>
      <label className="upload-button" aria-disabled={!canImport}><FileSpreadsheet /> בחירת קובץ<input disabled={!canImport || busy} aria-label="ייבוא קובץ משימות" type="file" accept=".xlsx,.xls,.csv" onChange={(e) => onPick(e, 'tasks')} /></label>
      <p>לאחר הייבוא המתינו לאישור השמירה. המשימות יופיעו במסך “משימות” ובתוך הפרויקט ששויך. <a href="/samples/rameng-task-import-he.csv" download>דוגמה כללית ללא פרויקט</a></p>
    </section>
    {busy && <div className="info-banner" role="status">קורא את הקבצים...</div>}
    {pending && preview && <Modal wide title="תצוגה מקדימה של ייבוא לקוחות" onClose={() => setPending(null)}><p>{pending.files.join(', ')}</p><p>{preview.added} אנשי קשר חדשים · {preview.matched} אנשי קשר קיימים · {preview.associations} שיוכים חדשים לפרויקטים</p><p>פרטי התפקיד, החברה, הטלפונים, הכתובת והעמודות הנוספות יישמרו בכרטיס הלקוח. קישורים נוצרים רק לפרויקט קיים עם שם חד-משמעי. פרטים קיימים אינם נדרסים.</p><div className="table-scroll"><table className="data-table"><thead><tr><th>שם</th><th>חברה</th><th>תפקיד</th><th>טלפון</th><th>נייד</th><th>מייל</th></tr></thead><tbody>{pending.contacts.slice(0, 10).map((contact) => <tr key={contact.id}><td>{contact.name}</td><td>{contact.company}</td><td>{contact.role}</td><td dir="ltr">{contact.phone}</td><td dir="ltr">{contact.mobile}</td><td>{contact.email}</td></tr>)}</tbody></table></div>{preview.issues.length > 0 && <div role="status"><h3>הפניות הדורשות בדיקה — לא ישויכו</h3>{preview.issues.map((issue,index) => <p key={index}>{issue.contact} · {issue.reference} · {issue.reason}</p>)}</div>}{pending.contacts.length > 10 && <p>מוצגות 10 הרשומות הראשונות מתוך {pending.contacts.length}.</p>}<div className="form-actions"><button type="button" className="secondary" onClick={() => setPending(null)}>ביטול</button><button type="button" className="primary" disabled={!canImport || (!preview.added && !preview.associations)} onClick={() => { if (!canImport) return; setWorkspace(current => { const result = planProjectContactImport(current.contacts,current.projects,pending.contacts); return {...current,contacts:result.contacts,projects:result.projects} }); setMessage(`יובאו ${preview.added} אנשי קשר ונוספו ${preview.associations} שיוכים לפרויקטים`); setPending(null) }}>אישור ייבוא ושיוך אנשי קשר</button></div></Modal>}
    {pendingTasks && taskPreview && <Modal wide title="תצוגה מקדימה של ייבוא משימות" onClose={() => setPendingTasks(null)}>
      <p>{pendingTasks.fileName}</p>
      <p>{taskPreview.added} משימות חדשות · {taskPreview.skipped} כפילויות ידולגו</p>
      <p>הייבוא אינו משנה משימות קיימות. פרויקטים חייבים להיות קיימים ובעלי שם חד-משמעי. ניתן לייבא מחדש ללא שכפול משימות זהות.</p>
      <div className="table-scroll"><table className="data-table"><thead><tr><th>משימה</th><th>פרויקט</th><th>סטטוס</th><th>תאריך יעד</th></tr></thead>
        <tbody>{taskPreview.tasks.slice(workspace.tasks.length, workspace.tasks.length + 10).map((task) => <tr key={task.id}><td>{task.title}</td><td>{workspace.projects.find((project) => project.id === task.projectId)?.name || 'ללא פרויקט'}</td><td>{task.status}</td><td>{task.dueDate || ''}</td></tr>)}</tbody>
      </table></div>
      <div className="form-actions"><button type="button" className="secondary" onClick={() => setPendingTasks(null)}>ביטול</button>
        <button type="button" className="primary" disabled={!canImport || !taskPreview.added} onClick={() => {
          if (!canImport) return
          const result = appendUniqueTasks(workspace.tasks, pendingTasks.tasks)
          setWorkspace((current) => ({ ...current, tasks: appendUniqueTasks(current.tasks, pendingTasks.tasks).tasks }))
          setMessage(`יובאו ${result.added} משימות; דולגו ${result.skipped} כפילויות`)
          setPendingTasks(null)
        }}>ייבוא {taskPreview.added} משימות</button></div>
    </Modal>}
    {message && <div className="success-banner" role="status">{message}</div>}
    {error && <div className="error-banner" role="alert">{error}</div>}
  </div>
}

export function AIStudio() {
  const [input, setInput] = useState(''); const [output, setOutput] = useState(''); const [loading, setLoading] = useState(false); const [error, setError] = useState('')
  const run = async () => { if (!input.trim()) return; setLoading(true); setError(''); try { const result = await integrationsApi.rewrite(input, 'general'); setOutput(result.text) } catch (e) { setError(e instanceof Error ? e.message : 'שגיאה') } finally { setLoading(false) } }
  return <section className="card ai-studio"><div className="card-head"><div><h2><Sparkles /> סטודיו AI</h2><p>ניסוח, סיכום וניקוי טקסטים.</p></div></div><div className="ai-columns"><div><label>טקסט מקור</label><textarea rows={14} value={input} onChange={(e) => setInput(e.target.value)} placeholder="הדביקו הערת פיקוח, סיכום פגישה או טקסט למייל..." /><button className="primary" disabled={loading || !input.trim()} onClick={() => void run()}>{loading ? 'מעבד...' : 'ניסוח מחדש'}</button></div><div><label>תוצאה</label><div className="ai-output">{output || 'התוצאה תופיע כאן.'}</div>{output && <button className="secondary" onClick={() => void navigator.clipboard.writeText(output)}>העתקה</button>}</div></div>{error && <div className="error-banner">{error}</div>}</section>
}
