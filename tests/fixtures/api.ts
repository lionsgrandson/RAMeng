const delay = async () => new Promise((resolve) => setTimeout(resolve, 250))
const qaLinks = () => JSON.parse(localStorage.getItem('qa-project-mail-links') || '[]')
const qaLink = (payload: any) => { const link = { subject: 'מייל בדיקה', from: 'contractor@example.test', to: 'qa@example.test', date: '2026-10-06T09:00:00Z', snippet: 'תוכן בדיקה', ...payload }; localStorage.setItem('qa-project-mail-links', JSON.stringify([...qaLinks().filter((item: any) => item.threadId !== payload.threadId), link])); return { link } }
export const integrationsApi = {
  rewrite: async (text:string) => ({text:text + ' — נוסח משופר לבדיקה'}),
  downloadDrive: async () => ({name:'תוכנית.pdf',type:'application/pdf',data:btoa('%PDF-1.4 QA')}),
  mailChanges: async (historyId: string) => ({historyId,changed:false,reset:false}),
  taskDeliveries: async (_org: string,taskId: string) => ({deliveries:JSON.parse(localStorage.getItem('qa-deliveries') || '[]').filter((item:any)=>item.task_id===taskId)}),
  queueTaskDelivery: async (payload:any) => { const rows=JSON.parse(localStorage.getItem('qa-deliveries') || '[]'); const delivery={id:crypto.randomUUID(),task_id:payload.taskId,contact_id:payload.contactId,recipient:payload.recipient,subject:payload.subject,body:payload.body,state:payload.scheduledAt?'pending':'sent',scheduled_at:payload.scheduledAt || new Date().toISOString(),revision:0}; rows.push(delivery);localStorage.setItem('qa-deliveries',JSON.stringify(rows));return {delivery} },
  changeTaskDelivery: async (payload:any) => {const rows=JSON.parse(localStorage.getItem('qa-deliveries') || '[]');localStorage.setItem('qa-deliveries',JSON.stringify(rows.map((item:any)=>item.id===payload.id?{...item,state:payload.action==='cancel'?'cancelled':'pending',scheduled_at:payload.scheduledAt || item.scheduled_at,revision:item.revision+1}:item)));return {ok:true}},
  testErrorReporting: async () => ({id:'qa-report',state:'sent'}),
  communicationJournal: async () => ({mailbox:null,threads:[]}),
  journalMessages: async () => ({messages:[]}),
  shareJournalThread: async () => {throw new Error('התיבה אינה מאושרת')},
  taskComments: async (org: string, taskId: string) => { if (org !== 'qa') throw new Error('QA: invalid organization for comments'); return { comments: JSON.parse(localStorage.getItem(`qa-comments:${taskId}`) || '[]'), latestComment:JSON.parse(localStorage.getItem(`qa-comments:${taskId}`) || '[]').at(-1) || null, cursor: '' } },
  addTaskComment: async (_org: string, taskId: string, body: string) => { const comment = { id: crypto.randomUUID(), body, authorId: 'qa-user', at: new Date().toISOString() }; localStorage.setItem(`qa-comments:${taskId}`, JSON.stringify([...JSON.parse(localStorage.getItem(`qa-comments:${taskId}`) || '[]'), comment])); return { comment } },
  renameDrive: async (payload: { fileId: string; name: string }) => { const files = JSON.parse(localStorage.getItem('qa-drive-files') || '[{"id":"qa-plan","name":"תוכנית בדיקה.pdf","mimeType":"application/pdf","modifiedTime":"2026-10-12T10:00:00Z"}]'); const file = { ...(files.find((file: any) => file.id === payload.fileId) || {}), id: payload.fileId, name: payload.name, mimeType: files.find((item: any) => item.id === payload.fileId)?.mimeType || 'application/pdf', modifiedTime: new Date().toISOString() }; localStorage.setItem('qa-drive-files', JSON.stringify(files.map((item: any) => item.id === file.id ? file : item))); return { file } },
  inviteUser: async (payload: any) => { const member = { userId: 'qa-external', role: payload.role, displayName: payload.name || 'אחראי חיצוני', email: payload.email }; localStorage.setItem('qa-members', JSON.stringify([member])); return { ok: true, invited: true, existing: false, email: payload.email, userId: member.userId } },
  sendTaskNotifications: async () => ({ sent: 0, failed: 0 }),
  unreadMail: async () => ({ unreadCount: localStorage.getItem('qa-mail-read') ? 0 : 1 }),
  readMail: async () => { if (new URLSearchParams(location.search).get('qaRead') === 'error') throw new Error('סנכרון סטטוס הקריאה עם Gmail נכשל'); localStorage.setItem('qa-mail-read','1'); return { ok: true, unreadCount: 0 } },
  markMailUnread: async () => { if (new URLSearchParams(location.search).get('qaUnread') === 'error') throw new Error('סנכרון סטטוס הקריאה עם Gmail נכשל'); localStorage.removeItem('qa-mail-read'); return { ok: true, unreadCount: 1 } },
  mailAttachment: async () => ({name:'תוכנית.pdf',type:'application/pdf',data:'UURBLWF0dGFjaG1lbnQ'}),
  trashMail: async () => { localStorage.setItem('qa-mail-trash','1'); return { ok: true, unreadCount: 0 } },
  createDriveFolder: async (payload: any) => { const file={id:'qa-subfolder',name:payload.name,mimeType:'application/vnd.google-apps.folder'}; localStorage.setItem('qa-created-folder',JSON.stringify(file));return {file} },
  moveDriveFile: async (payload: any) => {localStorage.setItem('qa-moved-file',JSON.stringify(payload));return {file:{id:payload.fileId}}},
  driveCategory: async (payload: any) => ({ id: `qa-category-${payload.categoryId}`, name: payload.name }),
  driveSharing: async () => ({ permissions: JSON.parse(localStorage.getItem('qa-drive-permissions') || '[]') }),
  shareDrive: async (payload: any) => { const permissions = JSON.parse(localStorage.getItem('qa-drive-permissions') || '[]'); const permission = { id: `qa-permission-${permissions.length}`, emailAddress: payload.email, role: payload.role, canRevoke: true }; localStorage.setItem('qa-drive-permissions', JSON.stringify([...permissions,permission])); return permission },
  revokeDriveShare: async (payload: any) => { const permissions = JSON.parse(localStorage.getItem('qa-drive-permissions') || '[]'); localStorage.setItem('qa-drive-permissions', JSON.stringify(permissions.filter((item: any) => item.id !== payload.permissionId))); return { ok: true } },
  inbox: async (_page = '',folder = 'inbox') => ({historyId:'123', unreadCount: localStorage.getItem('qa-mail-read') ? 0 : 1, messages: folder==='sent' ? JSON.parse(localStorage.getItem('qa-last-sent-mail') || 'null') ? [{id:'qa-sent',threadId:'qa-thread',subject:'נשלח לבדיקה',to:'client@example.test',from:'qa@example.test',date:new Date().toISOString(),snippet:'מייל שנשלח',unread:false,incoming:false}] : [] : localStorage.getItem('qa-mail-trash') ? [] : [{ id: 'qa-incoming', threadId: 'qa-incoming-thread', subject: 'הצעה לפרויקט', from: 'contractor@example.test', to: 'qa@example.test', date: '2026-10-06T09:00:00Z', snippet: 'הצעת מחיר לבדיקה', unread: !localStorage.getItem('qa-mail-read'), incoming: true }], nextPageToken: '' }),
  projectMailLinks: async () => ({ links: qaLinks() }),
  linkProjectMail: async (payload: any) => { await delay(); return qaLink(payload) },
  unlinkProjectMail: async (payload: any) => { localStorage.setItem('qa-project-mail-links', JSON.stringify(qaLinks().filter((item: any) => item.threadId !== payload.threadId))); return { ok: true } },
  syncGoogle: async () => ({ cursor: '', driveCursor: '', refreshed: 3, uploaded: 0, failed: 0 }),
  mailDraft: async (key: string) => ({ draft: JSON.parse(localStorage.getItem(`qa-draft:${key}`) || 'null') }),
  saveMailDraft: async (draft: { key: string }) => { const saved = { ...draft, draftId: 'qa-draft', synced: true }; localStorage.setItem(`qa-draft:${draft.key}`, JSON.stringify(saved)); return { draft: saved } },
  mailImages: async () => ({ images: {} }),
  mailSignature: async () => JSON.parse(localStorage.getItem('qa-mail-signature') || '{"html":"","enabled":true}'),
  saveMailSignature: async (signature: unknown) => { localStorage.setItem('qa-mail-signature', JSON.stringify(signature)); return signature },
  adminConfig: async () => { if ((new URLSearchParams(location.search).get('qaRole') || 'developer') !== 'developer') throw new Error('Forbidden in QA'); return { supabaseUrl: '', supabaseAnonKey: '', adminEmails: [] } },
  status: async () => ({ configured: true, google: { configured: true, connected: true, email: 'qa@example.test' }, openai: { configured: false } }),
  googleConfig: async () => ({ clientId: '', secretConfigured: false, redirectUri: 'http://127.0.0.1:4175/' }),
  addressSuggestions: async (query: string) => ({ suggestions: [{ label: `${query}, ירושלים`, value: `${query}, ירושלים` }] }),
  calendarEvents: async () => ({ items: JSON.parse(localStorage.getItem('qa-calendar-provider') || '[]') }),
  syncTaskCalendar: async (orgId: string, ownerId: string) => {
    if (orgId !== 'qa' || ownerId !== 'qa-user') throw new Error('QA: calendar owner mismatch')
    if (new URLSearchParams(location.search).get('qaTaskSync') === 'error') throw new Error('Google Calendar אינו זמין כרגע')
    const workspace = JSON.parse(localStorage.getItem('rameng-qa-developer') || '{}')
    const existing = JSON.parse(localStorage.getItem('qa-calendar-provider') || '[]')
    const events = (workspace.tasks || []).flatMap((task: any) => [...new Set([task.startDate, task.dueDate, task.followUpDate].filter(Boolean))].map((date: any) => ({ id: `qa-auto-${task.id}-${date}`, summary: `[RAMENG] ${task.title}`, start: date, end: date, sourceTaskId: task.id, sourceOrgId: orgId, htmlLink: 'https://calendar.google.com/calendar/event?qa=synthetic', editable: false })))
    localStorage.setItem('qa-calendar-provider', JSON.stringify([...existing.filter((event: any) => !event.sourceTaskId), ...events]))
    localStorage.setItem('qa-task-calendar-synced', JSON.stringify(workspace.tasks || []))
    return { synced: true, created: events.length, updated: 0, deleted: existing.filter((event: any) => event.sourceTaskId && !events.some((next: any) => next.id === event.id)).length, unchanged: 0, failed: 0 }
  },
  updateCalendarEvent: async (payload: any) => {const rows=JSON.parse(localStorage.getItem('qa-calendar-provider') || '[]');const updated=rows.map((row:any) => row.id===payload.id ? {...row,summary:payload.summary,start:payload.start,end:payload.end,location:payload.location,description:payload.description,etag:'qa-etag-2'} : row);localStorage.setItem('qa-calendar-provider',JSON.stringify(updated));return {id:payload.id,etag:'qa-etag-2'}},
  deleteCalendarEvent: async (payload: any) => {const rows=JSON.parse(localStorage.getItem('qa-calendar-provider') || '[]');localStorage.setItem('qa-calendar-provider',JSON.stringify(rows.filter((row:any) => row.id!==payload.id)));return {ok:true}},
  createCalendarEvent: async (payload: any) => { await delay(); const item = { id: `qa-google-event-${Date.now()}`,etag:'qa-etag-1',editable:true,localEventId:payload.localEventId,sourceOrgId:payload.orgId, summary: payload.summary, start: payload.start, end: payload.end, location: payload.location, htmlLink: 'https://example.test/qa-calendar' }; localStorage.setItem('qa-calendar-provider', JSON.stringify([...JSON.parse(localStorage.getItem('qa-calendar-provider') || '[]'), item])); return { id: item.id, htmlLink: item.htmlLink,etag:item.etag } },
  gmailLinks: async () => ({ links: JSON.parse(localStorage.getItem('qa-task-mail-links') || '{}') }),
  linkGmailTask: async (taskId: string, threadId: string, to: string) => { const links={...JSON.parse(localStorage.getItem('qa-task-mail-links') || '{}'),[taskId]:{threadId,to}};localStorage.setItem('qa-task-mail-links',JSON.stringify(links));return {links} },
  unlinkGmailTask: async () => ({ links: {} }),
  gmailThread: async () => ({mailboxEmail:'qa@example.test', messages: [{ id: 'qa-mail', threadId: 'qa-incoming-thread', cc:'copy@example.test', attachments:[{id:'1',name:'תוכנית.pdf',type:'application/pdf',size:14}], unread: !localStorage.getItem('qa-mail-read'), subject: 'מייל בדיקה', from: 'qa@example.test', to: 'client@example.test', date: '2026-10-04', body: 'תוכן בדיקה', htmlBody: new URLSearchParams(location.search).has('qaLongThread') ? '<p>היסטוריית התכתבות ארוכה לצורך בדיקת מסך קטן.</p>'.repeat(120) + '<img src="https://example.test/qa.png" alt="QA">' : '<p>בדיקה &quot;formatted&quot;</p><p><b>שורה חדשה</b></p><blockquote>תוכן מצוטט</blockquote><script>alert(1)</script>' }] }),
  gmailSearch: async () => ({ threads: [] }),
  contactMail: async () => ({ threads: Array.from({ length: 8 }, (_, index) => ({ id: `qa-thread-${index}`, subject: 'התכתבות עם הלקוח', from: 'client@example.test', to: 'qa@example.test', date: '2026-10-05T09:00:00Z', snippet: 'מייל בדיקה פרטי בחשבון שלך' })), nextPageToken: '' }),
  contactCalendar: async () => ({ items: [{ id: 'qa-calendar', summary: 'פגישה עם הלקוח', start: '2026-10-05T09:00:00Z', location: 'ירושלים' }] }),
  sendMail: async (payload: { draftKey?: string; projectId?: string; to?: string; threadId?: string }) => { localStorage.setItem('qa-last-sent-mail', JSON.stringify(payload)); await delay(); if (new URLSearchParams(location.search).get('qaMail') === 'error') throw new Error('Gmail אינו זמין כרגע. נסו שוב.'); if (payload.draftKey) localStorage.removeItem(`qa-draft:${payload.draftKey}`); if (payload.projectId) qaLink({ ...payload, threadId: payload.threadId || 'qa-thread', incoming: false }); return { id: 'qa-mail', threadId: payload.threadId || 'qa-thread', associationSaved: true } },
  projectDriveFolder: async (projectId: string) => ({ folder: JSON.parse(localStorage.getItem(`qa-drive-folder:${projectId}`) || 'null') }),
  unlinkProjectDriveFolder: async (projectId: string) => { localStorage.removeItem(`qa-drive-folder:${projectId}`); return { folder: null } },
  driveFiles: async () => ({ files: [...(localStorage.getItem('qa-created-folder')?[JSON.parse(localStorage.getItem('qa-created-folder')!)]:[]), { id: 'nested', name: 'Existing subfolder', mimeType: 'application/vnd.google-apps.folder' }, ...JSON.parse(localStorage.getItem('qa-drive-files') || '[{"id":"qa-plan","name":"תוכנית בדיקה.pdf","mimeType":"application/pdf","modifiedTime":"2026-10-12T10:00:00Z"}]')], nextPageToken: '', completeAccess: true }),
  ensureProjectFolder: async (payload: { projectId: string; readOnly?: boolean }) => { const folder = { id: 'qa-folder', readOnly: payload.readOnly, webViewLink: 'https://example.test' }; localStorage.setItem(`qa-drive-folder:${payload.projectId}`, JSON.stringify(folder)); return folder },
  driveFolders: async () => ({ folders: [{ id: 'qa-folder', name: 'תיקיית בדיקה', mimeType: 'application/vnd.google-apps.folder' }], nextPageToken: '' }),
  drivePicker: async () => ({ token: '', apiKey: '', appId: '', email: 'qa@example.test' }),
  driveSettings: async () => JSON.parse(localStorage.getItem('qa-drive-settings') || '{"autoFiles":true,"autoReports":true}'),
  saveDriveSettings: async (settings: unknown) => { localStorage.setItem('qa-drive-settings', JSON.stringify(settings)); return settings },
  uploadDrive: async (payload: { recordId: string; file: { name: string; type: string } }) => { const files = JSON.parse(localStorage.getItem('qa-drive-files') || '[{"id":"qa-plan","name":"תוכנית בדיקה.pdf","mimeType":"application/pdf","modifiedTime":"2026-10-12T10:00:00Z"}]'); const next = [{ id: payload.recordId, name: payload.file.name, mimeType: payload.file.type, modifiedTime: new Date().toISOString(), webViewLink: 'https://example.test' }, ...files.filter((file: { id: string }) => file.id !== payload.recordId)]; localStorage.setItem('qa-drive-files', JSON.stringify(next)); return { id: payload.recordId, webViewLink: 'https://example.test' } },
}
export const bootstrapServer = async () => ({ ok: true })
