import BoundedSelect from './BoundedSelect'
import LinkedRecordSelect from './LinkedRecordSelect'
import BusinessSelect from './BusinessSelect'
import { jerusalemInstant, jerusalemDate, taskCalendarTime } from '../lib/taskTime'
import { CategoryPicker } from './Categories'
import { taskCalendarDates } from '../lib/taskCalendar'
import DriveConnection from './DriveConnection'
import { useContext, useEffect, useMemo, useState, useRef, type FormEvent } from 'react'
import { WorkspaceSaveContext } from './WorkspaceSave'
import { CalendarPlus, ExternalLink, FileText, RefreshCw, Upload } from 'lucide-react'
import DeleteButton from './RecordDelete'
import { integrationsApi } from '../lib/api'
import { getCurrentUser, uploadFile } from '../lib/backend'
import { updatePlan, validateProjectUpload } from '../lib/planRevision'
import type { CalendarEvent, FileRecord, Workspace } from '../types'
import type { AreaPermissions } from '../lib/permissions'
import { Chip, EmptyState, Field, Modal, StoredFileLink, PdfReaderButton, dateTimeLabel, nowIso, uid } from './common'

// Google metadata stays in the caller's personal display state. Shared records
// retain their project/task links without hiding their matching Google event.
export function mergeCalendarEvents(shared: CalendarEvent[], personal: CalendarEvent[]) {
  const sameEvent = (left: CalendarEvent, right: CalendarEvent) => right.googleLocalEventId ? left.id === right.googleLocalEventId : !right.googleProjectLinked && left.title === right.title && Date.parse(left.start) === Date.parse(right.start)
  return [...shared.map(item => {
    const google = personal.find(candidate => sameEvent(item, candidate))
    return google ? { ...item, ...(google.googleLocalEventId ? { title: google.title, start: google.start, end: google.end, location: google.location, notes: google.notes } : {}), googleEventId: google.googleEventId, googleHtmlLink: google.googleHtmlLink, googleEtag: google.googleEtag, googleEditable: google.googleEditable, googleLocalEventId: google.googleLocalEventId } : item
  }), ...personal.filter(item => !shared.some(candidate => sameEvent(candidate, item)))]
}

export function CalendarPage({ orgId, workspace, setWorkspace, onProject, onTask, startCreating = false, canEdit = true, permissions }: { orgId: string; workspace: Workspace; setWorkspace: React.Dispatch<React.SetStateAction<Workspace>>; onProject?: (id: string) => void; onTask?: (id: string) => void; startCreating?: boolean; canEdit?: boolean; permissions?: AreaPermissions }) {
  const calendarPermissions: AreaPermissions = permissions || { view: true, create: canEdit, edit: canEdit, status: canEdit, delete: canEdit }
  const canCreate = calendarPermissions.create
  const canSync = calendarPermissions.view
  const [editingEvent, setEditingEvent] = useState<CalendarEvent | null>(null)
  const [linkingEvent,setLinkingEvent] = useState<CalendarEvent | null>(null)
  const [linkProjectId,setLinkProjectId] = useState('')
  const { commit } = useContext(WorkspaceSaveContext)
  const [mutationBusy, setMutationBusy] = useState(false)
  const [mutationMessage, setMutationMessage] = useState('')
  const mutationLock = useRef(false)
  const [personalEvents, setPersonalEvents] = useState<CalendarEvent[]>([])
  const today = new Date(`${jerusalemDate(new Date().toISOString())}T12:00:00`)
  const dateKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
  const [adding, setAdding] = useState(startCreating && canCreate)
  const [syncing, setSyncing] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState('')
  const [error, setError] = useState('')
  const [eventProjectId, setEventProjectId] = useState('')
  const [eventTaskId, setEventTaskId] = useState('')
  const [month, setMonth] = useState(() => new Date(today.getFullYear(), today.getMonth(), 1))
  const [selectedDate, setSelectedDate] = useState(() => dateKey(today))
  const [calendarSearch, setCalendarSearch] = useState('')
  const [taskDateMode, setTaskDateMode] = useState<'due' | 'all'>('all')
  const [calendarProjectFilter, setCalendarProjectFilter] = useState('הכל')
  const [calendarItemFilter, setCalendarItemFilter] = useState<'הכל' | 'אירועים' | 'משימות'>('הכל')
  const [calendarSourceFilter, setCalendarSourceFilter] = useState<'הכל' | 'Google' | 'מקומי'>('הכל')

  const sync = async (force = false) => {
    setSyncing(true)
    setError('')
    try {
      const from = new Date(new Date().setUTCHours(0, 0, 0, 0) - 30 * 86400000).toISOString()
      const to = new Date(new Date().setUTCHours(0, 0, 0, 0) + 180 * 86400000).toISOString()
      const { items, partial } = await integrationsApi.calendarEvents(from, to, force, orgId)
      if (partial) setError('מוצגים עד 2,500 אירועי Google בטווח הנוכחי. פתחו את היומן ב-Google להצגת השאר.')
      setPersonalEvents(items.map((item) => ({ id: `google-${item.id}`, googleProjectLinked:item.projectLinkExplicit, projectId:item.sourceOrgId === orgId ? item.sourceProjectId || undefined : undefined, taskId: item.sourceOrgId === orgId ? item.sourceTaskId : undefined, googleTaskManaged: !!item.sourceTaskId && item.sourceOrgId === orgId, title: item.summary, start: item.start, end: item.end, location: item.location, googleEventId: item.id, googleHtmlLink: item.htmlLink, googleEtag: item.etag, googleEditable: item.editable && (!item.sourceOrgId || item.sourceOrgId === orgId), googleLocalEventId: item.sourceOrgId === orgId ? item.localEventId : undefined, notes: item.description })))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'שגיאת סנכרון')
    } finally {
      setSyncing(false)
    }
  }

  useEffect(() => { if (canSync) void sync(); const refresh = () => { if (canSync) void sync() }; window.addEventListener('rameng-google-synced', refresh); window.addEventListener('rameng-calendar-synced', refresh); return () => {window.removeEventListener('rameng-google-synced', refresh);window.removeEventListener('rameng-calendar-synced', refresh)} }, [canSync])

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (submitting) return
    const data = new FormData(event.currentTarget)
    setFormError('')
    let start: Date; let end: Date | undefined
    try {
      const rawStart = String(data.get('start')); const rawEnd = String(data.get('end') || '')
      start = new Date(jerusalemInstant(rawStart.slice(0, 10), rawStart.slice(11, 16)))
      end = rawEnd ? new Date(jerusalemInstant(rawEnd.slice(0, 10), rawEnd.slice(11, 16))) : undefined
    } catch (e) { setFormError((e as Error).message); return }
    if (!String(data.get('title') || '').trim() || Number.isNaN(start.getTime())) { setFormError('יש להזין כותרת ותאריך התחלה תקינים.'); return }
    if (end && (Number.isNaN(end.getTime()) || end <= start)) { setFormError('מועד הסיום חייב להיות אחרי מועד ההתחלה.'); return }
    setSubmitting(true)
    setError('')
    const item: CalendarEvent = {
      id: uid('event'),
      title: String(data.get('title') || '').trim(),
      start: start.toISOString(),
      end: end?.toISOString(),
      location: String(data.get('location') || ''),
      notes: String(data.get('notes') || ''),
      projectId: eventProjectId || undefined,
      taskId: eventTaskId || undefined,
    }
    if (data.get('google') === 'on') {
      try {
        const created = await integrationsApi.createCalendarEvent({ orgId, projectId:item.projectId, localEventId: item.id, requestKey: item.id, summary: item.title, start: item.start, end: item.end, description: item.notes, location: item.location })
        setPersonalEvents((current) => [...current, { ...item, id: `google-${created.id}`, googleEventId: created.id, googleHtmlLink: created.htmlLink, googleEtag: created.etag, googleEditable: true, googleLocalEventId: item.id }])
      } catch (e) {
        setError(`האירוע נשמר במערכת, אבל Google Calendar לא עודכן: ${e instanceof Error ? e.message : 'שגיאה לא ידועה'}`)
      }
    }
    setWorkspace((current) => ({ ...current, events: [...current.events, item] }))
    setSelectedDate(jerusalemDate(item.start))
    setMonth(new Date(new Date(item.start).getFullYear(), new Date(item.start).getMonth(), 1))
    setAdding(false)
    setSubmitting(false)
  }

  const localInput = (instant: string) => {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jerusalem',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(instant)).map(part => [part.type,part.value]))
    return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`
  }
  const mutateEvent = async (item: CalendarEvent, changes?: {title:string;start:string;end:string;location:string;notes:string}) => {
    if (mutationLock.current) return
    mutationLock.current=true;setMutationBusy(true);setError('');setMutationMessage('')
    try {
      if (item.googleEventId) {
        if (changes) await integrationsApi.updateCalendarEvent({orgId,id:item.googleEventId,etag:item.googleEtag || '',summary:changes.title,start:changes.start,end:changes.end,location:changes.location,description:changes.notes})
        else await integrationsApi.deleteCalendarEvent({orgId,id:item.googleEventId,etag:item.googleEtag || ''})
        // Only explicit provider metadata can associate a shared CRM record.
        if (item.googleLocalEventId) setWorkspace(current => ({...current,events:changes ? current.events.map(event => event.id===item.googleLocalEventId ? {...event,...changes} : event) : current.events.filter(event => event.id!==item.googleLocalEventId)}))
        await sync(true)
      } else setWorkspace(current => ({...current,events:changes ? current.events.map(event => event.id===item.id ? {...event,...changes} : event) : current.events.filter(event => event.id!==item.id)}))
      setEditingEvent(null);setMutationMessage(changes ? 'האירוע עודכן. שינויים במערכת נשמרים בנפרד ביומן השמירה.' : 'האירוע נמחק. שינויים במערכת נשמרים בנפרד ביומן השמירה.')
    } catch (e) {setError(e instanceof Error ? e.message : 'עדכון האירוע נכשל. רעננו ונסו שוב.')}
    finally {mutationLock.current=false;setMutationBusy(false)}
  }
  const monthStart = new Date(month.getFullYear(), month.getMonth(), 1)
  const gridStart = new Date(monthStart)
  gridStart.setDate(monthStart.getDate() - monthStart.getDay())
  const days = Array.from({ length: 42 }, (_, index) => {
    const day = new Date(gridStart)
    day.setDate(gridStart.getDate() + index)
    return day
  })
  const monthLabel = new Intl.DateTimeFormat('he-IL-u-ca-gregory', { month: 'long', year: 'numeric' }).format(month)
  const todayKey = dateKey(today)
  const weekdayLabels = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳']
  const filteredCalendarEvents = useMemo(() => mergeCalendarEvents(workspace.events, personalEvents).filter((item) => {
    const project = workspace.projects.find((entry) => entry.id === item.projectId)
    const task = workspace.tasks.find((entry) => entry.id === item.taskId)
    const q = calendarSearch.trim().toLowerCase()
    if (q && !`${item.title} ${item.location || ''} ${item.notes || ''} ${project?.name || ''} ${project?.address || ''} ${task?.title || ''}`.toLowerCase().includes(q)) return false
    if (calendarProjectFilter !== 'הכל') {
      if (calendarProjectFilter === '__none__' && item.projectId) return false
      if (calendarProjectFilter !== '__none__' && item.projectId !== calendarProjectFilter) return false
    }
    if (calendarSourceFilter === 'Google' && !item.googleEventId) return false
    if (calendarSourceFilter === 'מקומי' && item.googleEventId) return false
    return true
  }), [workspace.events, personalEvents, workspace.projects, workspace.tasks, calendarSearch, calendarProjectFilter, calendarSourceFilter])
  const eventsFor = (key: string) => calendarItemFilter === 'משימות' ? [] : filteredCalendarEvents.filter((item) => jerusalemDate(item.start) === key && !(item.googleTaskManaged && workspace.tasks.some(task => task.id === item.taskId))).sort((a, b) => a.start.localeCompare(b.start))
  const selectedEvents = eventsFor(selectedDate)
  const tasksFor = (day: string) => calendarItemFilter === 'אירועים' ? [] : workspace.tasks.filter((task) => {
    if (!taskCalendarDates(task, taskDateMode).some((item) => item.date === day)) return false
    if (calendarProjectFilter !== 'הכל') {
      if (calendarProjectFilter === '__none__' && task.projectId) return false
      if (calendarProjectFilter !== '__none__' && task.projectId !== calendarProjectFilter) return false
    }
    const project = workspace.projects.find((entry) => entry.id === task.projectId)
    const q = calendarSearch.trim().toLowerCase()
    return !q || `${task.title} ${task.description || ''} ${task.emailTo || ''} ${project?.name || ''} ${project?.address || ''}`.toLowerCase().includes(q)
  })
  const selectedTasks = tasksFor(selectedDate)

  return <div className="calendar-page">{mutationMessage && <p role="status" className="success-banner">{mutationMessage}</p>}
    <section className="card calendar-month-card">
      <div className="calendar-toolbar">
        <div><h2>יומן</h2><strong>{monthLabel}</strong></div>
        <div className="calendar-toolbar-actions">
          <button type="button" className="secondary" onClick={() => { const next = new Date(today.getFullYear(), today.getMonth(), 1); setMonth(next); setSelectedDate(todayKey) }}>היום</button>
          <button type="button" className="icon-btn" aria-label="החודש הקודם" onClick={() => setMonth((current) => new Date(current.getFullYear(), current.getMonth() - 1, 1))}>‹</button>
          <button type="button" className="icon-btn" aria-label="החודש הבא" onClick={() => setMonth((current) => new Date(current.getFullYear(), current.getMonth() + 1, 1))}>›</button>
          {canSync && <button type="button" className="secondary" onClick={() => { window.dispatchEvent(new Event('rameng-task-calendar-sync')); void sync(true) }} disabled={syncing}><RefreshCw /> {syncing ? 'מסנכרן...' : 'סנכרון Google'}</button>}
          {canCreate && <button type="button" className="primary" onClick={() => { setEventProjectId(''); setEventTaskId(''); setAdding(true) }}><CalendarPlus /> אירוע</button>}
        </div>
      </div>
      <div className="list-filter-panel calendar-filter-panel">
        <label className="list-filter-field filter-grow"><span>חיפוש</span><input value={calendarSearch} onChange={(e) => setCalendarSearch(e.target.value)} placeholder="אירוע, משימה, כתובת, מיקום או פרויקט" /></label>
        <label className="list-filter-field"><span>פרויקט</span><BoundedSelect aria-label="פרויקט" value={calendarProjectFilter} onChange={(e) => setCalendarProjectFilter(e.target.value)}><option value="הכל">כל הפרויקטים</option><option value="__none__">ללא פרויקט</option>{workspace.projects.map((project) => <option key={project.id} value={project.id}>{project.name} — {project.address || 'כתובת חסרה'}</option>)}</BoundedSelect></label>
        <label className="list-filter-field"><span>סוג</span><select value={calendarItemFilter} onChange={(e) => setCalendarItemFilter(e.target.value as 'הכל' | 'אירועים' | 'משימות')}><option>הכל</option><option>אירועים</option><option>משימות</option></select></label>
        <label className="list-filter-field"><span>תאריכי משימות</span><select aria-label="תאריכי משימות ביומן" value={taskDateMode} onChange={event => setTaskDateMode(event.target.value as 'due' | 'all')}><option value="due">תאריך יעד</option><option value="all">התחלה, יעד ומעקב</option></select></label>
        <label className="list-filter-field"><span>מקור אירוע</span><select value={calendarSourceFilter} onChange={(e) => setCalendarSourceFilter(e.target.value as 'הכל' | 'Google' | 'מקומי')} disabled={calendarItemFilter === 'משימות'}><option>הכל</option><option>Google</option><option>מקומי</option></select></label>
        <button type="button" className="secondary compact-filter-clear" onClick={() => { setCalendarSearch(''); setCalendarProjectFilter('הכל'); setCalendarItemFilter('הכל'); setCalendarSourceFilter('הכל'); setTaskDateMode('all') }}>ניקוי סינון</button>
      </div>
      {error && <div className="error-banner">{error}</div>}
      <div className="month-grid" role="group" aria-label={`יומן ${monthLabel}`}>
        {weekdayLabels.map((label) => <div className="month-weekday" aria-hidden="true" key={label}>{label}</div>)}
        {days.map((day) => {
          const key = dateKey(day)
          const dueTasks = tasksFor(key)
          const dayEvents = [...eventsFor(key), ...dueTasks.map(task => ({ id: `task-date-${task.id}`, title: `${taskCalendarDates(task, taskDateMode).filter(item => item.date === key).map(item => item.label).join(' / ')}: ${task.title}${taskCalendarTime(task, key) ? ` · ${taskCalendarTime(task, key)}` : ''}` }))]
          const inMonth = day.getMonth() === month.getMonth()
          const classes = ['month-day', inMonth ? '' : 'outside', key === todayKey ? 'today' : '', key === selectedDate ? 'selected' : ''].filter(Boolean).join(' ')
          return <button type="button" aria-pressed={key === selectedDate} aria-label={`${day.toLocaleDateString("he-IL-u-ca-gregory",{dateStyle:"full"})}, ${dayEvents.length} פריטים`} className={classes} key={key} onClick={() => { setSelectedDate(key); document.querySelector('.selected-day-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }}>
            <span className="month-day-number">{day.getDate()}</span>
            <div className="month-day-items">{dayEvents.slice(0, 3).map((item) => <span key={item.id} title={item.title}>{item.title}</span>)}{dayEvents.length > 3 && <small>+{dayEvents.length - 3} נוספים — לחצו לפתיחת היום</small>}</div>
          </button>
        })}
      </div>
    </section>

    <section className="card selected-day-card">
      <div className="card-head"><div><h2>{new Intl.DateTimeFormat('he-IL-u-ca-gregory', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(`${selectedDate}T12:00:00`))}</h2><p>אירועים ומשימות לתאריך שנבחר</p></div></div>
      <div className="selected-day-list">
        {selectedEvents.map((item) => <article key={item.id} className="selected-day-item"><div className="calendar-date"><strong>{new Intl.DateTimeFormat('he-IL', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jerusalem' }).format(new Date(item.start))}</strong><span>אירוע</span></div><div><strong>{item.title}</strong><small>{dateTimeLabel(item.start)}{item.location ? ` · ${item.location}` : ''}</small><div className="context-links">{item.projectId && onProject && <button type="button" onClick={() => onProject(item.projectId!)}>פרויקט: {workspace.projects.find((project) => project.id === item.projectId)?.address || workspace.projects.find((project) => project.id === item.projectId)?.name || 'פתיחה'}</button>}{item.taskId && onTask && <button type="button" onClick={() => onTask(item.taskId!)}>פתיחת המשימה</button>}</div></div>{calendarPermissions.delete && !item.googleEventId && <DeleteButton message={`למחוק את האירוע "${item.title}"?`} onConfirm={() => setWorkspace((current) => ({ ...current, events: current.events.filter((event) => event.id !== item.id) }))} />}{calendarPermissions.edit && !item.taskId && !item.googleTaskManaged && <button type="button" className="secondary" disabled={mutationBusy} onClick={()=>{setError('');setLinkProjectId(item.projectId || '');setLinkingEvent(item)}}>שיוך לפרויקט</button>}{calendarPermissions.edit && (!item.googleEventId || item.googleEditable) && <button type="button" className="secondary" disabled={mutationBusy} onClick={() => {setError('');setEditingEvent(item)}}>{item.googleEventId ? 'עריכה ב-Google' : 'עריכת אירוע'}</button>}{calendarPermissions.delete && item.googleEventId && item.googleEditable && !mutationBusy && <DeleteButton label="מחיקה ב-Google" message={`למחוק את האירוע "${item.title}" ב-Google${item.googleLocalEventId ? ' ואת האירוע המקושר במערכת' : ' בלבד'}?`} onConfirm={() => void mutateEvent(item)} />}{item.googleEventId && <Chip tone="brand">Google</Chip>}{item.googleHtmlLink && <a className="icon-btn" href={item.googleHtmlLink} target="_blank" rel="noreferrer" aria-label={`פתיחת ${item.title} ב-Google Calendar`}><ExternalLink /></a>}</article>)}
        {selectedTasks.map((task) => <article key={task.id} className="selected-day-item task-day-item"><div className="calendar-date"><strong>משימה</strong><span>{task.status}</span></div><div><strong>{task.title}{taskCalendarTime(task, selectedDate) && ` · ${taskCalendarTime(task, selectedDate)}`}</strong><small>{taskCalendarDates(task, taskDateMode).filter(item => item.date === selectedDate).map(item => item.label).join(' / ')}{task.emailTo ? ` · ${task.emailTo}` : ''}</small><div className="context-links">{task.projectId && onProject && <button type="button" onClick={() => onProject(task.projectId!)}>פרויקט: {workspace.projects.find((project) => project.id === task.projectId)?.address || workspace.projects.find((project) => project.id === task.projectId)?.name || 'פתיחה'}</button>}{onTask && <button type="button" onClick={() => onTask(task.id)}>פתיחת המשימה</button>}</div></div>{personalEvents.filter(event => event.googleTaskManaged && event.taskId === task.id && jerusalemDate(event.start) === selectedDate).map(event => <a key={event.id} href={event.googleHtmlLink} target="_blank" rel="noreferrer">פתיחת המשימה ב-Google Calendar</a>)}<Chip tone={['בוצע', 'סגור'].includes(task.status) ? 'good' : 'brand'}>{task.status}</Chip></article>)}
        {!selectedEvents.length && !selectedTasks.length && <EmptyState title="אין פריטים בתאריך הזה" text="בחרו יום אחר או הוסיפו אירוע חדש." />}
      </div>
    </section>

    {linkingEvent && <Modal title="שיוך אירוע לפרויקט" onClose={()=>!mutationBusy && setLinkingEvent(null)}><form className="form-grid" onSubmit={async event=>{
      event.preventDefault()
      if (mutationLock.current) return
      mutationLock.current=true;setMutationBusy(true);setError('')
      try {
        const localId=linkingEvent.googleLocalEventId || (!linkingEvent.googleEventId ? linkingEvent.id : '')
        if (localId) {
          setWorkspace(current=>{
            if(!current.events.some(item=>item.id===localId))throw new Error('האירוע כבר אינו זמין. רעננו את היומן.')
            return {...current,events:current.events.map(item=>item.id===localId?{...item,projectId:linkProjectId || undefined}:item)}
          })
          await commit()
          await sync(true)
        } else if (linkingEvent.googleEventId) {
          await integrationsApi.linkCalendarProject({orgId,id:linkingEvent.googleEventId,projectId:linkProjectId})
          setPersonalEvents(current=>current.map(item=>item.googleEventId===linkingEvent.googleEventId?{...item,projectId:linkProjectId || undefined,googleProjectLinked:true}:item))
        }
        setLinkingEvent(null);setMutationMessage('שיוך האירוע לפרויקט נשמר.');window.dispatchEvent(new Event('rameng-calendar-synced'))
      } catch(error){setError(error instanceof Error?error.message:'שמירת השיוך נכשלה')}
      finally{mutationLock.current=false;setMutationBusy(false)}
    }}>{error && <p role="alert" className="error-banner">{error}</p>}<p>{linkingEvent.title}</p><LinkedRecordSelect family="project" label="פרויקט לאירוע" workspace={workspace} setWorkspace={setWorkspace} value={linkProjectId} onValueChange={setLinkProjectId} emptyOption={{value:'',label:'ללא פרויקט'}} /><div className="form-actions"><button type="button" className="secondary" disabled={mutationBusy} onClick={()=>setLinkingEvent(null)}>ביטול</button><button className="primary" disabled={mutationBusy}>{mutationBusy?'שומר...':'שמירת שיוך'}</button></div></form></Modal>}
    {editingEvent && <Modal title={editingEvent.googleEventId ? 'עריכת אירוע ב-Google' : 'עריכת אירוע'} onClose={() => !mutationBusy && setEditingEvent(null)}><form className="form-grid" onSubmit={event => {
      event.preventDefault()
      const data=new FormData(event.currentTarget)
      try {
        const rawStart=String(data.get('start')),rawEnd=String(data.get('end'))
        const start=jerusalemInstant(rawStart.slice(0,10),rawStart.slice(11,16)),end=jerusalemInstant(rawEnd.slice(0,10),rawEnd.slice(11,16))
        if (Date.parse(end)<=Date.parse(start)) throw new Error('מועד הסיום חייב להיות אחרי מועד ההתחלה')
        void mutateEvent(editingEvent,{title:String(data.get('title')).trim(),start,end,location:String(data.get('location') || ''),notes:String(data.get('notes') || '')})
      } catch (e) {setError(e instanceof Error ? e.message : 'תאריך לא תקין')}
    }}>{error && <p role="alert" className="error-banner">{error}</p>}<p>התאריכים והשעות לפי ירושלים. עריכת Google משמרת משתתפים והגדרות אירוע.</p>
      <Field label="כותרת"><input name="title" required defaultValue={editingEvent.title} /></Field>
      <Field label="התחלה"><input name="start" type="datetime-local" required defaultValue={localInput(editingEvent.start)} /></Field>
      <Field label="סיום"><input name="end" type="datetime-local" required defaultValue={localInput(editingEvent.end || new Date(Date.parse(editingEvent.start)+3600000).toISOString())} /></Field>
      <Field label="מיקום"><input name="location" defaultValue={editingEvent.location || ''} /></Field>
      <Field label="הערות"><textarea name="notes" defaultValue={editingEvent.notes || ''} /></Field>
      <div className="form-actions"><button type="button" className="secondary" disabled={mutationBusy} onClick={() => setEditingEvent(null)}>ביטול</button><button type="submit" className="primary" disabled={mutationBusy}>{mutationBusy ? 'שומר...' : 'שמירת האירוע'}</button></div>
    </form></Modal>}
    {canCreate && adding && <Modal title="אירוע חדש" onClose={() => { if (!submitting) { setAdding(false); setFormError('') } }}>
      <form className="form-grid" onSubmit={(e) => void submit(e)}>
        {formError && <div className="error-banner" role="alert">{formError}</div>}
        <Field label="כותרת"><input name="title" required /></Field>
        <Field label="התחלה"><input name="start" type="datetime-local" defaultValue={`${selectedDate}T09:00`} required /></Field>
        <Field label="סיום"><input name="end" type="datetime-local" /></Field>
        <Field label="מיקום"><input name="location" /></Field>
        <Field label="פרויקט"><LinkedRecordSelect family="project" label="פרויקט" workspace={workspace} setWorkspace={setWorkspace} name="projectId" value={eventProjectId} onValueChange={next => { setEventProjectId(next); const selectedTask=workspace.tasks.find(task => task.id===eventTaskId); if(selectedTask && selectedTask.projectId!==next) setEventTaskId("") }} emptyOption={{value:"",label:"ללא"}} /></Field>
        <Field label="משימה"><LinkedRecordSelect family="task" label="משימה" workspace={workspace} setWorkspace={setWorkspace} projectId={eventProjectId || undefined} name="taskId" value={eventTaskId} onValueChange={next => { setEventTaskId(next); const task=workspace.tasks.find(item => item.id===next); if(task?.projectId) setEventProjectId(task.projectId) }} emptyOption={{value:"",label:"ללא"}} /></Field>
        <Field label="הערות"><textarea name="notes" rows={3} /></Field>
        <label className="check-line"><input name="google" type="checkbox" /> יצירה גם ב-Google Calendar (אם מחובר)</label>
        <div className="form-actions"><button className="primary" disabled={submitting}>{submitting ? 'שומר...' : 'שמירה'}</button></div>
      </form>
    </Modal>}
  </div>
}

export function FilesPage({ onManageFolders, onManageProfessions, workspace, setWorkspace, orgId, projectId, onProject, onTask, canEdit = true, permissions }: { workspace: Workspace; setWorkspace: React.Dispatch<React.SetStateAction<Workspace>>; orgId: string; projectId?: string; onManageFolders?: (categoryId?: string) => void; onManageProfessions?: () => void; onProject?: (id: string) => void; onTask?: (id: string) => void; canEdit?: boolean; permissions?: AreaPermissions }) {
  const [actor, setActor] = useState('')
  const [uploadProgress, setUploadProgress] = useState<{ done: number; total: number; name: string } | null>(null)
  const [uploadNotice, setUploadNotice] = useState('')
  useEffect(() => { let active = true; void getCurrentUser().then(user => { if (active && user) setActor(user.id) }).catch(() => {}); return () => { active = false } }, [])
  const patchPlan = (id: string, patch: Parameters<typeof updatePlan>[1]) => {
    const at = nowIso()
    setWorkspace(current => ({ ...current, files: current.files.map(file => file.id === id ? updatePlan(file, patch, actor, at) : file) }))
  }
  const filePermissions: AreaPermissions = permissions || { view: true, create: canEdit, edit: canEdit, status: canEdit, delete: canEdit }
  const [categoryFilter, setCategoryFilter] = useState('')
  const [driveOpen, setDriveOpen] = useState(false)
  const canUpload = filePermissions.create
  const [uploading, setUploading] = useState(false); const [error, setError] = useState(''); const [uploadProjectId, setUploadProjectId] = useState(projectId || ''); const [uploadTaskId, setUploadTaskId] = useState('')
  const [search, setSearch] = useState('')
  const [projectFilter, setProjectFilter] = useState(projectId || 'הכל')
  const [taskFilter, setTaskFilter] = useState('הכל')
  const [typeFilter, setTypeFilter] = useState('הכל')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const baseRecords = workspace.files.filter((file) => !projectId || file.projectId === projectId)
  const fileCategory = (file: FileRecord) => {
    const type = (file.type || '').toLowerCase()
    const name = file.name.toLowerCase()
    if (type.startsWith('image/') || /\.(png|jpe?g|gif|webp|heic)$/i.test(name)) return 'תמונות'
    if (type.includes('pdf') || name.endsWith('.pdf')) return 'PDF'
    if (type.includes('sheet') || type.includes('excel') || /\.(xlsx?|csv)$/i.test(name)) return 'גיליונות'
    if (type.includes('word') || type.includes('document') || /\.(docx?|txt|rtf)$/i.test(name)) return 'מסמכים'
    return 'אחר'
  }
  const records = useMemo(() => baseRecords.filter((file) => {
    if (categoryFilter && !file.categoryIds?.includes(categoryFilter)) return false
    const project = workspace.projects.find((item) => item.id === file.projectId)
    const task = workspace.tasks.find((item) => item.id === file.taskId)
    const q = search.trim().toLowerCase()
    if (q && !`${file.name} ${project?.name || ''} ${project?.address || ''} ${task?.title || ''}`.toLowerCase().includes(q)) return false
    if (!projectId && projectFilter !== 'הכל') {
      if (projectFilter === '__none__' && file.projectId) return false
      if (projectFilter !== '__none__' && file.projectId !== projectFilter) return false
    }
    if (taskFilter !== 'הכל') {
      if (taskFilter === '__none__' && file.taskId) return false
      if (taskFilter !== '__none__' && file.taskId !== taskFilter) return false
    }
    if (typeFilter !== 'הכל' && fileCategory(file) !== typeFilter) return false
    const uploaded = file.uploadedAt.slice(0, 10)
    if (dateFrom && uploaded < dateFrom) return false
    if (dateTo && uploaded > dateTo) return false
    return true
  }), [categoryFilter, baseRecords, workspace.projects, workspace.tasks, search, projectId, projectFilter, taskFilter, typeFilter, dateFrom, dateTo])
  const availableTasks = workspace.tasks.filter((task) => (projectId || uploadProjectId) ? task.projectId === (projectId || uploadProjectId) : !task.projectId)
  const filterTasks = workspace.tasks.filter((task) => {
    const pid = projectId || (projectFilter !== 'הכל' && projectFilter !== '__none__' ? projectFilter : '')
    return pid ? task.projectId === pid : true
  })
  const add = async (files: File[], chosenProjectId?: string, taskId?: string) => {
    setUploading(true); setError(''); setUploadNotice('')
    const failures: string[] = []; let completed = 0
    for (const file of files) {
      setUploadProgress({ done: completed, total: files.length, name: file.name })
      try {
        validateProjectUpload(file)
        const pid = chosenProjectId || projectId || 'general'
        const result = await uploadFile(orgId, pid, file)
        const record: FileRecord = { id: uid('file'), projectId: pid === 'general' ? undefined : pid, taskId: taskId || undefined, name: file.name, url: result.url, storagePath: result.path, type: file.type, size: file.size, version: 1, uploadedAt: nowIso(), updatedBy: actor }
        setWorkspace(current => ({ ...current, files: [record, ...current.files] }))
        completed++
      } catch (error) { failures.push(`${file.name}: ${error instanceof Error ? error.message : 'העלאה נכשלה'}`) }
    }
    setError(failures.join('\n')); setUploadNotice(`${completed} מתוך ${files.length} קבצים הועלו בהצלחה`)
    setUploadProgress(null); setUploading(false)
  }
  const changeProject = (value: string) => { setUploadProjectId(value); setUploadTaskId('') }
  const replaceFile = async (record: FileRecord, next: File) => {
    setUploading(true); setError('')
    try {
      validateProjectUpload(next)
      const result = await uploadFile(orgId, record.projectId || 'general', next)
      setWorkspace(current => ({ ...current, files: current.files.map(item => {
        if (item.id !== record.id) return item
        const previous = { name: item.name, url: item.url, storagePath: item.storagePath, type: item.type, size: item.size, version: item.version, uploadedAt: item.uploadedAt }
        return { ...updatePlan(item, { version: item.version + 1, planUpdatedAt: jerusalemDate(nowIso()) }, actor, nowIso()), name: next.name, url: result.url, storagePath: result.path, type: next.type, size: next.size, version: item.version + 1, uploadedAt: nowIso(), planUpdatedAt: jerusalemDate(nowIso()), previousVersions: [previous, ...(item.previousVersions || [])] }
      }) }))
    } catch (e) { setError(e instanceof Error ? e.message : 'העלאת גרסה נכשלה') }
    finally { setUploading(false) }
  }
  return <section className="card"><div className="card-head"><div><h2>קבצים ומסמכים</h2><p>מסמכי פרויקט, תכניות, חוזים ותמונות המשויכים לפרויקט או למשימה.</p></div>{canUpload && <div className="inline-create">{!projectId && <LinkedRecordSelect family="project" label="פרויקט" ariaLabel="שיוך קובץ לפרויקט" workspace={workspace} setWorkspace={setWorkspace} value={uploadProjectId} onValueChange={changeProject} emptyOption={{value:"",label:"כללי, ללא פרויקט"}} />}<LinkedRecordSelect family="task" label="משימה" ariaLabel="שיוך קובץ למשימה" workspace={workspace} setWorkspace={setWorkspace} projectId={projectId || uploadProjectId || undefined} value={uploadTaskId} onValueChange={setUploadTaskId} emptyOption={{value:"",label:"ללא שיוך למשימה"}} /><button className="secondary" type="button" disabled={!(projectId || uploadProjectId)} onClick={() => setDriveOpen(true)}>תיקיית Drive והגדרות</button><label className="primary file-label" tabIndex={0}><Upload /> {uploading ? 'מעלה...' : 'העלאת קובץ'}<input type="file" multiple aria-label="בחירת קובץ להעלאה" disabled={uploading} onChange={(e) => { const files = Array.from(e.target.files || []); if (!files.length) return; void add(files, projectId || uploadProjectId || undefined, uploadTaskId || undefined); e.currentTarget.value = '' }} /></label></div>}</div>
  {projectId && <section className="project-folder-shortcuts"><h3>תיקיות הפרויקט לפי מקצוע</h3><p>פתחו את תיקיות המקצוע כדי לצפות בקבצים, להעלות מסמכים ולשתף תיקייה עם גורם חיצוני.</p><div className="toolbar">{workspace.categories.filter(category=>workspace.projects.find(project=>project.id===projectId)?.categoryIds?.includes(category.id)).map(category=><button type="button" className="secondary" key={category.id} onClick={() => onManageFolders ? onManageFolders(category.id) : setDriveOpen(true)}>{category.name}</button>)}<button type="button" className="primary" onClick={() => onManageFolders ? onManageFolders() : setDriveOpen(true)}>תיקיות הפרויקט ושיתוף חיצוני</button>{onManageProfessions && <button type="button" className="secondary" onClick={onManageProfessions}>שיוך מקצועות לפרויקט</button>}</div></section>}
  <div className="list-filter-panel file-filter-panel">
    <label className="list-filter-field filter-grow"><span>חיפוש</span><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="שם קובץ, פרויקט, כתובת או משימה" /></label>
    {!projectId && <label className="list-filter-field"><span>פרויקט</span><BoundedSelect aria-label="פרויקט" value={projectFilter} onChange={(e) => { setProjectFilter(e.target.value); setTaskFilter('הכל') }}><option value="הכל">כל הפרויקטים</option><option value="__none__">כללי, ללא פרויקט</option>{workspace.projects.map((project) => <option key={project.id} value={project.id}>{project.name} — {project.address || 'כתובת חסרה'}</option>)}</BoundedSelect></label>}
    <label className="list-filter-field"><span>משימה</span><BoundedSelect aria-label="משימה" value={taskFilter} onChange={(e) => setTaskFilter(e.target.value)}><option value="הכל">כל המשימות</option><option value="__none__">ללא משימה</option>{filterTasks.map((task) => <option key={task.id} value={task.id}>{task.title}</option>)}</BoundedSelect></label>
<label className="list-filter-field"><span>מקצוע</span><select aria-label="סינון קבצים לפי מקצוע" value={categoryFilter} onChange={event => setCategoryFilter(event.target.value)}><option value="">כל המקצועות</option>{workspace.categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
    <label className="list-filter-field"><span>סוג קובץ</span><select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}><option>הכל</option><option>PDF</option><option>תמונות</option><option>מסמכים</option><option>גיליונות</option><option>אחר</option></select></label>
    <label className="list-filter-field"><span>הועלה מתאריך</span><input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} /></label>
    <label className="list-filter-field"><span>הועלה עד תאריך</span><input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} /></label>
    <button type="button" className="secondary compact-filter-clear" onClick={() => { setSearch(''); if (!projectId) setProjectFilter('הכל'); setTaskFilter('הכל'); setTypeFilter('הכל'); setDateFrom(''); setDateTo(''); setCategoryFilter('') }}>ניקוי סינון</button>
    <span className="filter-count">{records.length} מתוך {baseRecords.length} קבצים</span>
  </div>
  {driveOpen && workspace.projects.find((project) => project.id === (projectId || uploadProjectId)) && <Modal title="תיקיית Drive של הפרויקט" onClose={() => setDriveOpen(false)}><DriveConnection orgId={orgId} project={workspace.projects.find((project) => project.id === (projectId || uploadProjectId))!} workspace={workspace} canCreateFolder={canUpload} canUnlinkFolder={filePermissions.delete} canShare={filePermissions.edit} /></Modal>}
  {uploadProgress && <div role="status"><progress max={uploadProgress.total} value={uploadProgress.done} /> {uploadProgress.done} / {uploadProgress.total} · {uploadProgress.name}</div>}{uploadNotice && <p role="status">{uploadNotice}</p>}{error && <div className="error-banner" role="alert" style={{whiteSpace:"pre-wrap"}}>{error}</div>}<div className="file-list">{records.map((file) => <div className="linked-file-row" key={file.id}><StoredFileLink file={file}><span className="file-icon"><FileText /></span><div><strong dir="auto" title={file.name}>{file.name}</strong><small>{workspace.projects.find((project) => project.id === file.projectId)?.name || 'כללי'}{file.taskId ? ` · ${workspace.tasks.find((task) => task.id === file.taskId)?.title || 'משימה'}` : ''} · גרסה {file.version} · {new Intl.NumberFormat('he-IL', { maximumFractionDigits: 1 }).format((file.size || 0) / 1024)} KB</small></div><ExternalLink /></StoredFileLink><CategoryPicker workspace={workspace} setWorkspace={setWorkspace} projectId={file.projectId} value={file.categoryIds || []} disabled={!filePermissions.edit || !file.projectId} onChange={categoryIds => setWorkspace(current => ({ ...current, files: current.files.map(item => item.id === file.id ? { ...item, categoryIds } : item) }))} /><PdfReaderButton file={file} />{filePermissions.edit && canUpload && <label className="secondary file-label file-version-upload">{uploading ? 'מעלה...' : 'העלאת גרסה חדשה'}<input aria-label={`העלאת גרסה חדשה של ${file.name}`} type="file" disabled={uploading} onChange={event => { const next = event.target.files?.[0]; event.target.value = ''; if (next) void replaceFile(file, next) }} /></label>}{!!file.previousVersions?.length && <details className="file-version-history"><summary>גרסאות קודמות ({file.previousVersions.length})</summary>{file.previousVersions.map((revision, index) => <StoredFileLink key={`${revision.version}-${index}`} file={{ ...revision, id: file.id }}><span>גרסה {revision.version} · {dateTimeLabel(revision.uploadedAt)} · {revision.name}</span></StoredFileLink>)}</details>}<div className="file-plan-metadata"><label>סטטוס תכנית<BusinessSelect family="plan_status" label="סטטוס תכנית" ariaLabel={`סטטוס תכנית ${file.name}`} disabled={!filePermissions.edit} value={file.planStatus || ""} emptyOption={{value:"",label:"לא סווג כתכנית"}} legacy={workspace.files.map(file => file.planStatus || "")} onValueChange={value => patchPlan(file.id,{planStatus:value,planUpdatedAt:jerusalemDate(nowIso())})} /></label><label>תאריך עדכון<input aria-label={`תאריך עדכון תכנית ${file.name}`} type="date" disabled={!filePermissions.edit} value={file.planUpdatedAt || ''} onChange={event => patchPlan(file.id, { planUpdatedAt: event.target.value })} /></label><label>גרסה<input aria-label={`גרסת תכנית ${file.name}`} type="number" min="1" step="1" disabled={!filePermissions.edit} value={file.version} onChange={event => { const version = Number(event.target.value); if (Number.isInteger(version) && version > 0) patchPlan(file.id, { version }) }} /></label><label>מזהה מהדורה<input aria-label={`מהדורת תכנית ${file.name}`} key={`${file.id}-revision-${file.planRevision || ''}`} defaultValue={file.planRevision || ''} disabled={!filePermissions.edit} maxLength={80} onBlur={event => patchPlan(file.id, { planRevision: event.target.value.trim() })} /></label><label>הערות מהדורה<textarea aria-label={`הערות מהדורה ${file.name}`} key={`${file.id}-notes-${file.revisionNotes || ''}`} defaultValue={file.revisionNotes || ''} disabled={!filePermissions.edit} maxLength={4000} onBlur={event => patchPlan(file.id, { revisionNotes: event.target.value.trim() })} /></label><p>עודכן על ידי: {workspace.team.find(member => member.id === file.updatedBy)?.name || 'לא תועד בגרסה קודמת'}</p>{!!file.planHistory?.length && <details><summary>היסטוריית פרטי תכנית ({file.planHistory.length})</summary>{file.planHistory.map((item, index) => <p key={index}>גרסה {item.version} · {item.planRevision} · {item.planStatus} · {item.revisionNotes} · {dateTimeLabel(item.recordedAt)} · {workspace.team.find(member => member.id === item.updatedBy)?.name || 'ללא תיעוד'}</p>)}</details>}</div><div className="context-links">{filePermissions.delete && <DeleteButton message={`למחוק את הקובץ "${file.name}" מרשימת CRM? המקור יישמר באחסון.`} onConfirm={() => setWorkspace((current) => ({ ...current, files: current.files.filter((item) => item.id !== file.id) }))} />}{file.projectId && onProject ? <button type="button" onClick={() => onProject(file.projectId!)}>פרויקט: {workspace.projects.find((project) => project.id === file.projectId)?.name || 'פתיחה'}</button> : <span>{file.projectId ? `פרויקט: ${workspace.projects.find(project => project.id === file.projectId)?.name || 'פרויקט משויך'}` : 'כללי'}</span>}{file.taskId && onTask && <button type="button" onClick={() => onTask(file.taskId!)}>משימה: {workspace.tasks.find((task) => task.id === file.taskId)?.title || 'פתיחה'}</button>}</div></div>)}{!records.length && <EmptyState title="אין קבצים" text="העלו מסמכים ותכניות." />}</div></section>
}
