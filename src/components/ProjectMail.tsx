import TaskDetails from './TaskDetails'
import InternalAssigneeSelect from './InternalAssigneeSelect'
import MailDraftFolder from './MailDraftFolder'
import { projectContactEmails } from '../../shared/projectContacts'
import { replyRecipients } from '../lib/mailReply'
import CreatableSelect, { textChoices } from './CreatableSelect'
import { createTaskStatus } from '../lib/inlineChoices'
import BusinessSelect from './BusinessSelect'
import { useContext, useEffect, useRef, useState } from 'react'
import { WorkspaceSaveContext } from './WorkspaceSave'
import { integrationsApi, type GmailApiMessage, type ProjectMailLink } from '../lib/api'
import type { Project, Task, Workspace } from '../types'
import type { AreaPermissions } from '../lib/permissions'
import EmailMessage, { emailAddressLabel, emailText } from './EmailMessage'
import { MailComposer } from './GoogleCommunication'
import { dateTimeLabel, EmptyState, uid, nowIso } from './common'
import DeleteButton from './RecordDelete'
import CommunicationJournal from './CommunicationJournal'
import { getCurrentUser } from '../lib/backend'
import { Modal } from './common'
import ProfessionPicker from './ProfessionPicker'
import BusinessRecordPicker from './BusinessRecordPicker'
import { taskDeadlineFields } from '../lib/taskTime'
import { MAIL_REFRESH_INTERVAL_MS, scheduleMailRefresh } from '../lib/mailRefresh'
import { mailboxKey, readMailbox, writeMailbox, clearMailboxes, coalesceMailboxRead, mailboxEpoch } from '../lib/mailCache'
import { eligibleExternalContact, assignmentError } from '../lib/taskAssignment'

export default function ProjectMail({ workspace, orgId, project, initialTask, permissions, onProject, setWorkspace, canCreateTask = false, canCreateContact = false, canCreateProject = false, initialCategoryFilter = '', onTask, mailboxUserId, active: mailboxActive = true }: {
  active?: boolean
  mailboxUserId?: string
  onTask?: (id: string) => void; initialCategoryFilter?: string; setWorkspace?: React.Dispatch<React.SetStateAction<Workspace>>; canCreateTask?: boolean; canCreateContact?: boolean; canCreateProject?: boolean; workspace: Workspace; orgId: string; project?: Project; initialTask?: Task | null; permissions: AreaPermissions; onProject?: (id: string) => void
}) {
  const [showJournal, setShowJournal] = useState(false)
  const [actionableOnly, setActionableOnly] = useState(false)
  const [notifyTaskId,setNotifyTaskId]=useState('')
  const [emailDraft, setEmailDraft] = useState<{ message: GmailApiMessage; mailboxUserId: string } | null>(null)
  const [categoryIds, setCategoryIds] = useState<string[]>([])
  const [draftProjectId, setDraftProjectId] = useState('')
  const [draftCategories, setDraftCategories] = useState<string[]>([])
  const [draftContact, setDraftContact] = useState('')
  const [categoryFilter, setCategoryFilter] = useState(initialCategoryFilter)
  const [search, setSearch] = useState('')
  const [folder, setFolder] = useState('inbox'); const [remoteQuery, setRemoteQuery] = useState('')
  const [lastSynced, setLastSynced] = useState(''); const [replyMode, setReplyMode] = useState<'reply' | 'all' | 'forward'>('reply')
  const [mailboxEmail, setMailboxEmail] = useState('')
  const historyId = useRef('')
  const [cacheIdentity, setCacheIdentity] = useState('')
  const [hydratedCache, setHydratedCache] = useState('')
  const [loadedMailbox, setLoadedMailbox] = useState('')
  const [identifying, setIdentifying] = useState(true)
  const [identityError, setIdentityError] = useState('')
  const identified = useRef({user:'',mailbox:''})
  const identifyCurrent = useRef<() => Promise<void>>(async () => {})
  const cacheKey = cacheIdentity && mailboxEmail ? mailboxKey(orgId, cacheIdentity, mailboxEmail, project?.id || '', folder, remoteQuery) : ''
  useEffect(() => {
    let active = true
    let pending = false
    const resetMailbox = () => {
      generation.current++; clearMailboxes(); identified.current={user:'',mailbox:''}
      setInbox([]); setLinks([]); setProjectThreads([]); setMessages([]); setSelected(''); setComposing(false)
      setCacheIdentity(''); setMailboxEmail(''); setHydratedCache(''); setLoadedMailbox(''); setLastSynced(''); setPageToken(''); setUnreadCount(null); setBusy(false); historyId.current=''
    }
    const identify = async (reset = false) => {
      if (pending) return
      pending = true; setIdentifying(true); setIdentityError('')
      if (reset) resetMailbox()
      try {
        const user = mailboxUserId ? {id:mailboxUserId} : await getCurrentUser()
        const status = await integrationsApi.status()
        if (!active) return
        if (!user) throw new Error('יש להתחבר מחדש למערכת כדי לטעון את הדואר.')
        if (status.google.connected !== true || !status.google.email) {
          if (status.google.connected === false) resetMailbox()
          throw new Error(status.google.connected === false ? 'חברו את חשבון Google בהגדרות' : 'לא ניתן לאמת את תיבת הדואר כרגע. נסו רענון.')
        }
        if (identified.current.user && (identified.current.user !== user.id || identified.current.mailbox.toLowerCase() !== status.google.email.toLowerCase())) resetMailbox()
        identified.current={user:user.id,mailbox:status.google.email}
        setMailboxEmail(status.google.email)
        setCacheIdentity(user.id)
      } catch (error) { if (active) setIdentityError(error instanceof Error ? error.message : 'לא ניתן לטעון את תיבת הדואר כרגע.') }
      finally { pending=false; if (active) setIdentifying(false) }
    }
    identifyCurrent.current=() => identify()
    void identify()
    const reconnect = () => { void identify(true) }
    const statusChanged = (event: Event) => {
      const google=(event as CustomEvent).detail
      if (!pending && identified.current.user && (google.connected===false || (google.connected===true && google.email && google.email.toLowerCase()!==identified.current.mailbox.toLowerCase()))) void identify(true)
    }
    window.addEventListener('rameng-google-synced', reconnect)
    window.addEventListener('rameng-mailbox-status',statusChanged)
    return () => { active = false; window.removeEventListener('rameng-google-synced', reconnect);window.removeEventListener('rameng-mailbox-status',statusChanged) }
  }, [orgId, mailboxUserId])
  useEffect(() => { const timer = window.setTimeout(() => setRemoteQuery(search.trim()), 400); return () => window.clearTimeout(timer) }, [search])
  const [unreadCount, setUnreadCount] = useState<number | null>(null)
  const [links, setLinks] = useState<ProjectMailLink[]>([])
  const projectEmailsKey = project ? projectContactEmails(workspace,project.id).join(',') : ''
  const [projectThreads,setProjectThreads] = useState<ProjectMailLink[]>([])
  const [inbox, setInbox] = useState<GmailApiMessage[]>([])
  const [messages, setMessages] = useState<GmailApiMessage[]>([])
  const [selected, setSelected] = useState('')
  const [threadReload, setThreadReload] = useState(0)
  const [projectId, setProjectId] = useState(project?.id || '')
  const [taskId, setTaskId] = useState(initialTask?.id || '')
  const [composing, setComposing] = useState(false)
  const [composeBusy, setComposeBusy] = useState(false)
  const [pageToken, setPageToken] = useState('')
  const [busy, setBusy] = useState(false); const [loadingThread, setLoadingThread] = useState(false)
  const [error, setError] = useState(''); const [notice, setNotice] = useState('')
  const [createdTaskId, setCreatedTaskId] = useState('')
  const [retryThread, setRetryThread] = useState('')
  const savedWorkspace = useContext(WorkspaceSaveContext)
  const initialOpened = useRef(false)
  const linkedCreatedTask = useRef('')
  const pendingCreatedLink = useRef<{ threadId: string; projectId: string; taskId: string; categoryIds: string[] } | null>(null)
  const mailboxRef = useRef<HTMLElement>(null)
  useEffect(() => {
    const topbar = document.querySelector('.topbar')
    if (!topbar) return
    const measure = () => mailboxRef.current?.style.setProperty('--mail-topbar-height', `${topbar.getBoundingClientRect().height}px`)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(topbar)
    return () => observer.disconnect()
  }, [])
  const newMail = () => { setSelected(''); setProjectId(project?.id || ''); setTaskId(''); setCategoryIds([]); setComposing(true); setError(''); setNotice('') }
  const backToList = () => { setSelected(''); setComposing(false); mailboxRef.current?.scrollIntoView({ block: 'start', behavior: 'instant' }) }
  const generation = useRef(0); const operation = useRef(false)
  const nextRefreshAt = useRef(0)
  const tasks = workspace.tasks.filter(task => task.projectId === projectId)
  const association = links.find(link => link.threadId === selected && link.orgId === orgId)
  const refresh = async (more = false, propagate = false, incremental = false) => {
    if(folder==='drafts'&&!project)return
    if (!cacheKey) { await identifyCurrent.current(); return }
    nextRefreshAt.current = Date.now() + MAIL_REFRESH_INTERVAL_MS
    const version = ++generation.current; const epoch = mailboxEpoch(); setBusy(true); setError('')
    try {
      const scope=mailboxKey(orgId,cacheIdentity,mailboxEmail,project?.id || '','','')
      const [result, legacy, nextInbox, nextProject] = await Promise.all([
        workspace.projects.length ? coalesceMailboxRead(scope+':links',() => integrationsApi.projectMailLinks(project?.id)) : Promise.resolve({links:[]}),
        coalesceMailboxRead(scope+':legacy',() => integrationsApi.gmailLinks()),
        project ? Promise.resolve(null) : coalesceMailboxRead(cacheKey+':page:'+(more?pageToken:''),() => integrationsApi.inbox(more ? pageToken : '', folder, remoteQuery)),
        project ? coalesceMailboxRead(cacheKey+':project-page:'+(more?pageToken:''),() => integrationsApi.projectContactMail(orgId,project.id,more?pageToken:'',true)) : Promise.resolve(null),
      ])
      if (version !== generation.current || epoch !== mailboxEpoch()) return
      // Include old task links without modifying or discarding the existing records.
      const compatible: ProjectMailLink[] = Object.entries(legacy.links).flatMap(([taskId, link]) => {
        const task = workspace.tasks.find(task => task.id === taskId)
        if (!task?.projectId || result.links.some(item => item.threadId === link.threadId)) return []
        return [{ orgId, projectId: task.projectId, taskId, threadId: link.threadId, subject: task.title, from: '', to: link.to, date: '', snippet: '' }]
      })
      if (version !== generation.current) return
      setLinks([...result.links, ...compatible])
      if (initialTask && !initialOpened.current) {
        initialOpened.current = true
        const linked = [...result.links, ...compatible].find(link => link.taskId === initialTask.id && link.orgId === orgId)
        if (linked) { setSelected(linked.threadId); setCategoryIds(linked.categoryIds || []); setComposing(false) }
        else { setComposing(true); setNotice('למשימה עדיין אין התכתבות מקושרת. אפשר לשלוח מייל חדש או לבחור התכתבות קיימת.') }
      }
      if (nextInbox) {
        const next = nextInbox
        setInbox(current => more ? [...current, ...next.messages.filter(message => !current.some(item => item.id === message.id))] : incremental && current.length>20 ? [...next.messages,...current.slice(20).filter(message=>!next.messages.some(row=>row.id===message.id))] : next.messages)
        if(!incremental || inbox.length<=20)setPageToken(next.nextPageToken)
        setUnreadCount(next.unreadCount); window.dispatchEvent(new CustomEvent('rameng-mail-count', { detail: next.unreadCount }))
        historyId.current = next.historyId || ''
      }
      else if (nextProject && project) {
        const result=nextProject
        const matched=result.threads.map(thread=>({...thread,threadId:thread.id,projectId:project.id,orgId}))
        setProjectThreads(current=>more?[...current,...matched.filter(thread=>!current.some(row=>row.threadId===thread.threadId))]:matched)
        setPageToken(result.nextPageToken)
        if (!historyId.current) {const cursor=await integrationsApi.mailChanges('');historyId.current=cursor.historyId}
      }
      if (version !== generation.current || epoch !== mailboxEpoch()) return
      setLoadedMailbox(cacheKey)
      setLastSynced(new Date().toISOString())
    } catch (e) { if (version === generation.current) setError(e instanceof Error ? e.message : 'טעינת המיילים נכשלה'); if(propagate)throw e }
    finally { if (version === generation.current) setBusy(false) }
  }
  useEffect(() => {
    if (!cacheKey) return
    setHydratedCache(cacheKey)
    const cached = readMailbox(cacheKey)
    if (cached) {
      setLoadedMailbox(cacheKey); setError('')
      setInbox(cached.inbox); setLinks(cached.links); setProjectThreads(cached.projectThreads); setPageToken(cached.pageToken)
      historyId.current = cached.historyId; setUnreadCount(cached.unreadCount); setLastSynced(cached.lastSynced)
      nextRefreshAt.current = Date.parse(cached.lastSynced) + MAIL_REFRESH_INTERVAL_MS
      if (Date.now() >= nextRefreshAt.current) void refresh()
    } else { setLoadedMailbox(''); setInbox([]); setLinks([]); setProjectThreads([]); setPageToken(''); historyId.current = ''; setLastSynced(''); void refresh() }
    return () => { generation.current++ }
  }, [cacheKey, projectEmailsKey, project ? savedWorkspace.state : ''])
  useEffect(() => {
    if (cacheKey && loadedMailbox === cacheKey && hydratedCache === cacheKey && lastSynced && !busy) writeMailbox(cacheKey, {inbox,links,projectThreads,pageToken,historyId:historyId.current,unreadCount,lastSynced})
  }, [cacheKey,loadedMailbox,hydratedCache,inbox,links,projectThreads,pageToken,unreadCount,lastSynced,busy])
  const refreshCurrent = useRef(refresh); refreshCurrent.current = refresh
  const selectedCurrent = useRef(selected); selectedCurrent.current = selected
  useEffect(()=>{
    const changed=(event:Event)=>{
      const change=(event as CustomEvent).detail
      if(change.sent){void refreshCurrent.current();return}
      generation.current++; setBusy(false)
      const update=<T extends {threadId:string;unread?:boolean}>(rows:T[])=>change.deleted?rows.filter(row=>row.threadId!==change.threadId):rows.map(row=>row.threadId===change.threadId?{...row,unread:change.unread}:row)
      setInbox(update);setLinks(update);setProjectThreads(update)
      if(typeof change.unreadCount==='number')setUnreadCount(change.unreadCount)
    }
    window.addEventListener('rameng-mail-mutation',changed)
    return()=>window.removeEventListener('rameng-mail-mutation',changed)
  },[])
  useEffect(() => {
    if(!mailboxActive || (folder==='drafts'&&!project))return
    let active = true; let polling = false; let failures = 0
    const refreshMail = async () => {
      if (!active || polling || document.hidden || !navigator.onLine || operation.current || Date.now() < nextRefreshAt.current) return
      polling = true
      try {
        if (historyId.current) {
          const changes = await integrationsApi.mailChanges(historyId.current)
          if (!active) return
          if (changes.changed) {
            const removed=new Set([...(changes.removedIds || []),...(folder==='inbox'?changes.inboxRemovedIds || []:[])])
            const reads=new Map((changes.readStates || []).map(row=>[row.id,row.unread]))
            setInbox(current=>current.filter(row=>!removed.has(row.id)).map(row=>reads.has(row.id)?{...row,unread:reads.get(row.id)}:row))
            await refreshCurrent.current(false,true,!changes.reset)
            if(project && changes.historyId)historyId.current=changes.historyId
            if (selectedCurrent.current) setThreadReload(value => value + 1)
          }
          else { historyId.current = changes.historyId; setLastSynced(new Date().toISOString()) }
        } else { await refreshCurrent.current(false,true); if (selectedCurrent.current) setThreadReload(value => value + 1) }
        failures = 0; nextRefreshAt.current = Date.now() + MAIL_REFRESH_INTERVAL_MS
      } catch (error) { if (active) { failures++; nextRefreshAt.current = Date.now() + MAIL_REFRESH_INTERVAL_MS * 2 ** Math.min(failures - 1, 3); setError((error as Error).message) } }
      finally { polling = false }
    }
    const recover = () => { void refreshMail() }
    void refreshMail()
    const stopTimer = scheduleMailRefresh(refreshMail, () => nextRefreshAt.current)
    window.addEventListener('online', recover)
    document.addEventListener('visibilitychange', refreshMail)
    return () => {
      active = false; stopTimer()
      window.removeEventListener('online', recover)
      document.removeEventListener('visibilitychange', refreshMail)
    }
  }, [project?.id, orgId,folder,mailboxActive])
  useEffect(() => {
    let active = true; setMessages([]); setLoadingThread(!!selected)
    if (selected) void integrationsApi.gmailThread(selected, true).then(async result => {
      if (!active) return
      setMessages(result.messages)
      setMailboxEmail(result.mailboxEmail || '')
      if (result.messages.some(message => message.unread)) {
        try { const state = await integrationsApi.readMail(selected);clearMailboxes(); if (!active) return; setMessages(result.messages.map(message => ({ ...message, unread: false }))); setInbox(current => current.map(message => message.threadId === selected ? { ...message, unread: false } : message)); setProjectThreads(current=>current.map(message=>message.threadId===selected?{...message,unread:false}:message)); setLinks(current => current.map(link => link.threadId === selected ? { ...link, unread: false } : link)); if (state.unreadCount !== null) { setUnreadCount(state.unreadCount); window.dispatchEvent(new CustomEvent('rameng-mail-count', { detail: state.unreadCount })) } } catch (e) { if (active) setError(e instanceof Error ? e.message : 'סנכרון הקריאה נכשל') }
      }
    }).catch(e => { if (active) setError(e.message) }).finally(() => { if (active) setLoadingThread(false) })
    return () => { active = false }
  }, [selected, threadReload])
  const open = (threadId: string) => {
    if (composeBusy) return
    const link = links.find(item => item.threadId === threadId && item.orgId === orgId)
    setCreatedTaskId(''); setSelected(threadId); setReplyMode('reply'); setComposing(false); setError(''); setNotice('')
    setProjectId(project?.id || link?.projectId || ''); setTaskId(link?.taskId || ''); setCategoryIds(link?.categoryIds || [])
  }
  const setReadState = async (unread: boolean) => {
    if (operation.current || loadingThread || !selected) return
    operation.current = true; setBusy(true); setError('')
    const threadId = selected
    try {
      clearMailboxes()
      const state = await (unread ? integrationsApi.markMailUnread(threadId) : integrationsApi.readMail(threadId))
      setInbox(current => current.map(row => row.threadId === threadId ? { ...row, unread } : row))
      setLinks(current => current.map(row => row.threadId === threadId ? { ...row, unread } : row))
      setProjectThreads(current => current.map(row => row.threadId === threadId ? { ...row, unread } : row))
      setMessages(current => current.map(row => ({ ...row, unread })))
      if (state.unreadCount !== null) { setUnreadCount(state.unreadCount); window.dispatchEvent(new CustomEvent('rameng-mail-count', { detail: state.unreadCount })) }
      setNotice(unread ? 'ההתכתבות סומנה כלא נקראה ב-Gmail' : 'ההתכתבות סומנה כנקראה ב-Gmail')
      if (unread) { setSelected(''); setComposing(false) }
    } catch (error) { setError(error instanceof Error ? error.message : 'עדכון מצב הקריאה נכשל') }
    finally { operation.current = false; setBusy(false) }
  }
  const assign = async (threadId = selected, target = { projectId, taskId, categoryIds }) => {
    if (operation.current || composeBusy || !target.projectId || !threadId) return
    operation.current = true; setBusy(true); setError(''); setNotice('')
    try {
      const { link } = await integrationsApi.linkProjectMail({ orgId, ...target, taskId: target.taskId || null, threadId })
      setLinks(current => [...current.filter(item => item.threadId !== threadId), link]); setRetryThread(''); setNotice('ההתכתבות שויכה לפרויקט בהצלחה')
    } catch (e) { setError(e instanceof Error ? e.message : 'שמירת השיוך נכשלה') }
    finally { operation.current = false; setBusy(false) }
  }
  useEffect(() => {
    // The server validates task references. Associate only after the task save
    // succeeds, retaining the explicit retry button if provider storage fails.
    if (busy || composeBusy || operation.current || !createdTaskId || savedWorkspace.dirty || savedWorkspace.state !== 'saved' || linkedCreatedTask.current === createdTaskId) return
    const target = pendingCreatedLink.current
    if (!target) return
    linkedCreatedTask.current = createdTaskId
    void assign(target.threadId, target)
  }, [createdTaskId, savedWorkspace.dirty, savedWorkspace.state, busy, composeBusy])
  const reviewEmailTask = async () => {
    const message = messages.at(-1)
    if (!message || busy) return
    setBusy(true); setError('')
    try {
      const actor = await getCurrentUser()
      if (!actor) throw new Error('נדרשת התחברות')
      const existing = workspace.tasks.find(task => task.sourceEmail?.messageId === message.id && task.sourceEmail.mailboxUserId === actor.id)
      if (existing) { setNotice(`כבר קיימת משימה מהודעה זו: ${existing.title}`); return }
      setDraftProjectId(projectId); setDraftCategories(categoryIds); setDraftContact('')
      setEmailDraft({message,mailboxUserId:actor.id})
    } catch (e) { setError(e instanceof Error ? e.message : 'לא ניתן להכין את המשימה') }
    finally { setBusy(false) }
  }
  const hasResult = !!cacheKey && loadedMailbox === cacheKey && hydratedCache === cacheKey
  const loadingMailbox = !hasResult && !error && !identityError
  const baseRows = !hasResult ? [] : project ? [...new Map([...projectThreads,...links.filter(link => link.projectId === project.id && link.orgId === orgId)].map(link=>[link.threadId,link])).values()].sort((a, b) => b.date.localeCompare(a.date)) : inbox
  const [readFilter, setReadFilter] = useState('all')
  const rows = baseRows.filter(row => (!actionableOnly || /לטיפול|נא |נדרש|בקשה|אישור|follow.?up|please|action|request/i.test(`${row.subject} ${row.snippet}`)) && (!project || `${row.subject} ${row.from} ${row.to} ${row.snippet}`.toLowerCase().includes(search.toLowerCase())) && (readFilter === 'all' || (readFilter === 'unread' ? row.unread : !row.unread)) && (!categoryFilter || links.find(link => link.threadId === row.threadId)?.categoryIds?.includes(categoryFilter)))
  const availableCategories = workspace.categories
  if(folder==='drafts'&&!project)return <section className="card mailbox"><div className="card-head"><h2>טיוטות</h2></div><nav className="mail-folder-tabs" aria-label="תיקיות דואר"><button type="button" onClick={()=>setFolder('inbox')}>דואר נכנס</button><button type="button" onClick={()=>setFolder('sent')}>דואר יוצא</button><button type="button" aria-pressed>טיוטות</button></nav><MailDraftFolder workspace={workspace} canEdit={permissions.create} onDiscard={()=>setFolder('inbox')}/></section>
  return <section ref={mailboxRef} aria-busy={loadingMailbox || busy} className={`card contact-mail mailbox ${selected || composing ? 'mailbox-reading' : ''} ${composing ? 'mailbox-composing' : ''}`}>
    <div className="card-head"><div><h2>{project ? 'תקשורת מייל בפרויקט' : folder === 'sent' ? 'דואר יוצא — נשלח' : `דואר נכנס${unreadCount === null ? '' : ` (${unreadCount})`}`}</h2><small role="status">{loadingMailbox ? 'טוען הודעות...' : busy ? 'מסנכרן...' : lastSynced ? `סנכרון אחרון: ${dateTimeLabel(lastSynced)}` : 'Gmail מהחשבון שלך'}</small></div><div><button type="button" className="secondary" disabled={busy || identifying} onClick={() => { void refresh(); setThreadReload(value => value + 1) }}>{busy ? 'טוען...' : 'רענון'}</button>{permissions.create && <button type="button" className="primary" disabled={composeBusy} onClick={newMail}>{project ? 'מייל חדש בפרויקט' : 'מייל חדש'}</button>}</div></div>
    {!project && <nav className="mail-folder-tabs" aria-label="תיקיות דואר"><button type="button" aria-pressed={folder === 'inbox'} disabled={composeBusy} onClick={() => { backToList(); setFolder('inbox') }}>דואר נכנס</button><button type="button" aria-pressed={folder === 'sent'} disabled={composeBusy} onClick={() => { backToList(); setFolder('sent') }}>דואר יוצא</button><button type="button" disabled={composeBusy} onClick={() => { backToList(); setFolder('drafts') }}>טיוטות</button></nav>}
    <div className="page-action-row"><button type="button" className="secondary" aria-expanded={showJournal} onClick={() => setShowJournal(value => !value)}>יומן תקשורת ארגוני</button><button type="button" className="secondary" aria-pressed={actionableOnly} onClick={() => setActionableOnly(value => !value)}>מיילים מוצעים לטיפול (לפי מילות מפתח)</button></div>
    {actionableOnly && <p>הצעות לפי מילים בנושא ובתקציר בלבד. בדקו את ההודעה ואשרו ידנית כל משימה.</p>}
    {showJournal && <CommunicationJournal setWorkspace={setWorkspace} orgId={orgId} workspace={workspace} projectId={project?.id} selectedThreadId={selected} canShare={permissions.create} />}
    {(identityError || error) && <div className="error-banner" role="alert">{identityError || error}</div>}{notice && <div className="success-banner" role="status">{notice}</div>}
    {retryThread && <button type="button" className="secondary" disabled={busy} onClick={() => void assign(retryThread)}>המייל נשלח — ניסיון נוסף לשמירת השיוך</button>}
    <div className="toolbar"><input aria-label="חיפוש מיילים" placeholder="חיפוש לפי שולח, נמען, נושא או תוכן" value={search} onChange={event => setSearch(event.target.value)} /><select aria-label="סינון לפי מצב קריאה" value={readFilter} onChange={event => setReadFilter(event.target.value)}><option value="all">כל ההודעות</option><option value="unread">לא נקראו</option><option value="read">נקראו</option></select><select aria-label="סינון מייל לפי מקצוע" value={categoryFilter} onChange={event => setCategoryFilter(event.target.value)}><option value="">כל המקצועות</option>{workspace.categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}</select><small>{hasResult ? `${rows.length} הודעות מוצגות` : loadingMailbox ? 'טוען הודעות...' : 'ההודעות לא נטענו'}</small></div>
    {(selected || composing) && <nav className="mail-reading-actions" aria-label="פעולות מייל"><button type="button" className="secondary" disabled={composeBusy} onClick={backToList}>חזרה לרשימת המיילים</button>{selected && permissions.create && !composing && <>{(['reply','all','forward'] as const).map(mode => <button key={mode} type="button" className={mode === 'reply' ? 'primary' : 'secondary'} disabled={loadingThread || !messages.length} onClick={() => { setReplyMode(mode); setComposing(true) }}>{mode === 'reply' ? project ? 'תשובה בפרויקט' : 'תשובה להתכתבות' : mode === 'all' ? 'השב לכולם' : 'העברה'}</button>)}</>}</nav>}
    <div className="contact-mail-layout"><div className="contact-thread-list">
      {rows.map(row => <button type="button" key={'id' in row ? row.id : row.threadId} className={`mailbox-row ${row.unread ? 'unread' : 'read'} ${selected === row.threadId ? 'active' : ''}`} aria-pressed={selected === row.threadId} onClick={() => open(row.threadId)}><strong className="mailbox-subject" dir="auto">{row.unread ? '● ' : ''}{emailText(row.subject) || 'ללא נושא'}</strong><small className="mailbox-sender" dir="auto">{emailAddressLabel(folder === 'sent' && !project ? row.to : row.from)}</small><small className="mailbox-date">{dateTimeLabel(row.date)}{'attachments' in row && row.attachments?.length ? ' 📎' : ''}</small><p className="mailbox-preview" dir="auto">{emailText(row.snippet)}</p>{(() => { const link = links.find(link => link.threadId === row.threadId && link.orgId === orgId); const linkedProject = workspace.projects.find(item => item.id === link?.projectId); return linkedProject ? <small>פרויקט: {linkedProject.name}{link?.taskId ? ` · ${workspace.tasks.find(task => task.id === link.taskId)?.title || 'משימה'}` : ''}</small> : null })()}</button>)}
      {loadingMailbox && <p role="status">טוען הודעות...</p>}
      {hasResult && !rows.length && !busy && !error && !identityError && <EmptyState title="אין מיילים להצגה" text={project ? 'מוצגות התכתבויות עם הלקוחות ואנשי הקשר המשויכים לפרויקט. הוסיפו כתובות מייל בכרטיסי אנשי הקשר או שייכו התכתבות מתיבת הדואר.' : 'אין הודעות נכנסות בחשבון Google המחובר.'} />}
      {pageToken && <button type="button" className="secondary" disabled={busy} onClick={() => void refresh(true)}>הודעות נוספות</button>}
    </div><div className="contact-thread-body" hidden={!selected && !composing}>{selected && <div className="mail-thread-toolbar"><strong>שרשור מלא · {messages.length} הודעות</strong><button type="button" className="secondary" disabled={busy || composeBusy || loadingThread} onClick={() => void setReadState(true)}>סימון כלא נקרא</button><button type="button" className="secondary" disabled={busy || composeBusy || loadingThread} onClick={() => void setReadState(false)}>סימון כנקרא</button></div>}
      {association && <div><p>פרויקט: {onProject ? <button type="button" className="secondary" onClick={() => onProject(association.projectId)}>{workspace.projects.find(item => item.id === association.projectId)?.name || 'פרויקט משויך'}</button> : workspace.projects.find(item => item.id === association.projectId)?.name || 'פרויקט משויך'}</p>{permissions.delete && <DeleteButton label="ביטול שיוך ההתכתבות" message="לבטל את שיוך ההתכתבות לפרויקט? הודעות Gmail יישמרו." onConfirm={() => {
        if (operation.current) return; operation.current = true; setBusy(true)
        void (async () => { try { await integrationsApi.unlinkProjectMail({ ...association, orgId }); if (association.taskId) await integrationsApi.unlinkGmailTask(association.taskId); setLinks(current => current.filter(link => link.threadId !== selected)); setNotice('השיוך בוטל') } catch (e) { setError(e instanceof Error ? e.message : 'ביטול השיוך נכשל') } finally { operation.current = false; setBusy(false) } })()
      }} />}</div>}
      {(selected || composing) && <div className="mail-assignment">
        <BusinessRecordPicker kind="project" label="פרויקט לשיוך מייל" workspace={workspace} setWorkspace={setWorkspace} value={projectId} canCreate={canCreateProject} disabled={!!project || busy || composeBusy || !permissions.edit} onChange={id => { setProjectId(id); setTaskId(''); setCategoryIds([]) }} />
        <label>משימה (אופציונלי)<select aria-label="משימה לשיוך מייל" value={taskId} disabled={!projectId || busy || composeBusy || (!permissions.edit && !composing)} onChange={event => { if(event.target.value==='__create__')void reviewEmailTask();else setTaskId(event.target.value) }}><option value="">ללא משימה</option>{tasks.map(task => <option key={task.id} value={task.id}>{task.title}</option>)}{selected && !composing && canCreateTask && setWorkspace && permissions.edit && <option value="__create__">+ יצירת משימה מהמייל</option>}</select></label>
        <details><summary>סיווג לפי מקצוע ({categoryIds.length})</summary><div className="category-picker">{availableCategories.map(category => <label key={category.id}><input type="checkbox" disabled={!permissions.edit || busy} checked={categoryIds.includes(category.id)} onChange={event => setCategoryIds(current => event.target.checked ? [...current, category.id] : current.filter(id => id !== category.id))} />{category.name}</label>)}</div>{setWorkspace && <ProfessionPicker workspace={workspace} setWorkspace={setWorkspace} projectId={projectId} value="" onChange={id => {if(id)setCategoryIds(current => [...new Set([...current,id])])}} canCreate={canCreateTask} />}</details>
        {selected && permissions.edit && <button type="button" className="primary" disabled={busy || composeBusy || !projectId} onClick={() => void assign()}>שיוך לפרויקט / משימה</button>}
      </div>}
      {selected && permissions.delete && <DeleteButton label="העברה לאשפה ב-Gmail" message="להעביר את כל ההתכתבות לאשפה ב-Gmail? ניתן לשחזר אותה מהאשפה ב-Gmail." onConfirm={() => { if (operation.current) return; operation.current = true; setBusy(true); void integrationsApi.trashMail(selected).then(state => { setInbox(current => current.filter(row => row.threadId !== selected)); setSelected(''); setNotice('ההתכתבות הועברה לאשפה ב-Gmail'); if (state.unreadCount !== null) window.dispatchEvent(new CustomEvent('rameng-mail-count', { detail: state.unreadCount })); void refresh() }).catch(e => setError(e.message)).finally(() => { operation.current = false; setBusy(false) }) }} />}
      {association?.taskId && onTask && <button type="button" className="primary" onClick={() => onTask(association.taskId!)}>פתיחת המשימה המקושרת: {workspace.tasks.find(task => task.id === association.taskId)?.title || 'משימה'}</button>}
      {selected && canCreateTask && setWorkspace && permissions.edit && <button type="button" className="secondary" disabled={busy || loadingThread || !messages.length || !!createdTaskId} onClick={() => void reviewEmailTask()}>יצירת משימה מהמייל</button>}
      {notifyTaskId && setWorkspace && workspace.tasks.find(task=>task.id===notifyTaskId) && <TaskDetails key={notifyTaskId} task={workspace.tasks.find(task=>task.id===notifyTaskId)!} orgId={orgId} workspace={workspace} setWorkspace={setWorkspace} canEdit={canCreateTask} canCreateContact={canCreateContact} canCreateProfession={canCreateTask} canSendMail={permissions.create} initialNotify onClose={()=>setNotifyTaskId('')} />}
      {emailDraft && setWorkspace && <Modal title="בדיקה ואישור משימה מהמייל" onClose={() => setEmailDraft(null)}><form className="form-grid two-col email-task-form" onSubmit={event => {
        event.preventDefault()
        const form = new FormData(event.currentTarget)
        const chosenProject = String(form.get('projectId') || '')
        const existing = workspace.tasks.find(task => task.sourceEmail?.messageId === emailDraft.message.id && task.sourceEmail.mailboxUserId === emailDraft.mailboxUserId)
        if (existing) { setNotice(`כבר קיימת משימה מהודעה זו: ${existing.title}`); setEmailDraft(null); return }
        if (!eligibleExternalContact(workspace, chosenProject, draftContact)) { setError(assignmentError); return }
        let deadline: ReturnType<typeof taskDeadlineFields>
        try { deadline = taskDeadlineFields(String(form.get('dueDate') || ''), String(form.get('dueTime') || ''), workspace.settings.timeZone) } catch (error) { setError((error as Error).message); return }
        const id = `email-task-${emailDraft.mailboxUserId}-${emailDraft.message.id}`
        const source = {provider:'gmail' as const,messageId:emailDraft.message.id,threadId:selected,mailboxUserId:emailDraft.mailboxUserId,importedAt:nowIso(),subject:emailText(emailDraft.message.subject),from:emailAddressLabel(emailDraft.message.from)}
        const task: Task = {id,projectId:chosenProject,title:String(form.get('title')).trim(),description:String(form.get('description') || ''),assigneeId:String(form.get('assigneeId') || '') || undefined,dueDate:String(form.get('dueDate') || '') || undefined,sourceEmail:source,gmailThreadId:selected,categoryIds:draftCategories.filter(id => workspace.projects.find(project=>project.id===chosenProject)?.categoryIds?.includes(id)),status:workspace.taskStatuses[0] || 'טרם התחיל',priority:String(form.get('priority') || 'רגילה') as Task['priority'],custom:{},order:workspace.tasks.length+1,createdAt:nowIso()}
        Object.assign(task, deadline, {professionId:draftCategories[0] || undefined,externalContactId:draftContact || undefined,status:String(form.get('status') || workspace.taskStatuses[0] || 'טרם התחיל')})
        setWorkspace(current => current.tasks.some(item => item.id === id || (item.sourceEmail?.messageId === source.messageId && item.sourceEmail?.mailboxUserId === source.mailboxUserId)) ? current : ({...current,tasks:[...current.tasks,task]}))
        pendingCreatedLink.current=chosenProject ? {threadId:selected,projectId:chosenProject,taskId:id,categoryIds:task.categoryIds || []} : null
        setProjectId(chosenProject); setTaskId(id); setCreatedTaskId(id); setEmailDraft(null);if(form.get('notifyExternal'))setNotifyTaskId(id)
        setNotice('המשימה נוצרה')
      }}>
        <p dir="auto">{emailText(emailDraft.message.subject)} · {emailAddressLabel(emailDraft.message.from)}</p>
        <label>כותרת המשימה<input name="title" required defaultValue={emailText(emailDraft.message.subject) || 'טיפול במייל'} /></label>
        <label>תיאור המשימה<textarea name="description" rows={6} defaultValue={`מאת: ${emailAddressLabel(emailDraft.message.from)}\n${emailText(emailDraft.message.body || emailDraft.message.snippet)}`} /></label>
        <BusinessRecordPicker kind="project" label="פרויקט למשימה" name="projectId" workspace={workspace} setWorkspace={setWorkspace} value={draftProjectId} canCreate={canCreateProject} onChange={id => { setDraftProjectId(id); setDraftCategories([]) }} />
        <ProfessionPicker workspace={workspace} setWorkspace={setWorkspace} projectId={draftProjectId} value={draftCategories[0] || ''} onChange={id => setDraftCategories(id ? [id] : [])} canCreate={canCreateTask} />
        <BusinessRecordPicker kind="contact" label="איש קשר חיצוני" name="externalContactId" workspace={workspace} setWorkspace={setWorkspace} projectId={draftProjectId} value={draftContact} onChange={setDraftContact} canCreate={canCreateContact} />
        <label>אחראי למשימה<InternalAssigneeSelect workspace={workspace} setWorkspace={setWorkspace} name="assigneeId" defaultValue="" /></label>
        <label>סטטוס<CreatableSelect label="סטטוס" name="status" options={textChoices(workspace.taskStatuses)} onCreate={canCreateTask && setWorkspace ? name => {setWorkspace(current => createTaskStatus(current,name));return name} : undefined} /></label>
        <label>עדיפות למשימה<BusinessSelect family="priority" label="עדיפות" name="priority" defaultValue="רגילה" legacy={workspace.tasks.map(task=>task.priority)} /></label><label>תאריך יעד<input type="date" name="dueDate" /></label><label>שעת יעד<input type="time" name="dueTime" /></label>
        {permissions.create && <label><input type="checkbox" name="notifyExternal" disabled={!draftContact} /> שליחת הודעה לאחראי החיצוני</label>}
        {!eligibleExternalContact(workspace,draftProjectId,draftContact) && <p role="alert">{assignmentError}</p>}<div className="form-actions"><button type="button" className="secondary" onClick={() => setEmailDraft(null)}>ביטול</button><button type="submit" className="primary">אישור ויצירת משימה</button></div>
      </form></Modal>}

      {loadingThread && <p role="status">טוען התכתבות...</p>}
      {messages.map((message) => <EmailMessage key={message.id} message={message} initiallyCollapsed={false} />)}
      {composing && permissions.create && <MailComposer key={`${project?.id || 'inbox'}:${taskId}:${selected}:${replyMode}`} onDiscard={()=>{clearMailboxes();backToList()}} onBusyChange={setComposeBusy} threadId={replyMode === 'forward' ? undefined : selected || undefined} initialBody={replyMode === 'forward' ? messages.map(message => `מאת: ${message.from}\nתאריך: ${message.date}\nנושא: ${message.subject}\n${message.body || message.snippet}`).join('\n\n') : ''} cc={replyRecipients(messages,mailboxEmail,replyMode === 'all').cc} draftContext={`${taskId ? `task:${taskId}` : `project:${project?.id || 'inbox'}:general`}:${replyMode}`} projectContext={projectId ? { orgId, projectId, taskId: taskId || null, categoryIds } : undefined} contacts={workspace.contacts} to={replyMode === 'forward' ? '' : selected ? replyRecipients(messages,mailboxEmail).to : tasks.find(task => task.id === taskId)?.emailTo || ''} subject={selected ? `${replyMode === 'forward' ? 'Fwd: ' : ''}${messages.at(-1)?.subject || project?.name || ''}` : tasks.find(task => task.id === taskId)?.title || project?.name || ''} files={workspace.files.filter(file => file.projectId === project?.id)} onSent={async (result, to) => {
        clearMailboxes()
        if(taskId) { try { await integrationsApi.linkGmailTask(taskId,result.threadId,to) } catch { setError('המייל נשלח אך הקישור למשימה לא נשמר. אין לשלוח שוב.') } }
        if (project && result.associationSaved === false) { setRetryThread(result.threadId); setError('המייל נשלח, אך השיוך לא נשמר. נסו לשמור את השיוך שוב ללא שליחה נוספת.'); return }
        // Keep the confirmed reference visible while Cloudflare KV propagates to other locations.
        if (project) setLinks(current => [...current.filter(link => link.threadId !== result.threadId), { orgId, projectId: project.id, taskId: taskId || null, categoryIds, threadId: result.threadId, to, from: 'החשבון שלך', subject: result.subject || project?.name || '', date: new Date().toISOString(), snippet: '', incoming: false }])
        setComposing(false); setNotice(project ? 'המייל נשלח ונשמר בתקשורת הפרויקט' : selected ? 'התשובה נשלחה באותה התכתבות' : 'המייל החדש נשלח בהצלחה'); if (!project) void refresh(); setSelected(result.threadId); setThreadReload(value => value + 1)
      }} />}
    </div></div>
  </section>
}
