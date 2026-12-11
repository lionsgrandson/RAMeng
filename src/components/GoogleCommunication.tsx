import { recoverableLazy } from '../lib/assetRecovery'
import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from 'react'
import { Mail, Paperclip, RefreshCw, Send, X } from 'lucide-react'
import { integrationsApi, type GmailApiMessage, type GmailThreadSummary, type GoogleCalendarEvent, type MailAttachment, type MailDraft, type MailProjectContext, type MailSendResult } from '../lib/api'
import { getCurrentUser } from '../lib/backend'
import { fileAttachment, MAX_ATTACHMENT_BYTES, storedAttachment } from '../lib/googleFiles'
import type { Contact, FileRecord } from '../types'
import EmailMessage, { emailAddressLabel, emailText } from './EmailMessage'
import { dateTimeLabel, EmptyState } from './common'
import RecipientChips from './RecipientChips'
import { recipientList } from '../../shared/mailRecipients.js'
import MailRewrite from './MailRewrite'
import TaskMailFields from './TaskMailFields'
import { missingTaskMailText } from '../lib/taskMailFields'
import type { TaskMailField } from '../lib/taskMailFields'
import { jerusalemInstant } from '../lib/taskTime'
const RichTextEditor = recoverableLazy(() => import('./RichTextEditor'))

export function MailComposer({ to = '', cc = '', subject = '', initialBody = '', threadId, files = [], onSent, draftContext, projectContext, contacts = [], onBusyChange, resumeDraftKey, existingDraftId, onDiscard, taskFields, onBeforeSend }: {onBeforeSend?:()=>Promise<void>;taskFields?:TaskMailField[];resumeDraftKey?:string;existingDraftId?:string;onDiscard?:()=>void; initialBody?: string; cc?: string; onBusyChange?: (busy: boolean) => void; projectContext?: MailProjectContext; contacts?: Contact[]; draftContext?: string; to?: string; subject?: string; threadId?: string; files?: FileRecord[]; onSent?: (result: MailSendResult, to: string) => Promise<void> | void }) {
  const [html, setHtml] = useState('<p></p>'); const [text, setText] = useState(''); const [signatureLoaded, setSignatureLoaded] = useState(false)
  const [attachments, setAttachments] = useState<MailAttachment[]>([])
  const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [sent, setSent] = useState(false)
  const [recipient, setRecipient] = useState(to); const [mailSubject, setMailSubject] = useState(subject)
  const [copy, setCopy] = useState(cc); const [blindCopy, setBlindCopy] = useState(''); const [showCopies, setShowCopies] = useState(!!cc)
  const [taskMailDefaults,setTaskMailDefaults] = useState<string[]|null|undefined>(undefined)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [draftStatus, setDraftStatus] = useState(''); const [minimized, setMinimized] = useState(false)
  const formRef = useRef<HTMLFormElement>(null)
  useEffect(() => {
    const fit = () => {
      formRef.current?.style.setProperty('--mail-viewport-height', `${window.visualViewport?.height || window.innerHeight}px`)
      const topbar = document.querySelector('.topbar')?.getBoundingClientRect().height || 68
      const actions = formRef.current?.closest('.mailbox')?.querySelector('.mail-reading-actions')?.getBoundingClientRect().height || 0
      formRef.current?.style.setProperty('--mail-compose-offset', `${topbar + actions + 12}px`)
    }
    fit()
    formRef.current?.scrollIntoView({ block: 'start', behavior: 'instant' })
    // A reply opens after the message history. Bring the composer into view,
    // then scroll its content independently so the Send action stays visible.
    const frame = window.requestAnimationFrame(() => formRef.current?.scrollIntoView({ block: 'start', behavior: 'instant' }))
    window.visualViewport?.addEventListener('resize', fit)
    window.addEventListener('resize', fit)
    return () => { window.cancelAnimationFrame(frame); window.visualViewport?.removeEventListener('resize', fit); window.removeEventListener('resize', fit) }
  }, [])
  const context = resumeDraftKey || (draftContext ? `compose:${draftContext}:${threadId || 'new'}` : `compose:${threadId || 'new'}:${to.toLowerCase()}:${subject}`)
  const revision = useRef(0); const requestKey = useRef<string>(crypto.randomUUID()); const draftThread = useRef(threadId)
  const draftProject = useRef(projectContext)
  const conflicted = useRef(false); const [draftConflict,setDraftConflict] = useState(false); const [sendUncertain,setSendUncertain] = useState(false)
  const announce = (deleted=false) => {try{localStorage.setItem('rameng-draft-change',JSON.stringify({key:context,owner:ownerId.current,revision:revision.current,deleted,at:Date.now()}))}catch{/* The server revision remains authoritative. */}}
  const dirty = useRef(false); const sending = useRef(false); const mounted = useRef(true)
  useEffect(() => { onBusyChange?.(busy); return () => onBusyChange?.(false) }, [busy, onBusyChange])
  const draftRetry = useRef({ attempts: 0, nextAt: 0 })
  const deferDraft = () => { const attempts = draftRetry.current.attempts + 1; draftRetry.current = { attempts, nextAt: Date.now() + Math.min(15 * 60000, 10000 * 2 ** Math.min(attempts, 6)) + Math.random() * 5000 } }
  const markDirty = () => { dirty.current = true; draftRetry.current = { attempts: 0, nextAt: 0 }; setDraftStatus('ממתין לשמירת הטיוטה...') }
  const ownerId = useRef('')
  const draftId = useRef(''); const queue = useRef<Promise<boolean>>(Promise.resolve(true))
  const snapshot = useRef<MailDraft>({ key: context, to, subject, body: '', html: '', threadId, attachments: [] })
  snapshot.current = { key: context, to: recipient, cc: copy, bcc: blindCopy, subject: mailSubject, body: text, html, threadId:draftThread.current, attachments, ownerId: ownerId.current,revision:revision.current,requestKey:requestKey.current,projectContext:draftProject.current }
  const persist = (force = false) => {
    if (!dirty.current || sending.current || conflicted.current) return queue.current
    if (!force && (draftRetry.current.attempts >= 5 || Date.now() < draftRetry.current.nextAt)) return queue.current
    const draft = { ...snapshot.current }; dirty.current = false
    if (mounted.current) setDraftStatus('שומר טיוטה...')
    queue.current = queue.current.catch(() => {}).then(async () => {
      try { const result = await integrationsApi.saveMailDraft({ ...draft, revision:revision.current, draftId: draftId.current }); revision.current=result.draft.revision ?? revision.current;draftId.current = result.draft.draftId || ''; announce(); if (!result.draft.synced) { dirty.current = true; deferDraft() } else draftRetry.current = { attempts: 0, nextAt: 0 }; if (mounted.current) setDraftStatus(result.draft.synced ? 'הטיוטה נשמרה במערכת וב-Gmail' : 'הטיוטה נשמרה במערכת · סנכרון Gmail ממתין; ניסיון נוסף בעת עריכה או פתיחה מחדש');return true }
      catch (error) { if((error as {diagnostic?:{category?:string}})?.diagnostic?.category==='stale_draft'){conflicted.current=true;dirty.current=false;if(mounted.current){setDraftConflict(true);setError((error as Error).message)}}else{dirty.current = true; deferDraft(); if (mounted.current) setDraftStatus('שמירת הטיוטה נכשלה · ניסיון חוזר מושהה; עריכה או פתיחה מחדש מאפשרות ניסיון נוסף')}return false }
    })
    return queue.current
  }
  useEffect(() => {
    let active = true; mounted.current = true; setSignatureLoaded(false)
    draftRetry.current = { attempts: 0, nextAt: 0 };conflicted.current=false;setDraftConflict(false)
    void getCurrentUser().then(async (user) => { if (!user) throw new Error('Authentication required'); ownerId.current = user.id; return integrationsApi.mailDraft(context,existingDraftId) }).then(async ({ draft,revision:currentRevision,warning }) => {
      if (!active) return
      if(warning)setError(warning)
      revision.current=currentRevision ?? draft?.revision ?? 0;requestKey.current=draft?.requestKey || crypto.randomUUID();draftThread.current=draft?.threadId || threadId
      draftProject.current=projectContext || draft?.projectContext
      if (draft) { setRecipient(draft.to); setCopy(draft.cc || ''); setBlindCopy(draft.bcc || ''); setShowCopies(!!(draft.cc || draft.bcc)); setMailSubject(draft.subject); setHtml(draft.html); setText(draft.body); setAttachments(draft.attachments || []); draftId.current = draft.draftId || ''; setDraftStatus('טיוטה שמורה שוחזרה'); setSignatureLoaded(true); return }
      dirty.current=false;draftId.current='';setRecipient(to);setCopy(cc);setBlindCopy('');setMailSubject(subject);setAttachments([])
      const [signature, preferences] = await Promise.all([integrationsApi.mailSignature(), taskFields ? integrationsApi.taskMailPreferences().catch(() => ({fieldIds:null})) : Promise.resolve({fieldIds:null})])
      if (active) setTaskMailDefaults(preferences.fieldIds)
      const selected = new Set(preferences.fieldIds || [])
      const startingBody = !threadId && !initialBody && taskFields ? missingTaskMailText(taskFields.filter(field=>selected.has(field.id)), '') : initialBody
      if (active) { const escaped = startingBody.replace(/[&<>]/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;'}[char]!)).replace(/\n/g, '<br>'); const suffix = signature.enabled && signature.html ? '<p>—</p>' + signature.html : ''; setHtml(`<p>${escaped}</p>` + suffix); setText(startingBody + (suffix ? '\n' + (new DOMParser().parseFromString(signature.html, 'text/html').body.textContent || '') : '')) }
      if (active) setSignatureLoaded(true)
    }).catch(() => { if (active) setError('לא ניתן לטעון טיוטה או חתימה. נסו לפתוח שוב לפני תחילת הכתיבה.') })
    return () => { active = false; mounted.current = false; void persist(true) }
  }, [context, loadAttempt])
  useEffect(()=>{const changed=(event:StorageEvent)=>{if(event.key!=='rameng-draft-change'||!event.newValue)return;try{const value=JSON.parse(event.newValue);if(value.key===context && value.owner===ownerId.current && value.revision>revision.current){conflicted.current=true;setDraftConflict(true);setError('הטיוטה השתנתה או נמחקה בכרטיסייה אחרת. התוכן הפתוח לא נשלח.')}}catch{/* Ignore malformed browser-local notifications. */}};window.addEventListener('storage',changed);return()=>window.removeEventListener('storage',changed)},[context])
  useEffect(() => { if (!signatureLoaded || !dirty.current || busy) return; const timer = window.setTimeout(() => void persist(), 900); return () => window.clearTimeout(timer) }, [recipient, copy, blindCopy, mailSubject, html, attachments, signatureLoaded, busy])
  useEffect(() => { const timer = window.setInterval(() => { if (document.visibilityState === 'visible' && navigator.onLine && dirty.current && !sending.current) void persist() }, 10000); return () => window.clearInterval(timer) }, [])
  const add = async (getFiles: () => Promise<MailAttachment[]>) => {
    setBusy(true); setError('')
    try { const added = await getFiles(); markDirty(); setAttachments((current) => { const next = [...current, ...added]; if (next.length > 10 || next.reduce((total, file) => total + file.data.length * 3 / 4, 0) > MAX_ATTACHMENT_BYTES) { setError('ניתן לצרף עד 10 קבצים ובסך הכול עד 18 MB'); return current } return next }) } catch (e) { setError(e instanceof Error ? e.message : 'צירוף הקובץ נכשל') } finally { setBusy(false) }
  }
  const discard = async () => {
    if (busy || sending.current || !window.confirm('למחוק את הטיוטה לצמיתות?')) return
    sending.current = true; setBusy(true); setError('')
    try {
      await queue.current
      const result=await integrationsApi.deleteMailDraft(context,revision.current,draftId.current);revision.current=result.revision ?? revision.current+1;announce(true)
      dirty.current = false; draftId.current = ''; setRecipient(to); setCopy(cc); setBlindCopy(''); setMailSubject(subject); setAttachments([]); setHtml('<p></p>'); setText(''); setSent(false); setDraftStatus('הטיוטה נמחקה')
      requestKey.current=crypto.randomUUID();onDiscard?.()
    } catch (e) { setError(e instanceof Error ? e.message : 'מחיקת הטיוטה נכשלה') }
    finally { sending.current = false; setBusy(false) }
  }
  const send = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); if (busy || sending.current || conflicted.current || sendUncertain) return
    const form = event.currentTarget; const data = new FormData(form); const recipient = String(data.get('to') || '')
    dirty.current=true
    const saving = persist(true); sending.current = true
    setBusy(true); setError(''); setSent(false)
    try {
      const saved = await saving; await queue.current
      if(!saved)throw Error('הטיוטה טרם נשמרה בבטחה. לא בוצעה שליחה; נסו שוב לאחר חזרת השמירה.')
      if(conflicted.current)throw Error('הטיוטה השתנתה בכרטיסייה אחרת. יש לפתוח אותה מחדש.')
      await onBeforeSend?.()
      if(conflicted.current || !mounted.current)throw Error('הטיוטה השתנתה או נסגרה. לא בוצעה שליחה.')
      const result = await integrationsApi.sendMail({requestKey:requestKey.current,draftRevision:revision.current, to: recipient, cc: copy, bcc: blindCopy, subject: String(data.get('subject') || ''), body: text || (html.includes('<img') ? 'תמונה' : ''), html, threadId:draftThread.current, attachments, draftKey: context, draftId: draftId.current, ownerId: ownerId.current, ...draftProject.current })
      // Sending succeeded even if refreshing the view fails. Never offer a resend for a refresh failure.
      dirty.current = false; draftId.current = ''; setDraftStatus(''); form.reset(); setAttachments([]); setHtml('<p></p>'); setText(''); setSent(true)
      revision.current++;announce(true);requestKey.current=crypto.randomUUID()
      if (result.associationSaved === false) setError('המייל נשלח, אך שמירת השיוך לפרויקט נכשלה. השתמשו בניסיון השיוך הנוסף; אין לשלוח שוב.')
      try { await onSent?.({ ...result, subject: String(data.get('subject') || '') }, recipient) } catch { setError('המייל נשלח. רענון או שיוך ההתכתבות נכשל; לחצו על סנכרון. אין לשלוח שוב.') }
    } catch (e) {if((e as {diagnostic?:{category?:string}})?.diagnostic?.category==='send_uncertain')setSendUncertain(true);setError(e instanceof Error ? e.message : 'שליחת המייל נכשלה') } finally { sending.current = false; setBusy(false) }
  }
  return <form ref={formRef} className="mail-compose" aria-label={threadId ? 'תשובה למייל' : 'כתיבת מייל'} onSubmit={(event) => void send(event)}>
    <div className="card-head mail-compose-head"><strong>כתיבת מייל</strong><div className="mail-compose-actions"><button type="button" className="secondary" disabled={busy || !signatureLoaded} onClick={() => void discard()}>מחיקת טיוטה</button>{!minimized && <button type="submit" className="primary" disabled={busy || !signatureLoaded || draftConflict || sendUncertain || (!text.trim() && !html.includes('<img'))}><Send /> {busy ? sending.current ? 'שולח...' : 'מעבד...' : threadId ? 'שליחה באותה התכתבות' : 'שליחת מייל'}</button>}<button type="button" className="secondary" aria-expanded={!minimized} onClick={() => setMinimized(!minimized)}>{minimized ? 'הרחבת המייל' : 'מזעור המייל'}</button></div></div>
    {!signatureLoaded && error && <button type="button" className="secondary" onClick={() => { setError(''); setLoadAttempt((value) => value + 1) }}>ניסיון טעינה נוסף</button>}
    {draftConflict && <button type="button" className="secondary" onClick={()=>{if(window.confirm('לטעון את הטיוטה המעודכנת? שינויים מקומיים שלא נשמרו יוחלפו.')){dirty.current=false;setError('');setLoadAttempt(value=>value+1)}}}>טעינת הטיוטה המעודכנת</button>}
    <small role="status">{draftStatus}</small>
    {error && <div className="error-banner" role="alert">{error}</div>}{sent && <div className="success-banner" role="status">המייל נשלח בהצלחה</div>}
    <div className="mail-compose-content" hidden={minimized}>
    <RecipientChips label="נמען" name="to" value={recipient} required disabled={!signatureLoaded || busy} contacts={contacts} excluded={[...recipientList(copy), ...recipientList(blindCopy)]} onChange={value => { markDirty(); setRecipient(value) }} />
    <button type="button" className="secondary" aria-expanded={showCopies} onClick={() => setShowCopies(value => !value)}>עותק / עותק מוסתר</button>
    {showCopies && <><RecipientChips label="עותק (CC)" name="cc" value={copy} disabled={!signatureLoaded || busy} contacts={contacts} excluded={[...recipientList(recipient), ...recipientList(blindCopy)]} onChange={value => { markDirty(); setCopy(value) }} /><RecipientChips label="עותק מוסתר (BCC)" name="bcc" value={blindCopy} disabled={!signatureLoaded || busy} contacts={contacts} excluded={[...recipientList(recipient), ...recipientList(copy)]} onChange={value => { markDirty(); setBlindCopy(value) }} /></>}
    <label className="inline-control-label"><span>נושא</span><input name="subject" required disabled={!signatureLoaded || busy} value={mailSubject} onChange={(event) => { markDirty(); setMailSubject(event.target.value) }} /></label>
    {taskFields && signatureLoaded && <TaskMailFields fields={taskFields} initialSelection={taskMailDefaults} text={text} disabled={busy||!signatureLoaded||draftConflict||sendUncertain} selectDefaults={!threadId} onInsert={value=>{const escaped=value.replace(/[&<>]/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[char]!)).replace(/\n/g,'<br>');markDirty();setHtml(current=>current+'<p>'+escaped+'</p>');setText(current=>current+(current?'\n\n':'')+value)}} />}<div className="mail-body-label"><strong>תוכן ההודעה</strong><Suspense fallback={<p>טוען עורך...</p>}><RichTextEditor label="תוכן ההודעה" value={html} disabled={busy || !signatureLoaded} onChange={(html, text) => { markDirty(); setHtml(html); setText(text) }} /></Suspense></div>
    <MailRewrite text={text} disabled={busy || !signatureLoaded} onApply={value => { markDirty(); setText(value); setHtml('<p>' + value.replace(/[&<>]/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;'}[char]!)).replace(/\n/g, '<br>') + '</p>') }} />
    <div className="attachment-controls"><label className="secondary file-label"><Paperclip /> צירוף קבצים<input aria-label="צירוף קבצים למייל" type="file" multiple disabled={busy} onChange={(event) => { const selected = Array.from(event.target.files || []); event.target.value = ''; void add(() => Promise.all(selected.map((file) => fileAttachment(file, file.name)))) }} /></label>
    {files.length > 0 && <label className="inline-control-label"><span>קובץ מהמערכת</span><select disabled={busy} defaultValue="" onChange={(event) => { const file = files.find((item) => item.id === event.target.value); event.target.value = ''; if (file) void add(async () => [await storedAttachment(file)]) }}><option value="">בחירת קובץ לצירוף</option>{files.map((file) => <option key={file.id} value={file.id}>{file.name}</option>)}</select></label>}<small>עד 10 קבצים, 18 MB בסך הכול</small></div>
    <div className="attachment-list">{attachments.map((file, index) => <span key={`${index}-${file.name}`}>{file.name}<button type="button" className="icon-btn" aria-label={`הסרת קובץ מצורף ${file.name}`} disabled={busy} onClick={() => { markDirty(); setAttachments((current) => current.filter((_, i) => i !== index)) }}><X /></button></span>)}</div>
    </div>
  </form>
}

export default function ContactMail({ contacts, canSend, files = [], subject = '', contextKey }: { contextKey?: string; contacts: Contact[]; canSend: boolean; files?: FileRecord[]; subject?: string }) {
  const emailsKey = [...new Set(contacts.map((contact) => contact.email?.trim().toLowerCase()).filter(Boolean))].sort().join(',')
  const [threads, setThreads] = useState<GmailThreadSummary[]>([]); const [messages, setMessages] = useState<GmailApiMessage[]>([])
  const [selected, setSelected] = useState(''); const [pageToken, setPageToken] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [composing, setComposing] = useState(false)
  const [sent, setSent] = useState(false); const [listHidden, setListHidden] = useState(false); const [expandedList, setExpandedList] = useState(false)
  const generation = useRef(0)
  const sync = async (more = false, force = false) => {
    const version = ++generation.current; setBusy(true); setError('')
    try { const result = await integrationsApi.contactMail(emailsKey.split(','), more ? pageToken : '', force); if (version !== generation.current) return; setThreads((current) => more ? [...current, ...result.threads.filter((thread) => !current.some((item) => item.id === thread.id))] : result.threads); setPageToken(result.nextPageToken); if (force && selected) { const thread = await integrationsApi.gmailThread(selected, true); if (version === generation.current) setMessages(thread.messages) } }
    catch (e) { if (version === generation.current) setError(e instanceof Error ? e.message : 'סנכרון Gmail נכשל') } finally { if (version === generation.current) setBusy(false) }
  }
  useEffect(() => { const refresh = () => { if (emailsKey) void sync(); if (selected) void integrationsApi.gmailThread(selected).then((result) => setMessages(result.messages)).catch(() => {}) }; window.addEventListener('rameng-google-synced', refresh); return () => window.removeEventListener('rameng-google-synced', refresh) }, [emailsKey, selected])
  useEffect(() => { setThreads([]); setSelected(''); setMessages([]); setPageToken(''); setComposing(false); setSent(false); if (emailsKey) void sync(); return () => { generation.current++ } }, [emailsKey])
  useEffect(() => { let active = true; setMessages([]); if (selected) { setBusy(true); void integrationsApi.gmailThread(selected, true).then(async result => { if (!active) return; setMessages(result.messages); if (result.messages.some(message => message.unread)) { const state = await integrationsApi.readMail(selected); if (!active) return; setMessages(result.messages.map(message => ({ ...message, unread: false }))); if (state.unreadCount !== null) window.dispatchEvent(new CustomEvent('rameng-mail-count', { detail: state.unreadCount })); await sync(false, true) } }).catch((e) => { if (active) setError(e.message) }).finally(() => { if (active) setBusy(false) }) } return () => { active = false } }, [selected])
  return <section className="card contact-mail">
    <div className="card-head"><div><h2>{contacts.length > 1 ? 'מיילים של הלקוחות' : 'מיילים של הלקוח'}</h2><small>Gmail מהחשבון שלך בלבד · {emailsKey || 'אין כתובת מייל ללקוח'}</small></div><div>{emailsKey && <button className="secondary" disabled={busy} onClick={() => void sync(false, true)}><RefreshCw /> {busy ? 'מסנכרן...' : 'סנכרון מיילים'}</button>}{canSend && <button className="primary" onClick={() => { setSent(false); setSelected(''); setComposing(true) }}><Mail /> מייל חדש</button>}</div></div>
    {error && <div className="error-banner" role="alert">{error}</div>}
    {sent && <div className="success-banner" role="status">המייל נשלח בהצלחה</div>}
    <button type="button" className="secondary" aria-expanded={!listHidden} onClick={() => setListHidden(!listHidden)}>{listHidden ? 'הצגת רשימת מיילים' : 'הסתרת רשימת מיילים'} ({threads.length})</button>
    <div className="contact-mail-layout"><div className="contact-thread-list" hidden={listHidden}>{(expandedList ? threads : threads.slice(0, 5)).map((thread) => <button type="button" key={thread.id} className={selected === thread.id ? 'active' : ''} onClick={() => { setSelected(thread.id); setComposing(false) }}><strong>{thread.subject || 'ללא נושא'}</strong><small>{emailAddressLabel(thread.from)} · {dateTimeLabel(thread.date)}</small><p>{emailText(thread.snippet)}</p></button>)}{!threads.length && !busy && <EmptyState title="אין מיילים להצגה" text={emailsKey ? 'לא נמצאו התכתבויות עם הלקוחות בחשבון Google שלך.' : 'הוסיפו כתובת מייל בכרטיס הלקוח כדי לסנכרן.'} />}{threads.length > 5 && <button type="button" className="secondary" onClick={() => setExpandedList(!expandedList)}>{expandedList ? 'הצגת פחות מיילים' : `הצגת כל ${threads.length} המיילים`}</button>}{pageToken && <button type="button" className="secondary" disabled={busy} onClick={() => void sync(true)}>מיילים נוספים</button>}</div>
    <div className="contact-thread-body">{messages.map((message, index) => <EmailMessage key={message.id} message={message} initiallyCollapsed={index < messages.length - 1} />)}
      {selected && messages.length > 0 && !composing && canSend && <button type="button" className="primary" onClick={() => setComposing(true)}>תשובה להתכתבות</button>}{composing && canSend && <MailComposer onDiscard={()=>{setComposing(false);setSelected('')}} draftContext={contextKey || `contacts:${contacts.map((contact) => contact.id).sort().join(',')}:${subject}`} key={`${emailsKey}:${selected}:${composing}`} to={selected ? (() => { const sender = messages.at(-1)?.from.match(/<([^>]+)>/)?.[1] || messages.at(-1)?.from; return contacts.find((contact) => contact.email?.toLowerCase() === sender?.toLowerCase())?.email || emailsKey.split(',')[0] || '' })() : emailsKey.split(',')[0] || ''} subject={selected ? threads.find((thread) => thread.id === selected)?.subject || subject : subject} threadId={selected || undefined} files={files} onSent={async (result) => { setSent(true); setSelected(result.threadId); setComposing(false); const thread = await integrationsApi.gmailThread(result.threadId, true); setMessages(thread.messages); await sync(false, true) }} />}
    </div></div>
  </section>
}

export function ContactCalendar({ contacts, orgId, projectId }: { contacts: Contact[]; orgId?: string; projectId?: string }) {
  const key = contacts.map((contact) => contact.email?.trim().toLowerCase()).filter(Boolean).sort().join(',')
  const [from, setFrom] = useState(new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10)); const [to, setTo] = useState(new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10))
  const canSync = Boolean(key || (orgId && projectId))
  const [events, setEvents] = useState<GoogleCalendarEvent[]>([]); const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const version = useRef(0)
  const sync = async (force = false) => { const current = ++version.current; setBusy(true); setError(''); try { const start=jerusalemInstant(from,'00:00');const end=new Date(Date.parse(jerusalemInstant(to,'23:59'))+59999).toISOString();const result = orgId && projectId ? await integrationsApi.projectContactCalendar(orgId,projectId,start,end,force) : await integrationsApi.contactCalendar(key.split(','),start,end,force); if (current === version.current) setEvents(result.items) } catch (e) { if (current === version.current) setError(e instanceof Error ? e.message : 'סנכרון יומן נכשל') } finally { if (current === version.current) setBusy(false) } }
  useEffect(() => { const refresh = () => { if (canSync) void sync() }; window.addEventListener('rameng-google-synced', refresh); window.addEventListener('rameng-calendar-synced', refresh); return () => {window.removeEventListener('rameng-google-synced', refresh);window.removeEventListener('rameng-calendar-synced', refresh)} }, [key, from, to, orgId, projectId])
  useEffect(() => { setEvents([]); if (canSync) void sync(); return () => { version.current++ } }, [key, from, to, orgId, projectId])
  return <section className="card contact-calendar"><div className="card-head"><div><h2>{projectId ? 'אירועי Google בפרויקט' : 'אירועי Google של הלקוח'}</h2><small>{projectId ? 'אירועים עם לקוחות ואנשי קשר בפרויקט, ואירועים ששויכו לפרויקט · מהיומנים בחשבון שלך' : 'אירועים שבהם כתובת הלקוח היא משתתף, מארגן או יוצר · מוצגים לך בלבד'}</small></div><button className="secondary" disabled={!canSync || busy} onClick={() => void sync(true)}><RefreshCw /> {busy ? 'מסנכרן...' : 'סנכרון יומן'}</button></div><div className="inline-create"><label>מתאריך<input aria-label="אירועי הלקוח מתאריך" type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label><label>עד תאריך<input aria-label="אירועי הלקוח עד תאריך" type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label></div>{error && <div className="error-banner" role="alert">{error}</div>}<div className="client-timeline">{events.map((event) => <article key={event.id}><span className="timeline-dot event" /><div><small>{dateTimeLabel(event.start)}</small><strong>{event.summary}</strong>{event.location && <p>{event.location}</p>}{event.htmlLink && <a href={event.htmlLink} target="_blank" rel="noreferrer">פתיחה ביומן Google</a>}</div></article>)}{!events.length && !busy && <div className="table-empty">{canSync ? 'אין אירועים קשורים בטווח התאריכים שנבחר.' : 'הוסיפו כתובת מייל ללקוח כדי לסנכרן אירועים.'}</div>}</div></section>
}
