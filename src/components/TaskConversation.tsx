import { useEffect, useRef, useState } from 'react'
import type { Task, Workspace } from '../types'
import { getCurrentUser } from '../lib/backend'
import { integrationsApi, type GmailApiMessage } from '../lib/api'
import EmailMessage from './EmailMessage'
import { MailComposer } from './GoogleCommunication'
import { replyRecipients } from '../lib/mailReply'
import { MAIL_REFRESH_INTERVAL_MS, scheduleMailRefresh } from '../lib/mailRefresh'

export default function TaskConversation({ task, workspace, orgId, canSend }: { task: Task; workspace: Workspace; orgId: string; canSend: boolean }) {
  const [messages, setMessages] = useState<GmailApiMessage[]>([]); const [threadId, setThreadId] = useState(''); const [mailboxEmail, setMailboxEmail] = useState(''); const [error, setError] = useState(''); const [busy, setBusy] = useState(false)
  const [mode, setMode] = useState<'reply' | 'all' | 'forward' | 'new' | ''>(''); const mounted = useRef(true)
  const nextRefreshAt = useRef(0)
  const load = async () => {
    setBusy(true); setError('')
    nextRefreshAt.current = Date.now() + MAIL_REFRESH_INTERVAL_MS
    try {
      const actor = await getCurrentUser()
      if (!actor) throw new Error('נדרשת התחברות')
      if (task.sourceEmail && task.sourceEmail.mailboxUserId !== actor.id) throw new Error('ההתכתבות המקורית פרטית לחשבון שיצר את המשימה. אפשר להשתמש ביומן התקשורת המאושר בפרויקט.')
      const links = await integrationsApi.gmailLinks()
      const id = links.links[task.id]?.threadId || (task.sourceEmail?.mailboxUserId === actor.id ? task.sourceEmail.threadId : '')
      if (!id) { if (mounted.current) { setMessages([]); setThreadId('') }; return }
      const result = await integrationsApi.gmailThread(id, true)
      if (!mounted.current) return
      setMessages(result.messages); setThreadId(id); setMailboxEmail(result.mailboxEmail || '')
      if (result.messages.some(message => message.unread)) { const read = await integrationsApi.readMail(id); if (read.unreadCount !== null) window.dispatchEvent(new CustomEvent('rameng-mail-count', { detail: read.unreadCount })) }
    } catch (error) { if (mounted.current) setError((error as Error).message) } finally { if (mounted.current) setBusy(false) }
  }
  useEffect(() => { mounted.current = true; void load(); const stopTimer = scheduleMailRefresh(async () => { if (!document.hidden && navigator.onLine) await load() }, () => nextRefreshAt.current); return () => { mounted.current = false; stopTimer() } }, [task.id])
  const last = messages.filter(message => message.incoming !== false).at(-1) || messages.at(-1)
  const recipients=replyRecipients(messages,mailboxEmail,mode==='all')
  const to = mode === 'new' ? workspace.contacts.find(contact => contact.id === task.externalContactId)?.email || task.emailTo || '' : mode === 'forward' ? '' : recipients.to
  const cc = recipients.cc
  return <section className="task-conversation"><div className="card-head"><h3>התכתבות במייל</h3><button type="button" className="secondary" disabled={busy} onClick={() => void load()}>{busy ? 'טוען...' : 'רענון התכתבות'}</button></div>{error && <p role="alert">{error}</p>}{!busy && !messages.length && !error && <p>אין התכתבות מקושרת בחשבון שלך.</p>}
    {messages.map((message,index) => <EmailMessage key={message.id} message={message} initiallyCollapsed={index < messages.length - 1} />)}
    {canSend && !mode && <div className="toolbar">{threadId && <><button type="button" className="primary" onClick={() => setMode('reply')}>תשובה</button><button type="button" className="secondary" onClick={() => setMode('all')}>השב לכולם</button><button type="button" className="secondary" onClick={() => setMode('forward')}>העברה</button></>}<button type="button" className="secondary" onClick={() => setMode('new')}>מייל המשך חדש</button></div>}
    {mode && <><button type="button" className="secondary" onClick={() => setMode('')}>סגירת הטיוטה</button><MailComposer onDiscard={()=>setMode('')} key={`${task.id}:${mode}:${threadId}`} draftContext={`task:${task.id}:${mode}`} threadId={['reply','all'].includes(mode) ? threadId : undefined} to={to} cc={cc} subject={mode === 'forward' ? `Fwd: ${last?.subject || task.title}` : last?.subject || task.title} initialBody={mode === 'forward' ? messages.map(message => `מאת: ${message.from}\nנושא: ${message.subject}\n${message.body || message.snippet}`).join('\n\n') : ''} contacts={workspace.contacts} files={workspace.files.filter(file => file.taskId === task.id)} projectContext={task.projectId ? { orgId, projectId:task.projectId, taskId:task.id } : undefined} onSent={async result => { await integrationsApi.linkGmailTask(task.id, result.threadId, to); setMode(''); await load() }} /></>}
  </section>
}
