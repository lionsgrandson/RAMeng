import { useContext, useEffect, useRef, useState } from 'react'
import type { Task, Workspace } from '../types'
import { getCurrentUser } from '../lib/backend'
import { integrationsApi, type GmailApiMessage } from '../lib/api'
import EmailMessage from './EmailMessage'
import { MailComposer } from './GoogleCommunication'
import { replyRecipients } from '../lib/mailReply'
import { MAIL_REFRESH_INTERVAL_MS, scheduleMailRefresh } from '../lib/mailRefresh'
import { taskMailFields } from '../lib/taskMailFields'
import { WorkspaceSaveContext } from './WorkspaceSave'
import { taskSaveErrorMessage } from '../lib/taskSaveError'

export default function TaskConversation({ task, workspace, orgId, canSend }: { task: Task; workspace: Workspace; orgId: string; canSend: boolean }) {
  const saved = useContext(WorkspaceSaveContext)
  const [messages, setMessages] = useState<GmailApiMessage[]>([]); const [threadId, setThreadId] = useState(''); const [mailboxEmail, setMailboxEmail] = useState(''); const [error, setError] = useState(''); const [busy, setBusy] = useState(false)
  const [mode, setMode] = useState<'reply' | 'all' | 'forward' | 'new' | ''>(''); const mounted = useRef(true)
  const [showOriginal,setShowOriginal]=useState(false);const [linkedThread,setLinkedThread]=useState('');const generation=useRef(0)
  const nextRefreshAt = useRef(0)
  const load = async () => {
    const version=++generation.current
    setBusy(true); setError('')
    nextRefreshAt.current = Date.now() + MAIL_REFRESH_INTERVAL_MS
    try {
      const actor = await getCurrentUser()
      if (!actor) throw new Error('נדרשת התחברות')
      if (task.sourceEmail && task.sourceEmail.mailboxUserId !== actor.id) throw new Error('ההתכתבות המקורית פרטית לחשבון שיצר את המשימה. אפשר להשתמש ביומן התקשורת המאושר בפרויקט.')
      const links = await integrationsApi.gmailLinks()
      if(!mounted.current || version!==generation.current)return
      const linked=links.links[task.id]?.threadId || ''
      setLinkedThread(linked)
      const original=task.sourceEmail?.mailboxUserId === actor.id ? task.sourceEmail.threadId : ''
      const id = showOriginal ? original : linked || original
      if (!id) { if (mounted.current) { setMessages([]); setThreadId('') }; return }
      const result = await integrationsApi.gmailThread(id, true)
      if (!mounted.current || version!==generation.current) return
      setMessages(result.messages); setThreadId(id); setMailboxEmail(result.mailboxEmail || '')
      if (result.messages.some(message => message.unread)) { const read = await integrationsApi.readMail(id); if (read.unreadCount !== null) window.dispatchEvent(new CustomEvent('rameng-mail-count', { detail: read.unreadCount })) }
    } catch (error) { if (mounted.current && version===generation.current) setError((error as Error).message) } finally { if (mounted.current && version===generation.current) setBusy(false) }
  }
  useEffect(() => { mounted.current = true; setMessages([]);setMode('');void load(); const stopTimer = scheduleMailRefresh(async () => { if (!document.hidden && navigator.onLine) await load() }, () => nextRefreshAt.current); return () => { mounted.current = false;generation.current++;stopTimer() } }, [task.id,showOriginal])
  const last = messages.filter(message => message.incoming !== false).at(-1) || messages.at(-1)
  const recipients=replyRecipients(messages,mailboxEmail,mode==='all')
  const to = mode === 'new' ? workspace.contacts.find(contact => contact.id === task.externalContactId)?.email || task.emailTo || '' : mode === 'forward' ? '' : recipients.to
  const cc = recipients.cc
  const fields = taskMailFields(task,workspace)
  return <section className="task-conversation"><div className="card-head"><h3>התכתבות במייל</h3><button type="button" className="secondary" disabled={busy} onClick={() => void load()}>{busy ? 'טוען...' : 'רענון התכתבות'}</button></div>{error && <p role="alert">{error}</p>}{!busy && !messages.length && !error && <p>אין התכתבות מקושרת בחשבון שלך.</p>}
    {task.sourceEmail?.threadId && linkedThread && task.sourceEmail.threadId!==linkedThread && <nav className="toolbar" aria-label="בחירת התכתבות למשימה"><button type="button" className="secondary" aria-pressed={!showOriginal} disabled={!!mode} onClick={()=>setShowOriginal(false)}>התכתבות המשימה</button><button type="button" className="secondary" aria-pressed={showOriginal} disabled={!!mode} onClick={()=>setShowOriginal(true)}>המייל המקורי</button></nav>}
    {messages.map((message,index) => <EmailMessage key={message.id} message={message} initiallyCollapsed={index < messages.length - 1} />)}
    {canSend && !mode && <div className="toolbar">{threadId && <><button type="button" className="primary" disabled={busy} onClick={() => setMode('reply')}>תשובה</button><button type="button" className="secondary" disabled={busy} onClick={() => setMode('all')}>השב לכולם</button><button type="button" className="secondary" disabled={busy} onClick={() => setMode('forward')}>העברה</button></>}<button type="button" className="secondary" disabled={busy} onClick={() => setMode('new')}>מייל המשך חדש</button></div>}
    {mode && <><button type="button" className="secondary" disabled={busy} onClick={() => setMode('')}>סגירת הטיוטה</button><MailComposer onBeforeSend={async()=>{if(saved.state==='conflict'||(saved.dirty&&!saved.allowed))throw Error('המשימה טרם נשמרה. רעננו או בקשו הרשאת עריכה לפני השליחה.');try{await saved.commit()}catch(error){throw Error(taskSaveErrorMessage(error)+' לא בוצעה שליחה.')}}} onDiscard={()=>setMode('')} key={`${task.id}:${mode}:${threadId}`} draftContext={`task:${task.id}:${mode}`} threadId={['reply','all'].includes(mode) ? threadId : undefined} to={to} cc={cc} subject={mode === 'forward' ? `Fwd: ${last?.subject || task.title}` : last?.subject || task.title} taskFields={fields} initialBody={mode === 'forward' ? messages.map(message => `מאת: ${message.from}\nנושא: ${message.subject}\n${message.body || message.snippet}`).join('\n\n') : ''} contacts={workspace.contacts} files={workspace.files.filter(file => file.taskId === task.id)} projectContext={task.projectId ? { orgId, projectId:task.projectId, taskId:task.id } : undefined} onSent={async result => { await integrationsApi.linkGmailTask(task.id, result.threadId, to); setMode(''); await load() }} /></>}
  </section>
}
