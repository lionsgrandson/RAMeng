import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import worker from '../worker/src/index.js'
import { cachedGoogleRead, refreshGoogleReads } from '../worker/src/googleSync.js'
import { queueDriveUpload, runDriveQueue } from '../worker/src/driveQueue.js'

const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [], entries: [] }, cacheDir: 'node_modules/.vite-regression', server: { middlewareMode: true }, appType: 'custom' })
const {lockPageScroll}=await server.ssrLoadModule('/src/lib/scrollLock.ts')
after(() => server.close())
const { normalizePermissions, workspaceMutationError } = await server.ssrLoadModule('/src/lib/permissions.ts')
const { cloneWorkspace } = await server.ssrLoadModule('/src/seed.ts')
const backend = await server.ssrLoadModule('/src/lib/backend.ts')
const { readImportRows, mapContactImportRows, appendUniqueContacts, appendUniqueTasks, resolveTaskProjectReference } = await server.ssrLoadModule('/src/lib/imports.ts')
const { normalizeContactCategories } = await server.ssrLoadModule('/src/lib/contactCategories.ts')
const { mailContent } = await import('../worker/src/mailHtml.js')
const options = { canManageUsers: false, isDeveloper: false }


const { deleteProject, deleteContact } = await server.ssrLoadModule('/src/lib/records.ts')
const { createReportFromTasks } = await server.ssrLoadModule('/src/lib/reportTasks.ts')

test('personal column order tolerates new/deleted keys and moves without changing business data', async () => {
  const { orderedColumns, reorderColumn } = await server.ssrLoadModule('/src/lib/columnOrder.ts')
  const columns = [{ key: 'title', value: 'שם' }, { key: 'owner', value: 'אחראי' }, { key: 'new', value: 'חדש' }]
  const original = JSON.stringify(columns)
  assert.deepEqual(orderedColumns(columns, ['removed', 'owner']).map(column => column.key), ['owner', 'title', 'new'])
  assert.deepEqual(reorderColumn(columns, 'title', 'new').map(column => column.key), ['owner', 'new', 'title'])
  assert.deepEqual(reorderColumn(columns, 'new', 'title').map(column => column.key), ['new', 'title', 'owner'])
  assert.equal(reorderColumn(columns, 'missing', 'title'), columns)
  assert.equal(reorderColumn(columns, 'title', 'title'), columns)
  assert.equal(JSON.stringify(columns), original)
})

test('every task column can move and persisted layouts keep their order and visibility', async () => {
  const { normalizeTaskColumns, moveTaskColumn, visibleTaskColumns, taskSystemColumns } = await server.ssrLoadModule('/src/lib/taskColumns.ts')
  const legacy = cloneWorkspace().taskColumns
  const original = JSON.stringify(legacy)
  const all = normalizeTaskColumns(legacy)
  assert.equal(JSON.stringify(legacy), original)
  assert.equal(new Set(all.map(column => column.key)).size, all.length)
  assert.deepEqual(normalizeTaskColumns(all), all)
  for (const system of taskSystemColumns) {
    let moved = all
    while (moved[0].id !== system.id) moved = moveTaskColumn(moved, system.id, -1)
    assert.equal(moved[0].key, system.key)
    while (moved.at(-1).id !== system.id) moved = moveTaskColumn(moved, system.id, 1)
    assert.equal(moved.at(-1).key, system.key)
    assert.deepEqual(normalizeTaskColumns(moved), moved)
  }
  const customized = all.map(column => column.key === '__completed' ? { ...column, visible: false } : column.key === '__actions' ? { ...column, label: 'טיפול', width: 240 } : column)
  assert.equal(visibleTaskColumns(customized).some(column => column.key === '__completed'), false)
  assert.equal(visibleTaskColumns(customized).find(column => column.key === '__actions').width, 240)
  assert.equal(visibleTaskColumns(customized).some(column => column.key === '__select'), false)
  assert.equal(visibleTaskColumns(customized, 'p').some(column => column.key === '__select'), true)
  assert.equal(visibleTaskColumns(customized, 'p').some(column => column.key === '__project'), false)
})

test('percentage widths preserve legacy proportions and redistribute persisted widths', async () => {
  const { normalizeTaskColumns, percentageTaskColumns, resizeTaskColumn, visibleTaskColumns } = await server.ssrLoadModule('/src/lib/taskColumns.ts')
  const legacy = normalizeTaskColumns(cloneWorkspace().taskColumns)
  const original = JSON.stringify(legacy)
  const converted = percentageTaskColumns(legacy)
  const title = converted.find(column => column.key === 'title')
  const assignee = converted.find(column => column.key === 'assigneeId')
  assert.ok(Math.abs(title.widthPercent / assignee.widthPercent - title.width / assignee.width) < 1e-9)
  const resized = resizeTaskColumn(legacy, title.id, 25)
  assert.equal(resized.find(column => column.id === title.id).widthPercent, 25)
  assert.ok(Math.abs(resized.reduce((sum, column) => sum + column.widthPercent, 0) - 100) < 1e-9)
  assert.equal(JSON.stringify(legacy), original)
  assert.equal(resizeTaskColumn(legacy, title.id, 0), legacy)
  assert.equal(resizeTaskColumn(legacy, title.id, NaN), legacy)
  for (const projectId of [undefined, 'p']) {
    const visible = percentageTaskColumns(visibleTaskColumns(JSON.parse(JSON.stringify(resized)), projectId))
    assert.ok(Math.abs(visible.reduce((sum, column) => sum + column.widthPercent, 0) - 100) < 1e-9)
    assert.ok(visible.every(column => Number.isFinite(column.widthPercent) && column.widthPercent > 0))
  }
})

test('reordered task headers and row controls match in global and project tables', async () => {
  const React = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { default: TaskBoard } = await server.ssrLoadModule('/src/components/TaskBoard.tsx')
  const { normalizeTaskColumns } = await server.ssrLoadModule('/src/lib/taskColumns.ts')
  const workspace = cloneWorkspace()
  workspace.projects = [{ id: 'p', name: 'Layout project', categoryIds: [] }]
  workspace.tasks = [{ id: 'layout-task', projectId: 'p', title: 'Layout task', status: 'טרם התחיל', priority: 'רגילה', custom: {}, order: 1, createdAt: '2026-10-12' }]
  workspace.taskColumns = normalizeTaskColumns(workspace.taskColumns).reverse()
  for (const projectId of [undefined, 'p']) {
    const markup = renderToStaticMarkup(React.createElement(TaskBoard, { workspace, projectId, setWorkspace: () => {} }))
    const head = markup.match(/<thead>([\s\S]*?)<\/thead>/)[1]
    const widths = [...markup.matchAll(/<col[^>]*style="width:([\d.]+)%"/g)].map(match => Number(match[1]))
    assert.ok(Math.abs(widths.reduce((sum, width) => sum + width, 0) - 100) < 1e-9)
    assert.ok(!head.includes('min-width:'))
    const row = markup.match(/<tr[^>]*data-task-id="layout-task"[^>]*>([\s\S]*?)<\/tr>/)[1]
    const keys = value => [...value.matchAll(/data-column-key="([^"]+)"/g)].map(match => match[1])
    assert.deepEqual(keys(row), keys(head))
    assert.equal(keys(row)[0], '__actions')
    assert.ok(row.includes('סימון Layout task כבוצעה'))
    assert.ok(row.includes('שם משימה'))
    if (projectId) assert.ok(row.includes('בחירת Layout task לסיכום פגישה'))
  }
})

test('task calendar includes due, start and follow-up days without UTC shifting', async () => {
  const { taskCalendarDates } = await server.ssrLoadModule('/src/lib/taskCalendar.ts')
  const dates = taskCalendarDates({ title: 'חשבון קבלן 1', startDate: '2026-10-12', dueDate: '2026-10-13', followUpDate: '2026-10-14T00:00:00+03:00' })
  assert.deepEqual(dates.map(item => item.date), ['2026-10-12', '2026-10-13', '2026-10-14'])
  assert.deepEqual(taskCalendarDates({}), [])
  assert.deepEqual(taskCalendarDates({ dueDate: '13.10', startDate: '' }), [])
  assert.equal(taskCalendarDates({ dueDate: '2026-10-13', followUpDate: '2026-10-13' }).filter(item => item.date === '2026-10-13').length, 2)
})

test('Foxit bridge accepts only signed files from the configured storage origin', async () => {
  const { default: pdf } = await import('../desktop/pdf.cjs')
  const origin = 'https://storage.supabase.co'
  const url = `${origin}/storage/v1/object/sign/crm-files/org/project/plan.pdf?token=test`
  assert.equal(pdf.validatePdfUrl(url, origin), url)
  for (const value of ['file:///C:/secret.pdf', 'https://evil.test/plan.pdf', `${origin}/rest/v1/memberships`, `${origin}/storage/v1/object/sign/crm-files/../../secrets`, 'http://storage.supabase.co/storage/v1/object/sign/crm-files/plan.pdf', `https://user:password@storage.supabase.co/storage/v1/object/sign/crm-files/plan.pdf`]) {
    assert.throws(() => pdf.validatePdfUrl(value, origin))
  }
})

test('calendar merge keeps private Google metadata for source filters and deduplicates equivalent timestamps', async () => {
  const { mergeCalendarEvents } = await server.ssrLoadModule('/src/components/CalendarFiles.tsx')
  const shared = [{ id: 'local', title: 'QA meeting', start: '2026-10-08T06:00:00.000Z', projectId: 'project', taskId: 'task', notes: 'Shared notes' }]
  const personal = [{ id: 'google-remote', title: 'QA meeting', start: '2026-10-08T09:00:00+03:00', googleEventId: 'remote', googleHtmlLink: 'https://calendar.google.com/private' }, { id: 'another', title: 'QA meeting', start: '2026-10-08T10:00:00+03:00', googleEventId: 'another' }]
  const merged = mergeCalendarEvents(shared, personal)
  assert.equal(merged.length, 2); assert.equal(merged[0].id, 'local')
  assert.equal(merged[0].projectId, 'project'); assert.equal(merged[0].notes, 'Shared notes')
  assert.equal(merged.filter(event => event.googleEventId).length, 2)
  assert.equal(merged[0].googleHtmlLink, personal[0].googleHtmlLink)
  assert.equal(shared[0].googleEventId, undefined)
  assert.deepEqual(mergeCalendarEvents(shared, []), shared)
  // A deliberate personal association has identity beyond a coincident title/time.
  const explicit={...personal[0],projectId:'another-project',googleProjectLinked:true}
  const distinct=mergeCalendarEvents(shared,[explicit])
  assert.equal(distinct.length,2);assert.equal(distinct[0].projectId,'project');assert.equal(distinct[1].projectId,'another-project')
  assert.equal(shared[0].projectId,'project')
  assert.equal(mergeCalendarEvents(shared,[{...explicit,projectId:undefined}]).length,2)
})

test('daily Google cache is private, expires after 24 hours and manual refresh bypasses it', async () => {
  const kv = new Map(); const env = { CONFIG: { get: async key => kv.get(key) || null, put: async (key, value) => kv.set(key, JSON.parse(value)) } }
  let calls = 0; const url = 'https://www.googleapis.com/drive/v3/files?q=folder'
  const execute = async () => Response.json({ version: ++calls })
  assert.equal((await (await cachedGoogleRead(env, 'a', url, execute)).json()).version, 1)
  assert.equal((await (await cachedGoogleRead(env, 'a', url, execute)).json()).version, 1)
  assert.equal((await (await cachedGoogleRead(env, 'b', url, execute)).json()).version, 2)
  assert.equal((await (await cachedGoogleRead(env, 'a', url, execute, true)).json()).version, 3)
  for (const [key, value] of kv) if (key.startsWith('google-read:a:')) value.updatedAt -= 86400001
  assert.equal((await (await cachedGoogleRead(env, 'a', url, execute)).json()).version, 4)
  kv.set('google-read-epoch:a', 'new-account')
  assert.equal((await (await cachedGoogleRead(env, 'a', url, execute)).json()).version, 5)
})

test('background sync refreshes stale registered feeds without issuing Google writes', async () => {
  const kv = new Map(); const env = { CONFIG: { get: async key => kv.get(key) || null, put: async (key, value) => kv.set(key, value.startsWith('{') ? JSON.parse(value) : value), list: async ({ prefix }) => ({ keys: [...kv.keys()].filter(key => key.startsWith(prefix)).map(name => ({ name })), list_complete: true }) } }
  const url = 'https://www.googleapis.com/drive/v3/files?q=protected-folder'
  await cachedGoogleRead(env, 'owner', url, async () => Response.json({ files: [] }))
  let reads = 0
  assert.equal((await refreshGoogleReads(env, async () => { reads++; return Response.json({ files: [] }) })).refreshed, 0)
  for (const [key, value] of kv) if (key.startsWith('google-read:')) value.updatedAt -= 86400001
  const result = await refreshGoogleReads(env, async (owner, target) => { assert.equal(owner, 'owner'); assert.equal(target, url); reads++; return Response.json({ files: [{ id: 'existing' }] }) })
  assert.equal(result.refreshed, 1); assert.equal(reads, 1)
  assert.deepEqual((await (await cachedGoogleRead(env, 'owner', url, () => { throw Error('must use fresh cache') })).json()).files, [{ id: 'existing' }])
})

test('Google sync retires legacy live-read registrations without provider calls and preserves active feed failures', async () => {
  for (const [status, path, retired] of [
    [404, '/gmail/v1/users/me/threads/removed', true],
    [200, '/gmail/v1/users/me/messages/existing', true],
    [200, '/calendar/v3/calendars/primary/events', true],
    [200, '/drive/v3/files/metadata-id', true],
    [401, '/drive/v3/files', false],
    [403, '/drive/v3/files', false],
    [429, '/drive/v3/files', false],
    [500, '/drive/v3/files', false],
    [404, '/drive/v3/files', false],
  ]) {
    const key = 'google-feed:owner:item'
    const kv = new Map([[key, { userId: 'owner', url: `https://www.googleapis.com${path}`, key: 'old-cache' }]])
    const env = { CONFIG: {
      get: async name => kv.get(name) || null,
      delete: async name => kv.delete(name),
      list: async () => ({ keys: [{ name: key }], list_complete: true }),
    } }
    let calls = 0
    const result = await refreshGoogleReads(env, async () => { calls++; return new Response('', { status }) }, { userId: 'owner', force: true })
    assert.equal(result.failed, retired ? 0 : 1)
    assert.equal(kv.has(key), !retired)
    assert.equal(result.refreshed, 0)
    assert.equal(calls, retired ? 0 : 1)
  }
})

test('automatic Drive uploads wait for the daily window, replace queued edits, and manual sync runs immediately', async () => {
  const kv = new Map(); const env = { CONFIG: { get: async key => kv.get(key) || null, put: async (key, value) => kv.set(key, value.startsWith('{') ? JSON.parse(value) : value), delete: async key => kv.delete(key), list: async ({ prefix }) => ({ keys: [...kv.keys()].filter(key => key.startsWith(prefix)).map(name => ({ name })), list_complete: true }) } }
  const body = { projectId: 'p', recordId: 'f', kind: 'file', file: { data: 'old' } }
  await queueDriveUpload(env, 'owner', body, 'owner@example.test')
  await queueDriveUpload(env, 'owner', { ...body, file: { data: 'latest' } }, 'owner@example.test')
  assert.equal([...kv.keys()].filter(key => key.startsWith('drive-pending:')).length, 1)
  let uploads = 0
  const execute = async job => { uploads++; assert.equal(job.userId, 'owner'); assert.equal(job.body.file.data, 'latest'); return { id: 'uploaded' } }
  assert.equal((await runDriveQueue(env, execute)).uploaded, 0)
  assert.equal(uploads, 0)
  assert.equal((await runDriveQueue(env, execute, { userId: 'owner', force: true })).uploaded, 1)
  assert.equal(uploads, 1)
  assert.equal([...kv.keys()].filter(key => key.startsWith('drive-pending:')).length, 0)
  await queueDriveUpload(env, 'owner', { ...body, file: { data: 'latest' } }, 'owner@example.test')
  for (const [key, value] of kv) if (key.startsWith('drive-pending:')) value.dueAt = Date.now() - 1
  assert.equal((await runDriveQueue(env, execute)).uploaded, 1)
  assert.equal(uploads, 2)
})


test('selected project tasks generate an editable, traceable report draft without mutating tasks', () => {
  const workspace = cloneWorkspace()
  workspace.projects = [{ id: 'project-a', name: 'פרויקט א', address: 'רחוב 10' }, { id: 'project-b', name: 'פרויקט ב', address: 'רחוב 20' }]
  workspace.categories = [{ id: 'electric', name: 'חשמל' }, { id: 'seal', name: 'איטום' }]
  workspace.team = [{ id: 'member', name: 'מפקחת בדיקה' }]
  workspace.tasks = [
    { id: 't1', projectId: 'project-a', categoryIds: ['electric'], title: 'לוח חשמל', description: 'יש לבדוק', dueDate: '2026-10-24', status: 'בטיפול', assigneeId: 'member' },
    { id: 't2', projectId: 'project-a', categoryIds: ['seal'], title: 'איטום גג', description: 'הסתיים', status: 'בוצע' },
    { id: 't3', projectId: 'project-b', categoryIds: ['electric'], title: 'לוח בפרויקט אחר', status: 'בטיפול' },
  ]
  const before = structuredClone(workspace.tasks)
  let n = 0
  const draft = createReportFromTasks(workspace, 'project-a', ['t1', 't1', 't2', 't3'], { title: 'דוח שבועי', templateId: 'report-table', date: '2026-10-19' }, prefix => `${prefix}-${++n}`)
  const items = draft.sections.flatMap(section => section.items)
  assert.equal(draft.projectId, 'project-a')
  assert.equal(draft.siteAddress, 'רחוב 10')
  assert.equal(draft.title, 'דוח שבועי')
  assert.equal(draft.inspectionDate, '2026-10-19')
  assert.deepEqual(items.map(item => item.sourceTaskId), ['t1', 't2'])
  assert.deepEqual(items.map(item => item.status), ['פתוח', 'בוצע'])
  assert.equal(items[0].responsible, 'מפקחת בדיקה')
  assert.match(items[0].description, /תאריך יעד: 2026-10-24/)
  assert.equal(draft.sections.find(section => section.title === 'חשמל').items.length, 1)
  assert.equal(draft.sections.find(section => section.title === 'איטום').items.length, 1)
  assert.deepEqual(workspace.tasks, before)
  assert.throws(() => createReportFromTasks(workspace, 'project-b', ['t1'], { title: 'Invalid' }), /יש לבחור משימות/)
})

test('project deletion preserves dependent business records and removes their project links', () => {
  const workspace = cloneWorkspace()
  workspace.projects = [{ id: 'p' }, { id: 'keep' }]
  for (const key of ['tasks', 'events', 'files', 'quotes', 'clientNotes', 'reports']) workspace[key] = [{ id: key, projectId: 'p' }]
  const next = deleteProject(workspace, 'p')
  assert.deepEqual(next.projects, [{ id: 'keep' }])
  for (const key of ['tasks', 'events', 'files', 'quotes', 'clientNotes', 'reports']) {
    assert.equal(next[key].length, 1)
    assert.notEqual(next[key][0].projectId, 'p')
  }
  assert.equal(workspace.tasks[0].projectId, 'p')
})

test('project deletion unassigns external tasks while retaining internal assignments and task content', () => {
  const workspace = cloneWorkspace()
  workspace.team = [{ id: 'external', role: 'צפייה', external: true }, { id: 'internal', role: 'מהנדס' }]
  workspace.tasks = [{ id: 'a', projectId: 'p', assigneeId: 'external', title: 'Preserved', status: 'בטיפול', description: 'Keep notes' }, { id: 'b', projectId: 'p', assigneeId: 'internal' }, { id: 'c', projectId: 'other', assigneeId: 'external' }]
  const next = deleteProject(workspace, 'p')
  assert.equal(next.tasks[0].assigneeId, undefined)
  assert.equal(next.tasks[0].title, 'Preserved'); assert.equal(next.tasks[0].description, 'Keep notes')
  assert.equal(next.tasks[1].assigneeId, 'internal'); assert.deepEqual(next.tasks[2], workspace.tasks[2])
})

test('contact deletion preserves projects and financial records without dangling client links', () => {
  const workspace = cloneWorkspace()
  workspace.contacts = [{ id: 'c' }, { id: 'keep' }]
  workspace.projects = [{ id: 'p', clientIds: ['c', 'keep'] }]
  workspace.deals = [{ id: 'd', contactId: 'c' }]
  workspace.quotes = [{ id: 'q', contactId: 'c' }]
  workspace.clientNotes = [{ id: 'n', contactId: 'c' }]
  const next = deleteContact(workspace, 'c')
  assert.deepEqual(next.projects[0].clientIds, ['keep'])
  assert.equal(next.quotes.length, 1)
  assert.equal(next.quotes[0].contactId, undefined)
  assert.equal(next.deals[0].contactId, undefined)
  assert.deepEqual(next.clientNotes, [])
})

test('contact deletion removes independent project contact links and preserves other associations', () => {
  const workspace = cloneWorkspace()
  workspace.contacts = [{ id: 'c' }, { id: 'keep' }]
  workspace.projects = [
    { id: 'contact-only', clientIds: ['keep'], contactIds: ['c', 'keep'] },
    { id: 'both', clientIds: ['c', 'keep'], contactIds: ['c'] },
    { id: 'untouched', clientIds: ['keep'], contactIds: ['keep'] },
  ]
  const next = deleteContact(workspace, 'c')
  assert.deepEqual(next.projects[0], { id: 'contact-only', clientIds: ['keep'], contactIds: ['keep'] })
  assert.deepEqual(next.projects[1], { id: 'both', clientIds: ['keep'], contactIds: [] })
  assert.equal(next.projects[2], workspace.projects[2])
  assert.deepEqual(workspace.projects[0].contactIds, ['c', 'keep'])
})

test('contact exports detect row-three headers, preserve extra columns and ignore date footers', async () => {
  const XLSX = await import('@e965/xlsx')
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([
    ['לקוחות'], ['עורכי דין קיימים'],
    ['Name', 'קשר', 'שם חברה', 'Phone', 'מייל', 'שם פרויקט', 'שם יזם', 'מייל'],
    ['עו״ד בדיקה', 'other@example.test', 'משרד', 505582838, 'test@example.test\u200f', 'פרויקט א', 'יזם', 'פעילות מייל'],
    ['שם בלבד'], ['2025-03-25'],
  ]), 'לקוחות')
  const rows = await readImportRows(XLSX.write(book, { type: 'array', bookType: 'xlsx' }), false, 'contacts')
  const contacts = mapContactImportRows(rows)
  assert.equal(contacts.length, 2)
  assert.equal(contacts[0].phone, '0505582838')
  assert.equal(contacts[0].email, 'test@example.test')
  assert.equal(contacts[0].role, 'עורך דין')
  assert.equal(contacts[0].additionalContact, 'other@example.test')
  assert.equal(contacts[0].projectReferences, 'פרויקט א')
  assert.equal(contacts[0].developer, 'יזם')
  assert.equal(contacts[0].importDetails['מייל_1'], 'פעילות מייל')
  assert.deepEqual(contacts[0].tags, ['עורכי דין'])
})

test('general contacts keep separate phone/mobile and all populated export fields', async () => {
  const csv = 'אנשי קשר\nאנשי קשר\nName,תפקיד,סוג חברה,חברה,טלפון,נייד,מייל,הערות,כתובת,לקוחות חברות,ניהול תיקי פרויקט\nבדיקה,מנהלת,יזם,חברה,36022210,522336110,mail@example.test,הערה,כתובת,חברה מקושרת,פרויקט נוסף'
  const [contact] = mapContactImportRows(await readImportRows(new TextEncoder().encode(csv).buffer, true, 'contacts'))
  assert.equal(contact.phone, '036022210')
  assert.equal(contact.mobile, '0522336110')
  assert.equal(contact.role, 'מנהלת')
  assert.equal(contact.companyType, 'יזם')
  assert.equal(contact.notes, 'הערה')
  assert.equal(contact.address, 'כתובת')
  assert.equal(contact.importDetails['לקוחות חברות'], 'חברה מקושרת')
  assert.equal(contact.importDetails['ניהול תיקי פרויקט'], 'פרויקט נוסף')
  assert.equal(mapContactImportRows([{ name: 'International', phone: '+44 123456789' }])[0].phone, '+44 123456789')
  await assert.rejects(readImportRows(new TextEncoder().encode('חברה,טלפון\nבדיקה,123').buffer, true, 'contacts'), /כותרות/)
})

test('reimport skips exact contact identities but keeps different people at a shared email', () => {
  const contact = { id: 'existing', name: 'אדם', company: 'משרד', email: 'shared@example.test', status: 'פעיל', tags: [], createdAt: '2026-01-01' }
  const other = { ...contact, id: 'other', name: 'אדם אחר' }
  const result = appendUniqueContacts([contact], [{ ...contact, id: 'new' }, other, { ...other, id: 'duplicate' }])
  assert.equal(result.added, 1)
  assert.equal(result.skipped, 2)
  assert.equal(result.contacts[0].id, 'existing')
  assert.equal(result.contacts[1].name, 'אדם אחר')
  assert.equal(appendUniqueContacts([contact], [{ ...contact, notes: 'פרטים נוספים' }]).added, 1)
})


test('import reads every data worksheet while ignoring unrelated cover pages', async () => {
  const XLSX = await import('@e965/xlsx')
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['הוראות'], ['נא לקרוא']]), 'cover')
  XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet([{ 'משימה': 'חשמל', 'תאריך סיום': '21/10/2026' }]), 'tasks one')
  XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet([{ 'משימה': 'איטום', 'תאריך סיום': '22/10/2026' }]), 'tasks two')
  XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet([{ 'שם': 'אדריכלית' }]), 'contacts')
  const buffer = XLSX.write(book, { type: 'array', bookType: 'xlsx' })
  const tasks = await readImportRows(buffer, false, 'tasks')
  const contacts = mapContactImportRows(await readImportRows(buffer, false, 'contacts'))
  assert.deepEqual(tasks.map(task => task['משימה']), ['חשמל', 'איטום'])
  assert.deepEqual(tasks.map(task => task['תאריך סיום']), ['2026-10-21', '2026-10-22'])
  assert.deepEqual(contacts.map(contact => contact.name), ['אדריכלית'])
})


test('task import project links never resolve ambiguous or missing names', () => {
  const projects = [{ id: 'p1', name: 'דרך הים' }, { id: 'p2', name: 'דרך הים' }, { id: 'p3', name: 'הנשיא 10' }]
  assert.equal(resolveTaskProjectReference(projects, 'p1'), 'p1')
  assert.equal(resolveTaskProjectReference(projects, 'הנשיא 10'), 'p3')
  assert.equal(resolveTaskProjectReference(projects, ''), undefined)
  assert.throws(() => resolveTaskProjectReference(projects, 'דרך הים'), /מספר פרויקטים/)
  assert.throws(() => resolveTaskProjectReference(projects, 'פרויקט חסר'), /לא נמצא פרויקט/)
})

test('reimporting tasks preserves existing records, ignores status edits and rejects within-file duplicates', () => {
  const original = { id: 'existing', projectId: 'p', title: 'איטום', description: 'בדיקת מרפסת', status: 'בוצע', priority: 'רגילה', dueDate: '2026-10-22', startDate: undefined, followUpDate: undefined, emailTo: undefined, custom: {}, order: 1, createdAt: '2026-10-01' }
  const duplicate = { ...original, id: 'imported', status: 'טרם התחיל', order: 2 }
  const changedDate = { ...duplicate, id: 'new', dueDate: '2026-10-23' }
  const preview = appendUniqueTasks([original], [duplicate, duplicate, changedDate])
  assert.equal(preview.added, 1)
  assert.equal(preview.skipped, 2)
  assert.equal(preview.tasks[0], original)
  assert.equal(preview.tasks[0].status, 'בוצע')
  assert.equal(preview.tasks[1].dueDate, '2026-10-23')
  assert.equal(appendUniqueTasks(preview.tasks, [changedDate]).added, 0)
})

test('UTF-8 Hebrew CSV without a BOM imports and normalizes Israeli dates', async () => {
  const buffer = new TextEncoder().encode('משימה,תאריך התחלה,תאריך סיום,מועד מעקב\nבדיקה,04/10/2026,2026-10-10,08.10.2026').buffer
  const [row] = await readImportRows(buffer, true)
  assert.equal(row['משימה'], 'בדיקה')
  assert.equal(row['תאריך התחלה'], '2026-10-04')
  assert.equal(row['תאריך סיום'], '2026-10-10')
  assert.equal(row['מועד מעקב'], '2026-10-08')
})

test('Excel date cells normalize to valid date inputs', async () => {
  const XLSX = await import('@e965/xlsx')
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet([{ משימה: 'בדיקה', 'תאריך סיום': new Date(2026, 9, 10) }]), 'QA')
  const [row] = await readImportRows(XLSX.write(book, { type: 'array', bookType: 'xlsx' }), false)
  assert.equal(row['תאריך סיום'], '2026-10-10')
})

test('invalid imported dates are rejected before workspace mutation', async () => {
  await assert.rejects(readImportRows(new TextEncoder().encode('משימה,תאריך סיום\nבדיקה,31/02/2026').buffer, true), /תאריך לא תקין/)
})

test('viewer cannot create or edit; hidden areas cannot retain write actions', () => {
  const permissions = normalizePermissions('viewer', { projects: { view: false, create: true, edit: true } })
  assert.equal(permissions.projects.create, false)
  const before = cloneWorkspace()
  const after = { ...before, contacts: [{ id: 'new', name: 'QA' }] }
  assert.match(workspaceMutationError(before, after, permissions, options), /הוספה/)
})

test('status-only permissions allow task and nested report statuses, reject text edits', () => {
  const permissions = normalizePermissions('viewer', { tasks: { status: true }, reports: { status: true } })
  const before = cloneWorkspace()
  before.tasks = [{ id: 'task', status: 'בטיפול', title: 'QA' }]
  before.reports = [{ id: 'report', sections: [{ id: 'section', items: [{ id: 'item', status: 'פתוח', description: 'QA' }] }] }]
  const after = structuredClone(before)
  after.tasks[0].status = 'בוצע'
  after.reports[0].sections[0].items[0].status = 'תקין'
  assert.equal(workspaceMutationError(before, after, permissions, options), null)
  after.tasks[0].title = 'Changed'
  assert.match(workspaceMutationError(before, after, permissions, options), /עריכה/)
})

test('edit permission does not permit deleting nested report entities', () => {
  const before = cloneWorkspace()
  before.reports = [{ id: 'report', sections: [{ id: 'section', items: [{ id: 'item', status: 'פתוח' }] }] }]
  const after = structuredClone(before)
  after.reports[0].sections[0].items = []
  const permissions = normalizePermissions('viewer', { reports: { edit: true } })
  assert.match(workspaceMutationError(before, after, permissions, options), /מחיקה/)
})

test('unavailable browser cache does not prevent a save', async () => {
  const previous = globalThis.localStorage
  globalThis.localStorage = { getItem() { return null }, setItem() { throw new Error('QuotaExceeded') } }
  try {
    backend.configureBackend({ configured: false, apiBase: '', supabaseUrl: '', supabaseAnonKey: '' })
    const result = await backend.saveOrganizationWorkspace('local', 'qa', cloneWorkspace(), 4)
    assert.equal(result.version, 5)
  } finally { if (previous) globalThis.localStorage = previous; else delete globalThis.localStorage }
})

test('plain-object authentication errors are translated into Hebrew', async (t) => {
  backend.configureBackend({ configured: true, apiBase: '', supabaseUrl: 'https://qa.supabase.co', supabaseAnonKey: 'qa-key' })
  t.mock.method(globalThis, 'fetch', async url => String(url).endsWith('/api/public-config')
    ? Response.json({ configured: true, apiBase: '', supabaseUrl: 'https://qa.supabase.co', supabaseAnonKey: 'qa-key' })
    : Response.json({ msg: 'Invalid login credentials', code: 'invalid_credentials' }, { status: 400 }))
  await assert.rejects(backend.signIn('qa@example.test', 'fake-password'), /המייל או הסיסמה שגויים/)
})

test('returned sign-out errors are surfaced instead of silently ignored', async (t) => {
  t.mock.method(backend.getBackend().auth, 'signOut', async () => ({ error: { message: 'Request failed' } }))
  await assert.rejects(backend.signOut(), /היציאה נכשלה/)
})

const config = { supabaseUrl: 'https://qa.supabase.co', supabaseAnonKey: 'qa-public-key', googleClientSecret: 'must-not-be-public', developerEmails: [] }
const env = { CONFIG: { get: async () => config } }
const request = (path, body, token = true) => new Request(`https://qa.example.test${path}`, {
  method: body ? 'POST' : 'GET', headers: { ...(path.includes('/drive/project-folder')?{'x-rameng-org':'org'}:{}), ...(token ? { authorization: 'Bearer qa-token' } : {}), 'content-type': 'application/json' },
  ...(body ? { body: JSON.stringify(body) } : {}),
})
const mockAuth = (t, role = 'viewer', permissions = null) => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url) => {
    calls.push(String(url))
    if (String(url).endsWith('/auth/v1/user')) return Response.json({ id: 'qa', email: 'qa@example.test', user_metadata: { role: 'developer' } })
    if (String(url).includes('/rest/v1/memberships')) return Response.json([{ role, permissions }])
    throw new Error('Unexpected outbound call')
  })
  t.mock.method(console, 'error', () => undefined)
  return calls
}

test('public config contains no secret credentials or developer email list', async () => {
  const result = await worker.fetch(request('/api/public-config', null, false), env)
  assert.equal(result.status, 200)
  const body = await result.json()
  assert.equal(body.googleClientSecret, undefined)
  assert.equal(body.developerEmails, undefined)
  assert.equal(body.supabaseAnonKey, 'qa-public-key')
})

test('private endpoints require authentication', async (t) => {
  mockAuth(t)
  for (const path of ['/api/admin/config', '/api/google/config', '/api/integrations/status', '/api/google/gmail/thread', '/api/google/drive/files']) {
    assert.equal((await worker.fetch(request(path, null, false), env)).status, 401, path)
  }
})

test('user-editable metadata cannot grant developer access', async (t) => {
  mockAuth(t)
  assert.equal((await worker.fetch(request('/api/admin/config'), env)).status, 403)
})

test('viewer cannot send email or create Google events', async (t) => {
  mockAuth(t)
  assert.equal((await worker.fetch(request('/api/google/gmail/send', { to: 'qa@example.test' }), env)).status, 403)
  assert.equal((await worker.fetch(request('/api/google/calendar/events', { summary: 'QA', start: '2026-10-04T09:00:00Z' }), env)).status, 403)
})

test('hidden calendar remains forbidden even with a stale custom create grant', async (t) => {
  mockAuth(t, 'admin', { calendar: { view: false, create: true } })
  assert.equal((await worker.fetch(request('/api/google/calendar/events', { summary: 'QA', start: '2026-10-04T09:00:00Z' }), env)).status, 403)
})

test('calendar API rejects malformed, equal and reversed end times before Google access', async (t) => {
  const calls = mockAuth(t, 'admin')
  for (const end of ['bad-date', '2026-10-04T09:00:00Z', '2026-10-04T08:00:00Z']) {
    const result = await worker.fetch(request('/api/google/calendar/events', { summary: 'QA', start: '2026-10-04T09:00:00Z', end }), env)
    assert.equal(result.status, 400)
    assert.match((await result.json()).error, /מועד הסיום/)
  }
  assert.equal(calls.some((url) => url.includes('googleapis.com')), false)
})

test('personal Gmail links are keyed by the authenticated owner, ignoring requested owner IDs', async (t) => {
  let currentUser = 'one'
  const kv = new Map([
    ['gmail-task-links:one', { task: { threadId: 'private-one', to: 'one@example.test' } }],
    ['gmail-task-links:two', { task: { threadId: 'private-two', to: 'two@example.test' } }],
  ])
  const privateEnv = { CONFIG: { get: async (key) => key === 'rameng:admin-config:v1' ? config : kv.get(key) || null } }
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (String(url).endsWith('/auth/v1/user')) return Response.json({ id: currentUser, email: `${currentUser}@example.test` })
    if (String(url).includes('/rest/v1/memberships')) return Response.json([{ role: 'admin', permissions: null }])
    throw new Error('Unexpected Google access')
  })
  const one = await worker.fetch(request('/api/google/gmail/links?userId=two'), privateEnv)
  assert.equal(one.headers.get('cache-control'), 'no-store')
  assert.equal((await one.json()).links.task.threadId, 'private-one')
  currentUser = 'two'
  assert.equal((await (await worker.fetch(request('/api/google/gmail/links?userId=one'), privateEnv)).json()).links.task.threadId, 'private-two')
})

test('read-only users cannot write personal Gmail links', async (t) => {
  mockAuth(t)
  const req = new Request('https://qa.example.test/api/google/gmail/links', { method: 'PUT', headers: { authorization: 'Bearer qa-token', 'content-type': 'application/json' }, body: JSON.stringify({ taskId: 'task', threadId: 'thread' }) })
  assert.equal((await worker.fetch(req, env)).status, 403)
})

test('linking an existing Drive folder validates and saves an owner-scoped reference without creating a folder', async (t) => {
  const writes = []
  const calls = []
  const privateEnv = { CONFIG: {
    get: async (key) => key === 'rameng:admin-config:v1' ? config : key === 'rameng:google-tokens:v2:qa' ? { access_token: 'fixture-token', expires_at: Date.now() + 3600000 } : null,
    put: async (key, value) => writes.push([key, JSON.parse(value)]),
  } }
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push([String(url), init?.method || 'GET'])
    if (String(url).endsWith('/auth/v1/user')) return Response.json({ id: 'qa', email: 'qa@example.test' })
    if (String(url).includes('/rest/v1/memberships')) return Response.json([{ role: 'admin', permissions: null }])
    if(String(url).endsWith('/rpc/get_workspace_state'))return Response.json([{data:{projects:[{id:'project'}],tasks:[]}}])
    if (String(url).includes('/drive/v3/files/existing-folder')) return Response.json({ id: 'existing-folder', mimeType: 'application/vnd.google-apps.folder', webViewLink: 'https://drive.google.com/drive/folders/existing-folder' })
    throw new Error('Unexpected outbound request')
  })
  const result = await worker.fetch(request('/api/google/drive/project-folder', { projectId: 'project', folderId: 'existing-folder', name: 'QA' }), privateEnv)
  assert.equal(result.status, 200)
  assert.equal((await result.json()).id, 'existing-folder')
  assert.equal(writes.find(([key]) => key === 'drive-project-folder:qa:project')?.[1].readOnly, true)
  assert.equal(writes.find(([key]) => key === 'drive-readonly-folder:qa:existing-folder')?.[1], true)
  assert.equal(calls.some(([url, method]) => url.includes('googleapis.com') && method !== 'GET'), false)
})

function googleFixture(t, handler, role = 'admin', ancestry = {}) {
  const kv = new Map([['rameng:admin-config:v1', config], ['rameng:google-tokens:v2:qa', { access_token: 'qa-google-token', expires_at: Date.now() + 3600000 }]])
  const privateEnv = { CONFIG: { get: async (key) => kv.get(key) || null, put: async (key, value) => { let parsed; try { parsed = JSON.parse(value) } catch { parsed = value }; kv.set(key, parsed) }, delete: async key => kv.delete(key) } }
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    if (String(url).endsWith('/auth/v1/user')) return Response.json({ id: 'qa', email: 'qa@example.test' })
    if (String(url).includes('/rest/v1/memberships')) return Response.json([{ role, permissions: null }])
    if(String(url).endsWith('/rpc/get_workspace_state'))return Response.json([{data:{projects:[{id:'project'}],tasks:[]}}])
    assert.equal(init.headers.authorization, 'Bearer qa-google-token')
    if (new URL(url).searchParams.get('fields') === 'id,parents,trashed,mimeType') { const id = decodeURIComponent(new URL(url).pathname.split('/').at(-1)); return Response.json({ id, mimeType:'application/vnd.google-apps.folder', parents: ancestry[id] || [] }) }
    return handler(new URL(url), init)
  })
  t.mock.method(console, 'error', () => undefined)
  return { privateEnv, kv }
}

for (const fail of [false,true]) test(`Drive unlink ${fail?'preserves its association when reservation removal fails':'clears only the caller project reservation without deleting Google files'}`,async t=>{
  const {privateEnv,kv}=googleFixture(t,async()=>{throw Error('Unlink must never contact Google')})
  privateEnv.SUPABASE_SECRET_KEY='qa-service-key'
  const priorFetch=globalThis.fetch,removed=[]
  t.mock.method(globalThis,'fetch',async(url,init={})=>{
    if(new URL(url).pathname==='/rest/v1/drive_folder_creations'){
      assert.equal(init.method,'DELETE');assert.equal(init.headers.get?.('authorization') || init.headers.authorization,'Bearer qa-service-key')
      assert.equal(new URL(url).searchParams.get('user_id'),'eq.qa');assert.equal(new URL(url).searchParams.get('project_id'),'eq.project')
      removed.push(String(url));return fail?Response.json({message:'controlled failure'},{status:503}):new Response(null,{status:204})
    }
    return priorFetch(url,init)
  })
  const association={id:'trashed-qa-folder'};kv.set('drive-project-folder:qa:project',association);kv.set('drive-project-folder:other:project',{id:'unrelated'})
  const response=await worker.fetch(new Request('https://qa.example.test/api/google/drive/project-folder?projectId=project',{method:'DELETE',headers:{authorization:'Bearer qa-token','x-rameng-org':'org'}}),privateEnv)
  assert.equal(response.status,fail?502:200);assert.equal(removed.length,1)
  assert.equal(kv.has('drive-project-folder:qa:project'),fail);assert.deepEqual(kv.get('drive-project-folder:other:project'),{id:'unrelated'})
  if(fail)assert.deepEqual(kv.get('drive-project-folder:qa:project'),association)
})

for(const [provider,status,category,file] of [[404,404,'drive_folder_unavailable',{}],[403,403,'drive_folder_forbidden',{}],[503,503,'provider_unavailable',{}],[200,409,'drive_not_folder',{id:'qa-folder',mimeType:'application/pdf'}],[200,409,'drive_folder_trashed',{id:'qa-folder',mimeType:'application/vnd.google-apps.folder',trashed:true}]])test(`Drive read categorizes ${category} while preserving the stored association`,async t=>{
  const {privateEnv,kv}=googleFixture(t,async()=>Response.json(file,{status:provider}))
  kv.set('drive-project-folder:qa:project',{id:'qa-folder'})
  const response=await worker.fetch(request('/api/google/drive/project-folder?projectId=project'),privateEnv)
  assert.equal(response.status,status);assert.equal((await response.json()).category,category);assert.deepEqual(kv.get('drive-project-folder:qa:project'),{id:'qa-folder'})
})

test('Google OAuth callback preserves its redirect when adding diagnostic headers and rejects replay', async t => {
  const kv=new Map([['rameng:admin-config:v1',config],['rameng:oauth-state:callback-fixture',{userId:'callback-user',email:'qa@example.test'}]])
  const privateEnv={CONFIG:{get:async key=>kv.get(key)||null,delete:async key=>kv.delete(key),put:async(key,value)=>{let parsed;try{parsed=JSON.parse(value)}catch{parsed=value}kv.set(key,parsed)}}}
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    if(String(url)==='https://oauth2.googleapis.com/token'){assert.equal(init.method,'POST');return Response.json({access_token:'synthetic-callback-token',refresh_token:'synthetic-refresh-token',expires_in:3600,scope:'synthetic'})}
    assert.equal(String(url),'https://gmail.googleapis.com/gmail/v1/users/me/profile');return Response.json({emailAddress:'qa@example.test'})
  })
  const callback=()=>new Request('https://qa.example.test/api/google/callback?state=callback-fixture&code=synthetic-code')
  const response=await worker.fetch(callback(),privateEnv)
  assert.equal(response.status,302)
  assert.equal(response.headers.get('location'),'https://qa.example.test/?google=connected#app?page=settings')
  assert.match(response.headers.get('x-request-id'),/^[a-f0-9-]{36}$/)
  assert.equal(kv.get('rameng:google-tokens:v2:callback-user').email,'qa@example.test')
  assert.equal((await worker.fetch(callback(),privateEnv)).status,400)
})

test('category normalization preserves sources, resolves equivalent roles and is idempotent', () => {
  const original = { role: '', companyType: 'יועצים', tags: [' יועצים ', 'יועצים', 'לקוחות', 'לקוחות'], importDetails: { source: 'Excel' } }
  const normalized = normalizeContactCategories(original)
  assert.equal(normalized.role, 'יועץ'); assert.equal(normalized.companyType, 'יועצים')
  assert.deepEqual(normalized.tags, ['לקוחות'])
  assert.deepEqual(JSON.parse(normalized.importDetails['סיווג מקורי לפני נרמול']), { role: '', companyType: 'יועצים', tags: original.tags })
  assert.deepEqual(normalizeContactCategories(normalized), normalized)
  assert.equal(normalizeContactCategories({role:'אדריכל',companyType:'אדריכלים',tags:[]}).companyType,'אדריכלים')
  assert.deepEqual(normalizeContactCategories({ role: 'מנהל', tags: ['יזמים'], companyType: '' }).tags, ['יזמים'])
})

function projectMailFixture(t, googleHandler, role = 'admin', failReference = false, ancestry = {}) {
  const kv = new Map([['rameng:admin-config:v1', config], ['rameng:google-tokens:v2:qa', { access_token: 'qa-google-token', email: 'qa@example.test', expires_at: Date.now() + 3600000 }]])
  const privateEnv = { CONFIG: {
    get: async key => kv.get(key) || null,
    put: async (key, value) => { if (failReference && key.startsWith('gmail-project-mail:')) throw Error('KV unavailable'); kv.set(key, value.startsWith('{') ? JSON.parse(value) : value) },
    delete: async key => kv.delete(key),
    list: async ({ prefix }) => ({ keys: [...kv.keys()].filter(key => key.startsWith(prefix)).map(name => ({ name })), list_complete: true }),
  } }
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    if (String(url).endsWith('/auth/v1/user')) return Response.json({ id: 'qa', email: 'qa@example.test' })
    if (String(url).includes('/rest/v1/memberships')) return Response.json([{ role, permissions: null }])
    if (String(url).endsWith('/rpc/get_workspace_state')) { assert.equal(init.headers.authorization, 'Bearer qa-token'); return Response.json([{ data: { projects: [{ id: 'project', categoryIds: ['architecture'] }], categories: [{ id: 'architecture', name: 'אדריכלות' }], tasks: [{ id: 'task', projectId: 'project' }, { id: 'other-task', projectId: 'other' }] } }]) }
    assert.equal(init.headers.authorization, 'Bearer qa-google-token')
    if (new URL(url).searchParams.get('fields') === 'id,parents,trashed,mimeType') { const id = decodeURIComponent(new URL(url).pathname.split('/').at(-1)); return Response.json({ id, mimeType:'application/vnd.google-apps.folder', parents: ancestry[id] || [] }) }
    return googleHandler(new URL(url), init)
  })
  t.mock.method(console, 'error', () => undefined)
  return { privateEnv, kv }
}

const projectLinkRequest = (body, method = 'PUT') => new Request('https://qa.example.test/api/google/gmail/project-links', { method, headers: { authorization: 'Bearer qa-token', 'content-type': 'application/json' }, body: JSON.stringify(body) })

test('Inbox lists actual incoming messages with recipient, unread state and pagination', async t => {
  const { privateEnv } = projectMailFixture(t, async url => {
    if (url.pathname.endsWith('/labels/INBOX')) return Response.json({messagesUnread:1})
    if (url.pathname.endsWith('/messages')) { assert.equal(url.searchParams.get('labelIds'), 'INBOX'); assert.equal(url.searchParams.get('pageToken'), 'next'); return Response.json({ messages: [{ id: 'incoming', threadId: 'thread' }], nextPageToken: 'more' }) }
    return Response.json({ id: 'incoming', threadId: 'thread', labelIds: ['INBOX', 'UNREAD'], internalDate: '1791277200000', payload: { headers: [{ name: 'From', value: 'contractor@example.test' }, { name: 'To', value: 'qa@example.test' }, { name: 'Subject', value: 'שלום' }] }, snippet: 'Preview' })
  })
  const result = await worker.fetch(request('/api/google/gmail/inbox?pageToken=next'), privateEnv)
  assert.equal(result.status, 200); const body = await result.json()
  assert.equal(body.nextPageToken, 'more'); assert.equal(body.messages[0].unread, true); assert.equal(body.messages[0].incoming, true)
  assert.equal(body.messages[0].to, 'qa@example.test'); assert.equal(body.messages[0].subject, 'שלום'); assert.ok(body.messages[0].date)
})

test('incoming thread can link to project without task or contact, then optional project task', async t => {
  const { privateEnv, kv } = projectMailFixture(t, async url => { assert.match(url.pathname, /threads\/thread$/); return Response.json({ messages: [{ threadId: 'thread', payload: { headers: [{ name: 'Subject', value: 'Incoming' }] } }] }) })
  const body = { orgId: 'org', projectId: 'project', threadId: 'thread' }
  assert.equal((await worker.fetch(projectLinkRequest(body), privateEnv)).status, 200)
  assert.equal(kv.get('gmail-project-mail:qa:thread').taskId, null); assert.equal(kv.get('gmail-project-mail:qa:thread').contactId, null)
  assert.equal((await worker.fetch(projectLinkRequest({ ...body, taskId: 'task' }), privateEnv)).status, 200)
  assert.equal(kv.get('gmail-project-mail:qa:thread').taskId, 'task')
  const links = await (await worker.fetch(request('/api/google/gmail/project-links'), privateEnv)).json()
  assert.equal(links.links.length, 1)
  assert.equal((await worker.fetch(projectLinkRequest(body, 'DELETE'), privateEnv)).status, 200)
  assert.equal(kv.has('gmail-project-mail:qa:thread'), false)
})

test('project links reject invalid project/task and readonly writes before Google access', async t => {
  const { privateEnv } = projectMailFixture(t, async () => { throw Error('Google must not be called') })
  assert.equal((await worker.fetch(projectLinkRequest({ orgId: 'org', projectId: 'missing', threadId: 'thread' }), privateEnv)).status, 403)
  assert.equal((await worker.fetch(projectLinkRequest({ orgId: 'org', projectId: 'project', taskId: 'other-task', threadId: 'thread' }), privateEnv)).status, 400)
})

test('sending to an unknown recipient saves project history independently of contacts or edit grants', async t => {
  const { privateEnv, kv } = projectMailFixture(t, async (url, init) => {
    assert.match(url.pathname, /messages\/send$/)
    const raw = Buffer.from(JSON.parse(init.body).raw, 'base64url').toString('utf8')
    assert.match(raw, /To: unknown@example.test/)
    return Response.json({ id: 'sent', threadId: 'thread' })
  })
  const result = await worker.fetch(request('/api/google/gmail/send', { orgId: 'org', projectId: 'project', categoryIds: ['architecture'], to: 'unknown@example.test', subject: 'Project', body: 'Hello' }), privateEnv)
  assert.equal(result.status, 200); assert.equal((await result.json()).associationSaved, true)
  const link = kv.get('gmail-project-mail:qa:thread'); assert.equal(link.projectId, 'project'); assert.equal(link.contactId, null); assert.equal(link.taskId, null); assert.equal(link.incoming, false); assert.deepEqual(link.categoryIds, ['architecture'])
})

test('provider send failures never save project success; reference failures preserve delivery success', async t => {
  const body = { orgId: 'org', projectId: 'project', to: 'unknown@example.test', subject: 'Project', body: 'Hello' }
  const first = projectMailFixture(t, async () => Response.json({ error: { message: 'Provider unavailable' } }, { status: 503 }))
  const failed = await worker.fetch(request('/api/google/gmail/send', body), first.privateEnv)
  assert.equal(failed.status, 503); assert.ok((await failed.json()).error); assert.equal(first.kv.has('gmail-project-mail:qa:thread'), false)
  const second = projectMailFixture(t, async () => Response.json({ id: 'sent', threadId: 'thread' }), 'admin', true)
  const delivered = await worker.fetch(request('/api/google/gmail/send', body), second.privateEnv)
  assert.equal(delivered.status, 200); assert.equal((await delivered.json()).associationSaved, false)
})

test('project references remain private to the mailbox and read-only users cannot assign them', async t => {
  const { privateEnv, kv } = projectMailFixture(t, async () => { throw Error('Unexpected Google request') }, 'viewer')
  kv.set('gmail-project-mail:other:thread', { mailbox: 'qa@example.test', threadId: 'thread' })
  kv.set('gmail-project-mail:qa:switched', { mailbox: 'previous@example.test', threadId: 'switched' })
  assert.deepEqual((await (await worker.fetch(request('/api/google/gmail/project-links'), privateEnv)).json()).links, [])
  assert.equal((await worker.fetch(projectLinkRequest({ orgId: 'org', projectId: 'project', threadId: 'thread' }), privateEnv)).status, 403)
})

test('outgoing Hebrew HTML has RTL layout and bounded responsive CID logos', () => {
  const content = mailContent('<p>שלום</p><img src="data:image/png;base64,aGVsbG8=">')
  assert.match(content.html, /dir="rtl"/); assert.match(content.html, /text-align:right/)
  assert.match(content.html, /width="180"/); assert.match(content.html, /max-width:100%;height:auto/); assert.match(content.html, /src="cid:/)
  assert.equal(content.inline.length, 1)
  assert.match(mailContent('<p>Hello</p>').html, /dir="ltr"/)
})

test('draft creation, restoration, update and send use the owner mailbox and preserve attachments and image size', async (t) => {
  const actions = []
  const { privateEnv, kv } = googleFixture(t, async (url, init) => {
    actions.push(`${init.method} ${url.pathname}`)
    const payload = JSON.parse(init.body)
    const raw = Buffer.from(payload.message.raw, 'base64url').toString('utf8')
    assert.match(raw, /multipart\/mixed/)
    const html = [...raw.matchAll(/Content-Type: text\/html[^]*?base64\r\n\r\n([A-Za-z0-9+/=\r\n]+)/g)][0]?.[1]
    assert.match(Buffer.from(html, 'base64').toString('utf8'), /width="200"/)
    return Response.json(url.pathname.endsWith('/send') ? { id: 'sent', threadId: 'thread' } : { id: 'owner-draft' })
  })
  const body = { key: 'project:p:new', to: 'client@example.test', subject: 'Draft', body: 'hello', html: '<p>hello</p><img src="data:image/png;base64,aGVsbG8=" width="200"><script>bad()</script>', attachments: [{ name: 'file.txt', type: 'text/plain', data: 'aGVsbG8=' }] }
  const put = () => new Request('https://crm.test/api/google/gmail/draft', { method: 'PUT', headers: { authorization: 'Bearer qa-token', 'content-type': 'application/json' }, body: JSON.stringify(body) })
  assert.equal((await worker.fetch(put(), privateEnv)).status, 200)
  const restored = await (await worker.fetch(request('/api/google/gmail/draft?key=project%3Ap%3Anew'), privateEnv)).json()
  assert.equal(restored.draft.draftId, 'owner-draft'); assert.equal(restored.draft.synced, true)
  assert.equal(restored.draft.attachments[0].data, 'aGVsbG8='); assert.doesNotMatch(restored.draft.html, /script|bad\(\)/)
  assert.equal((await worker.fetch(put(), privateEnv)).status, 200)
  assert.equal(actions.length, 1, 'unchanged synchronized draft must not be rewritten in Gmail')
  body.subject = 'Draft updated'
  assert.equal((await worker.fetch(put(), privateEnv)).status, 200)
  assert.equal((await worker.fetch(request('/api/google/gmail/send', { ...body, draftKey: body.key }), privateEnv)).status, 200)
  assert.deepEqual(actions, ['POST /gmail/v1/users/me/drafts', 'PUT /gmail/v1/users/me/drafts/owner-draft', 'POST /gmail/v1/users/me/drafts/send'])
  assert.equal((await (await worker.fetch(request('/api/google/gmail/draft?key=project%3Ap%3Anew'), privateEnv)).json()).draft, null)
  assert.ok([...kv.keys()].some(key => key.startsWith('mail-draft:qa:')))
  assert.ok(![...kv.keys()].some(key => key.includes('client@example.test')))
})

test('draft survives a Gmail outage and accepts incomplete recipients without header injection', async (t) => {
  const { privateEnv } = googleFixture(t, async () => Response.json({ error: { message: 'Unavailable' } }, { status: 503 }))
  const body = { key: 'new', to: 'partial-address', subject: '', body: '', html: '<p>unfinished</p>', attachments: [] }
  const put = new Request('https://crm.test/api/google/gmail/draft', { method: 'PUT', headers: { authorization: 'Bearer qa-token', 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const saved = await (await worker.fetch(put, privateEnv)).json()
  assert.equal(saved.draft.synced, false)
  const restored = await (await worker.fetch(request('/api/google/gmail/draft?key=new'), privateEnv)).json()
  assert.equal(restored.draft.to, 'partial-address'); assert.equal(restored.draft.html, '<p>unfinished</p>')
})

test('retrying an unchanged draft through a Gmail outage does not consume more KV writes', async t => {
  const { privateEnv } = googleFixture(t, async () => Response.json({}, { status: 503 }))
  const original = privateEnv.CONFIG.put
  let draftWrites = 0
  privateEnv.CONFIG.put = async (key, value, options) => { if (key.startsWith('mail-draft:')) draftWrites++; return original(key, value, options) }
  const body = { key: 'quota-regression', to: 'partial-address', body: 'recoverable draft', html: '<p>recoverable draft</p>', attachments: [] }
  const put = () => new Request('https://crm.test/api/google/gmail/draft', { method: 'PUT', headers: { authorization: 'Bearer qa-token', 'content-type': 'application/json' }, body: JSON.stringify(body) })
  for (let i = 0; i < 25; i++) assert.equal((await worker.fetch(put(), privateEnv)).status, 200)
  assert.equal(draftWrites, 1)
  body.body = 'new edit'
  assert.equal((await worker.fetch(put(), privateEnv)).status, 200)
  assert.equal(draftWrites, 2, 'new edits must be durably saved')
})

test('queued drafts and mail cannot cross accounts after a user switch', async (t) => {
  const { privateEnv } = googleFixture(t, async () => { throw Error('Google must not be contacted') })
  const body = { key: 'private', ownerId: 'different-user', to: 'client@example.test', subject: 'Private', body: 'private', html: '<p>private</p>', attachments: [] }
  const put = new Request('https://crm.test/api/google/gmail/draft', { method: 'PUT', headers: { authorization: 'Bearer qa-token', 'content-type': 'application/json' }, body: JSON.stringify(body) })
  assert.equal((await worker.fetch(put, privateEnv)).status, 409)
  assert.equal((await worker.fetch(request('/api/google/gmail/send', body), privateEnv)).status, 409)
})

test('background Drive queue rechecks protected folders before a scheduled upload', async (t) => {
  const { privateEnv, kv } = googleFixture(t, async () => { throw Error('Protected folder must not be mutated') })
  kv.get('rameng:google-tokens:v2:qa').email = 'qa@example.test'
  kv.set('drive-project-folder:qa:project', { id: 'folder', readOnly: false })
  privateEnv.CONFIG.put = async (key, value) => kv.set(key, value.startsWith('{') ? JSON.parse(value) : value)
  privateEnv.CONFIG.delete = async key => kv.delete(key)
  privateEnv.CONFIG.list = async ({ prefix }) => ({ keys: [...kv.keys()].filter(key => key.startsWith(prefix)).map(name => ({ name })), list_complete: true })
  const result = await worker.fetch(request('/api/google/drive/upload', { projectId: 'project', recordId: 'record', automatic: true, file: { name: 'file.txt', type: 'text/plain', data: 'aGVsbG8=' } }), privateEnv)
  assert.equal((await result.json()).queued, true)
  kv.set('drive-protected-folder:folder', true)
  for (const [key, value] of kv) if (key.startsWith('drive-pending:')) value.dueAt = Date.now() - 1
  let completed
  await worker.scheduled({}, privateEnv, { waitUntil: promise => { completed = promise } })
  await completed
  assert.equal([...kv.keys()].filter(key => key.startsWith('drive-pending:')).length, 0)
})

test('a rejected access token refreshes and retries silently with the stored refresh token', async (t) => {
  const kv = new Map([['rameng:admin-config:v1', config], ['rameng:google-tokens:v2:qa', { access_token: 'old', refresh_token: 'persistent', expires_at: Date.now() + 3600000 }]])
  const env = { CONFIG: { get: async key => kv.get(key) || null, put: async (key, value) => kv.set(key, JSON.parse(value)) } }
  let refreshes = 0; let reads = 0
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    if (String(url).endsWith('/auth/v1/user')) return Response.json({ id: 'qa', email: 'qa@example.test' })
    if (String(url).includes('/rest/v1/memberships')) return Response.json([{ role: 'admin', permissions: null }])
    if (String(url) === 'https://oauth2.googleapis.com/token') { refreshes++; assert.equal(init.body.get('refresh_token'), 'persistent'); return Response.json({ access_token: 'new', expires_in: 3600 }) }
    reads++
    return init.headers.authorization === 'Bearer old' ? Response.json({}, { status: 401 }) : Response.json({ messages: [] })
  })
  assert.equal((await worker.fetch(request('/api/google/gmail/thread?threadId=thread'), env)).status, 200)
  assert.equal(refreshes, 1); assert.equal(reads, 2)
  assert.equal(kv.get('rameng:google-tokens:v2:qa').refresh_token, 'persistent')
})

test('Gmail sends multipart attachments with Hebrew filenames and exact binary bytes', async (t) => {
  let raw = ''
  const { privateEnv } = googleFixture(t, async (url, init) => {
    assert.equal(url.pathname, '/gmail/v1/users/me/messages/send')
    const payload = JSON.parse(init.body); raw = Buffer.from(payload.raw, 'base64url').toString('utf8')
    return Response.json({ id: 'sent', threadId: 'thread' })
  })
  const binary = Buffer.from([0, 255, 128, 10, 13])
  const response = await worker.fetch(request('/api/google/gmail/send', { to: 'client@example.test', subject: 'נושא', body: 'תוכן', attachments: [{ name: 'תכנית.pdf', type: 'application/pdf', data: binary.toString('base64') }] }), privateEnv)
  assert.equal(response.status, 200)
  assert.match(raw, /Content-Type: multipart\/mixed/)
  assert.ok(raw.includes("filename*=UTF-8''" + encodeURIComponent('תכנית.pdf')))
  assert.ok(raw.includes(binary.toString('base64')))
  assert.ok(raw.includes(Buffer.from('תוכן').toString('base64')))
})

test('Gmail rejects recipient header injection and malformed attachments before contacting Google', async (t) => {
  mockAuth(t, 'admin')
  for (const payload of [{ to: 'a@example.test\r\nBcc: other@example.test' }, { attachments: [{ name: 'x', type: 'text/plain', data: '%%%' }] }]) {
    const response = await worker.fetch(request('/api/google/gmail/send', { to: 'a@example.test', subject: 'QA', body: 'QA', ...payload }), env)
    assert.equal(response.status, 400)
  }
})

test('client Gmail sync uses exact address query, follows mailbox pagination and authenticates its owner', async (t) => {
  const { privateEnv } = googleFixture(t, async (url) => {
    if (url.pathname.endsWith('/threads')) { assert.equal(url.searchParams.get('q'), '{from:client@example.test to:client@example.test}'); assert.equal(url.searchParams.get('pageToken'), 'next'); return Response.json({ threads: [{ id: 'thread' }], nextPageToken: 'more' }) }
    return Response.json({ messages: [{ internalDate: '1791187200000', payload: { headers: [{ name: 'Subject', value: 'hello' }] }, snippet: 'private' }] })
  })
  const result = await worker.fetch(request('/api/google/gmail/contacts?emails=client%40example.test&pageToken=next&userId=other'), privateEnv)
  assert.equal(result.status, 200); assert.equal(result.headers.get('cache-control'), 'no-store')
  const body = await result.json(); assert.equal(body.nextPageToken, 'more'); assert.equal(body.threads[0].subject, 'hello')
})

test('client calendar matches attendees/organizer exactly across Google pages and excludes unrelated events', async (t) => {
  const { privateEnv } = googleFixture(t, async (url) => {
    if (url.pathname.endsWith('/calendarList')) return Response.json({ items: [{ id: 'primary', primary: true }] })
    if (!url.searchParams.get('pageToken')) return Response.json({ items: [{ id: 'unrelated', attendees: [{ email: 'notclient@example.test' }] }, { id: 'related', attendees: [{ email: 'CLIENT@example.test' }], start: { date: '2026-10-05' } }], nextPageToken: 'next' })
    return Response.json({ items: [{ id: 'organizer', organizer: { email: 'client@example.test' }, start: { dateTime: '2026-10-06T09:00:00Z' } }] })
  })
  const result = await worker.fetch(request('/api/google/calendar/contacts?emails=client%40example.test'), privateEnv)
  assert.equal(result.status, 200); assert.deepEqual((await result.json()).items.map((item) => item.id), ['primary:organizer', 'primary:related'])
})

test('Drive upload uses personal project folder, preserves file bytes and avoids a duplicate unchanged upload', async (t) => {
  let uploads = 0
  const { privateEnv, kv } = googleFixture(t, async (url, init) => {
    if (url.hostname === 'www.googleapis.com' && url.pathname === '/drive/v3/files') return Response.json({ files: [] })
    if (url.pathname === '/drive/v3/files/drive-file') return Response.json({ id: 'drive-file', parents: ['private-folder'] })
    assert.equal(init.method, 'POST'); assert.equal(url.searchParams.get('supportsAllDrives'), 'true')
    const body = await init.body.text(); assert.ok(body.includes('private-folder')); assert.ok(body.includes('file-content'))
    uploads++; return Response.json({ id: 'drive-file', webViewLink: 'https://drive.google.com/file/d/drive-file/view' })
  })
  kv.set('drive-project-folder:qa:project', { id: 'private-folder' })
  kv.set('drive-project-folder:other:project', { id: 'someone-elses-folder' })
  kv.set('drive-pending:qa:project:file:record', { version: 'queued-old-edit' })
  privateEnv.CONFIG.delete = async key => kv.delete(key)
  const payload = { projectId: 'project', recordId: 'record', kind: 'file', file: { name: 'QA.txt', type: 'text/plain', data: Buffer.from('file-content').toString('base64') } }
  assert.equal((await worker.fetch(request('/api/google/drive/upload', payload), privateEnv)).status, 200)
  assert.equal((await (await worker.fetch(request('/api/google/drive/upload', payload), privateEnv)).json()).unchanged, true)
  assert.equal(uploads, 1)
  assert.equal(kv.has('drive-pending:qa:project:file:record'), false)
})

test('Drive report update replaces an existing CRM export instead of creating duplicates; automatic settings are respected', async (t) => {
  let updates = 0
  const { privateEnv, kv } = googleFixture(t, async (url, init) => {
    if (url.pathname === '/drive/v3/files') return Response.json({ files: [{ id: 'existing-report' }] })
    assert.equal(url.pathname, '/upload/drive/v3/files/existing-report'); assert.equal(init.method, 'PATCH'); updates++
    return Response.json({ id: 'existing-report' })
  })
  kv.set('drive-project-folder:qa:project', { id: 'private-folder' })
  const payload = { projectId: 'project', recordId: 'report', kind: 'report', file: { name: 'report.html', type: 'text/html', data: Buffer.from('<h1>report</h1>').toString('base64') } }
  assert.equal((await worker.fetch(request('/api/google/drive/upload', payload), privateEnv)).status, 200)
  kv.set('drive-settings:qa', { autoFiles: true, autoReports: false })
  assert.equal((await (await worker.fetch(request('/api/google/drive/upload', payload), privateEnv)).json()).reason, 'disabled'); assert.equal(updates, 1)
})

test('read-only accounts cannot upload Drive files or obtain a Google Picker token', async (t) => {
  mockAuth(t)
  assert.equal((await worker.fetch(request('/api/google/drive/upload', { projectId: 'p' }), env)).status, 403)
  assert.equal((await worker.fetch(request('/api/google/drive/picker'), env)).status, 403)
})

test('Gmail replies validate the thread in the caller mailbox and include RFC reply headers', async (t) => {
  let sent = ''
  const { privateEnv } = googleFixture(t, async (url, init) => {
    if (url.pathname.endsWith('/threads/thread')) return Response.json({ messages: [{ labelIds: ['SENT'], payload: { headers: [{ name: 'Message-ID', value: '<original@example.test>' }, { name: 'References', value: '<older@example.test>' }] } }, { labelIds: ['DRAFT'], payload: { headers: [{ name: 'Message-ID', value: '<unsent-draft@example.test>' }] } }] })
    sent = Buffer.from(JSON.parse(init.body).raw, 'base64url').toString('utf8')
    return Response.json({ id: 'sent', threadId: 'thread' })
  })
  const response = await worker.fetch(request('/api/google/gmail/send', { to: 'client@example.test', subject: 'QA', body: 'QA reply', threadId: 'thread' }), privateEnv)
  assert.equal(response.status, 200); assert.match(sent, /In-Reply-To: <original@example.test>/); assert.match(sent, /References: <older@example.test> <original@example.test>/); assert.doesNotMatch(sent, /unsent-draft@example.test/)
})

test('client calendar combines visible calendars and deduplicates the same meeting across calendars', async (t) => {
  const { privateEnv } = googleFixture(t, async (url) => {
    if (url.pathname.endsWith('/calendarList')) return Response.json({ items: [{ id: 'primary', primary: true }, { id: 'team', selected: true }, { id: 'hidden', selected: false }] })
    assert.ok(!url.pathname.includes('/hidden/'))
    return Response.json({ items: [{ id: url.pathname.includes('/team/') ? 'copy' : 'meeting', iCalUID: 'meeting-uid', attendees: [{ email: 'client@example.test' }], start: { date: '2026-10-05' } }, ...(url.pathname.includes('/team/') ? [{ id: 'team-only', organizer: { email: 'client@example.test' }, start: { date: '2026-10-06' } }] : [])] })
  })
  const response = await worker.fetch(request('/api/google/calendar/contacts?emails=client%40example.test'), privateEnv)
  assert.equal(response.status, 200); assert.deepEqual((await response.json()).items.map((event) => event.id), ['team:team-only', 'primary:meeting'])
})

test('Drive folder connection rejects a read-only folder before saving the association', async (t) => {
  const { privateEnv, kv } = googleFixture(t, async () => Response.json({ id: 'folder', mimeType: 'application/vnd.google-apps.folder', capabilities: { canAddChildren: false } }))
  const response = await worker.fetch(request('/api/google/drive/project-folder', { projectId: 'project', folderId: 'folder', readOnly: false }), privateEnv)
  assert.equal(response.status, 403); assert.equal(kv.has('drive-project-folder:qa:project'), false)
})

test('reading an attachment-only email does not render binary data as the message body', async (t) => {
  const { privateEnv } = googleFixture(t, async () => Response.json({ messages: [{ id: 'attachment-only', payload: { mimeType: 'application/pdf', filename: 'document.pdf', body: { data: Buffer.from('%PDF-binary').toString('base64url') } }, snippet: 'document' }] }))
  const response = await worker.fetch(request('/api/google/gmail/thread?threadId=thread'), privateEnv)
  assert.equal(response.status, 200); assert.equal((await response.json()).messages[0].body, '')
})

// The production email policy must retain ordinary rich content while removing SVG animation and unsafe URLs.
test('mail HTML blocks SVG and animation attributes while retaining safe formatted links', () => {
  const {html}=mailContent('<p><strong>Safe text</strong> <a href="https://example.test">link</a></p><svg><animate attributeName="xlink:href:x" values="javascript:QA"/></svg><a href="javascript:QA">unsafe</a>')
  assert.match(html, /<strong>Safe text<\/strong>/)
  assert.match(html, /href="https:\/\/example\.test"/)
  assert.doesNotMatch(html, /<svg|<animate|attributeName|xlink:href|javascript:/i)
})

test('Gmail rich messages include plain fallback, sanitized HTML and CID inline images', async (t) => {
  let raw = ''
  const { privateEnv } = googleFixture(t, async (_url, init) => { raw = Buffer.from(JSON.parse(init.body).raw, 'base64url').toString('utf8'); return Response.json({ id: 'sent', threadId: 'thread' }) })
  const response = await worker.fetch(request('/api/google/gmail/send', { to: 'client@example.test', subject: 'Rich', body: 'Hello', html: '<p><b>Hello</b> <a href="https://example.test">link</a><img src="data:image/png;base64,AQIDBA==" onerror="alert(1)"></p><script>alert(1)</script>' }), privateEnv)
  assert.equal(response.status, 200)
  assert.match(raw, /multipart\/alternative/); assert.match(raw, /multipart\/related/)
  assert.match(raw, /Content-ID: <[^>]+@rameng>/); assert.match(raw, /AQIDBA==/)
  const html = Buffer.from(raw.match(/Content-Type: text\/html; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+)\r\n--/)[1], 'base64').toString('utf8')
  assert.match(html, /<b>Hello<\/b>/); assert.match(html, /href="https:\/\/example.test"/); assert.match(html, /src="cid:/)
  assert.doesNotMatch(html, /script|onerror|data:image/)
})

test('signature storage is owner scoped and sanitizes scripts and malicious links', async (t) => {
  const { privateEnv, kv } = googleFixture(t, async () => { throw Error('No Google request needed') })
  const response = await worker.fetch(new Request('https://qa.example.test/api/profile/signature', { method: 'PUT', headers: { authorization: 'Bearer qa-token', 'content-type': 'application/json' }, body: JSON.stringify({ html: '<p>Personal</p><a href="javascript:alert(1)">link</a><script>bad()</script>', enabled: true, userId: 'someone-else' }) }), privateEnv)
  assert.equal(response.status, 200); const saved = await response.json()
  assert.match(saved.html, /Personal/); assert.doesNotMatch(saved.html, /script|javascript|bad/)
  assert.deepEqual(kv.get('mail-signature:qa'), saved); assert.equal(kv.has('mail-signature:someone-else'), false)
})

test('Drive listing returns pagination and is strictly read only', async (t) => {
  const { privateEnv, kv } = googleFixture(t, async (url, init) => { assert.equal(init.method || 'GET', 'GET'); assert.equal(url.searchParams.get('pageToken'), 'page-two'); assert.match(url.searchParams.get('fields'), /nextPageToken/); return Response.json({ files: [{ id: 'folder', name: 'Existing', mimeType: 'application/vnd.google-apps.folder' }], nextPageToken: 'page-three' }) })
  kv.get('rameng:google-tokens:v2:qa').scope = 'https://www.googleapis.com/auth/drive.metadata.readonly'
  const response = await worker.fetch(request('/api/google/drive/files?folderId=folder&pageToken=page-two'), privateEnv)
  assert.equal(response.status, 200); const data = await response.json(); assert.equal(data.completeAccess, true); assert.equal(data.nextPageToken, 'page-three'); assert.equal(data.files[0].name, 'Existing')
})

test('protected existing Drive folder blocks manual and automatic uploads without Google mutations', async (t) => {
  const { privateEnv, kv } = googleFixture(t, async (url,init) => { assert.ok(!init.method || init.method==='GET','protected folder must never receive a mutation');assert.equal(url.searchParams.get('fields'),'id,name,mimeType,trashed,webViewLink,capabilities(canAddChildren)');return Response.json({id:'protected-existing-folder',name:'Renamed protected folder',mimeType:'application/vnd.google-apps.folder'}) })
  kv.set('drive-project-folder:qa:project', { id: 'protected-existing-folder' })
  kv.set('drive-protected-folder:protected-existing-folder', true)
  for (const automatic of [true, false]) {
    const response = await worker.fetch(request('/api/google/drive/upload', { projectId: 'project', recordId: 'record', automatic, file: { name: 'test', type: 'text/plain', data: 'AQID' } }), privateEnv)
    assert.equal(response.status, 200); assert.equal((await response.json()).reason, 'read-only-folder')
  }
  const data = await (await worker.fetch(request('/api/google/drive/project-folder?projectId=project'), privateEnv)).json()
  assert.equal(data.folder.readOnly, true)
})

test('inline Gmail image loading stays in the authenticated mailbox and excludes executable image formats', async (t) => {
  const { privateEnv } = googleFixture(t, async (url) => {
    assert.match(url.pathname, /\/users\/me\/messages\/message/)
    if (url.pathname.endsWith('/attachments/image')) return Response.json({ data: 'AQIDBA==' })
    return Response.json({ payload: { mimeType: 'multipart/related', parts: [
      { mimeType: 'image/png', headers: [{ name: 'Content-ID', value: '<logo>' }], body: { size: 4, attachmentId: 'image' } },
      { mimeType: 'image/svg+xml', headers: [{ name: 'Content-ID', value: '<script>' }], body: { size: 4, attachmentId: 'never-fetch' } },
    ] } })
  })
  const response = await worker.fetch(request('/api/google/gmail/images?messageId=message&userId=other'), privateEnv)
  assert.equal(response.status, 200); assert.deepEqual((await response.json()).images, { logo: 'data:image/png;base64,AQIDBA==' })
})

test('reading a Gmail thread updates provider labels and returns the real inbox counter', async t => {
  const writes = []
  const { privateEnv, kv } = projectMailFixture(t, async (url, init) => {
    if (url.pathname.endsWith('/labels/INBOX')) return Response.json({ messagesUnread: 17 })
    assert.equal(url.pathname, '/gmail/v1/users/me/threads/thread/modify')
    assert.equal(init.method, 'POST'); assert.equal(init.headers['content-type'], 'application/json')
    writes.push(JSON.parse(init.body)); return Response.json({ id: 'thread' })
  })
  const result = await worker.fetch(request('/api/google/gmail/read', { threadId: 'thread', userId: 'someone-else' }), privateEnv)
  assert.equal(result.status, 200); assert.deepEqual(await result.json(), { ok: true, unreadCount: 17 })
  assert.deepEqual(writes, [{ removeLabelIds: ['UNREAD'] }]); assert.ok(kv.has('google-read-epoch:qa')); assert.equal(kv.has('google-read-epoch:someone-else'), false)
})

test('Gmail read failures do not invalidate the cache or claim success', async t => {
  const { privateEnv, kv } = projectMailFixture(t, async () => Response.json({ error: { message: 'Denied' } }, { status: 403 }))
  assert.equal((await worker.fetch(request('/api/google/gmail/read', { threadId: 'thread' }), privateEnv)).status, 403)
  assert.equal(kv.has('google-read-epoch:qa'), false)
  assert.equal((await worker.fetch(request('/api/google/gmail/read', { threadId: '../another-user' }), privateEnv)).status, 400)
})

test('mark unread adds the Gmail label in the caller mailbox and persists linked state', async t => {
  const { privateEnv, kv } = projectMailFixture(t, async (url, init) => {
    if (url.pathname.endsWith('/labels/INBOX')) return Response.json({ messagesUnread: 18 })
    assert.equal(url.pathname, '/gmail/v1/users/me/threads/thread/modify')
    assert.deepEqual(JSON.parse(init.body), { addLabelIds: ['UNREAD'] })
    return Response.json({ id: 'thread' })
  })
  kv.set('gmail-project-mail:qa:thread', { threadId: 'thread', unread: false })
  const result = await worker.fetch(request('/api/google/gmail/unread', { threadId: 'thread', userId: 'other' }), privateEnv)
  assert.equal(result.status, 200)
  assert.equal(kv.get('gmail-project-mail:qa:thread').unread, true)
  assert.equal(kv.has('google-read-epoch:other'), false)
})

test('incoming attachment metadata and download use only provider-verified MIME parts', async t => {
  const attachment = { partId: '1.2', filename: 'תוכנית.pdf', mimeType: 'application/pdf', body: { size: 4, attachmentId: 'provider-id' } }
  const { privateEnv } = projectMailFixture(t, async url => {
    if (url.pathname.endsWith('/attachments/provider-id')) return Response.json({ data: 'dGVzdA' })
    if (url.pathname.includes('/messages/message')) return Response.json({ payload: { parts: [attachment] } })
    return Response.json({ messages: [{ id: 'message', payload: { parts: [attachment], headers: [{ name: 'Cc', value: 'copy@example.test' }] } }] })
  })
  const thread = await worker.fetch(request('/api/google/gmail/thread?threadId=thread'), privateEnv)
  const message = (await thread.json()).messages[0]
  assert.equal(message.cc, 'copy@example.test')
  assert.equal(message.attachments[0].name, 'תוכנית.pdf')
  const result = await worker.fetch(request('/api/google/gmail/attachment?messageId=message&partId=1.2&attachmentId=forged&userId=other'), privateEnv)
  assert.equal(result.status, 200)
  assert.deepEqual(await result.json(), { name: 'תוכנית.pdf', type: 'application/pdf', data: 'dGVzdA' })
  assert.equal((await worker.fetch(request('/api/google/gmail/attachment?messageId=message&partId=9'), privateEnv)).status, 404)
  assert.equal((await worker.fetch(request('/api/google/gmail/attachment?messageId=../other&partId=1'), privateEnv)).status, 400)
})

test('plan revisions preserve metadata and file data; upload validation rejects unsupported or oversized files', async () => {
  const { updatePlan, validateProjectUpload } = await server.ssrLoadModule('/src/lib/planRevision.ts')
  const file = { id: 'file', name: 'תוכנית.pdf', url: 'private', version: 1, uploadedAt: '2026-10-13', planStatus: 'טיוטה', revisionNotes: 'old' }
  const next = updatePlan(file, { planRevision: 'A-02', revisionNotes: 'new', planStatus: 'לביצוע' }, 'actor', '2026-11-08T00:00:00Z')
  assert.equal(file.planStatus, 'טיוטה'); assert.equal(next.updatedBy, 'actor'); assert.equal(next.url, file.url)
  assert.equal(next.planHistory[0].revisionNotes, 'old')
  assert.equal(updatePlan(next, { planStatus: 'לביצוע' }, 'actor', 'later'), next)
  validateProjectUpload({ name: 'תוכנית.dwg', size: 10 })
  assert.throws(() => validateProjectUpload({ name: 'test.exe', size: 10 }))
  assert.throws(() => validateProjectUpload({ name: 'test.pdf', size: 51 * 1024 * 1024 }))
  assert.throws(() => validateProjectUpload({ name: 'test.pdf', size: 0 }))
})

for (const outcome of ['create', 'move', 'outside', 'read-only', 'cycle', 'external']) test(`nested folder mutations enforce project boundaries: ${outcome}`, async t => {
  const writes = []
  const ancestry = { target: ['root'], source: ['root'], descendant: ['source'], unrelated: [] }
  const { privateEnv, kv } = projectMailFixture(t, async (url, init) => {
    const id = url.pathname.split('/').at(-1)
    if ((init.method || 'GET') === 'GET') return Response.json({ id, parents: ancestry[id] || [], mimeType: 'application/vnd.google-apps.folder', trashed: false })
    writes.push({ url, body: JSON.parse(init.body) })
    return Response.json({ id: 'created', name: 'תיקיית משנה', mimeType: 'application/vnd.google-apps.folder' })
  }, outcome === 'external' ? 'external' : 'admin', false, ancestry)
  kv.set('drive-project-folder:qa:project', { id: 'root', readOnly: outcome === 'read-only' })
  const payload = { orgId: 'org', projectId: 'project', parentId: outcome === 'outside' ? 'unrelated' : outcome === 'cycle' ? 'descendant' : 'target', fileId: 'source', name: 'תיקיית משנה' }
  const response = await worker.fetch(new Request(request('/api/google/drive/folder', payload), {method:outcome === 'create' ? 'POST' : 'PATCH'}), privateEnv)
  if (['create','move'].includes(outcome)) {
    assert.equal(response.status, 200)
    assert.equal(writes.length, 1)
    if (outcome === 'create') assert.deepEqual(writes[0].body.parents, ['target'])
    else { assert.equal(writes[0].url.searchParams.get('addParents'), 'target'); assert.equal(writes[0].url.searchParams.get('removeParents'), 'root') }
  } else { assert.equal(response.status, outcome === 'cycle' ? 400 : 403); assert.equal(writes.length, 0) }
})

test('successful Gmail trash remains successful if fetching its new count fails', async t => {
  const { privateEnv } = projectMailFixture(t, async (url, init) => {
    if (url.pathname.endsWith('/labels/INBOX')) return Response.json({}, { status: 503 })
    assert.equal(url.pathname, '/gmail/v1/users/me/threads/thread/trash'); assert.equal(init.method, 'POST')
    return Response.json({ id: 'thread' })
  })
  const result = await worker.fetch(request('/api/google/gmail/trash', { threadId: 'thread' }), privateEnv)
  assert.equal(result.status, 200); assert.deepEqual(await result.json(), { ok: true, unreadCount: null })
})

test('viewers cannot trash mail and external collaborators cannot call mailbox or Drive APIs', async t => {
  const { privateEnv } = projectMailFixture(t, async () => { throw Error('Provider must not be contacted') }, 'viewer')
  assert.equal((await worker.fetch(request('/api/google/gmail/trash', { threadId: 'thread' }), privateEnv)).status, 403)
})

test('external role ignores permission overrides in both client and server', async t => {
  const permissions = normalizePermissions('external', { tasks: { edit: true }, files: { view: true }, communication: { view: true } })
  assert.equal(permissions.tasks.status, true); assert.equal(permissions.tasks.edit, false); assert.equal(permissions.files.view, false); assert.equal(permissions.communication.view, false)
  const { privateEnv } = projectMailFixture(t, async () => { throw Error('External provider must not be contacted') }, 'external')
  for (const path of ['/api/google/gmail/inbox', '/api/google/gmail/unread', '/api/google/drive/files?folderId=private']) assert.equal((await worker.fetch(request(path), privateEnv)).status, 403)
})

test('a categorized email can belong to a project without any task', async t => {
  const { privateEnv, kv } = projectMailFixture(t, async () => Response.json({ messages: [{ id: 'message', payload: { headers: [{ name: 'Subject', value: 'תכנית' }] } }] }))
  const result = await worker.fetch(projectLinkRequest({ orgId: 'org', projectId: 'project', threadId: 'thread', categoryIds: ['architecture'], taskId: null }), privateEnv)
  assert.equal(result.status, 200); assert.deepEqual((await result.json()).link.categoryIds, ['architecture']); assert.equal(kv.get('gmail-project-mail:qa:thread').taskId, null)
  assert.equal((await worker.fetch(projectLinkRequest({ orgId: 'org', projectId: 'project', threadId: 'thread', categoryIds: ['foreign'] }), privateEnv)).status, 400)
})

test('Drive sharing verifies project ancestry and revokes only CRM-created permissions', async t => {
  let mutations = 0
  const { privateEnv, kv } = projectMailFixture(t, async (url, init) => {
    if (url.pathname.endsWith('/files/file')) return Response.json({ id: 'file', parents: ['folder'] })
    if (url.pathname.endsWith('/files/foreign')) return Response.json({ id: 'foreign', parents: ['outside'] })
    if (url.pathname.endsWith('/files/outside')) return Response.json({ id: 'outside', parents: [] })
    if (init.method === 'POST') { mutations++; assert.deepEqual(JSON.parse(init.body), { type: 'user', emailAddress: 'external@example.test', role: 'reader' }); return Response.json({ id: 'permission', role: 'reader' }) }
    if (init.method === 'DELETE') { mutations++; return new Response(null, { status: 204 }) }
    if(url.pathname.includes('/permissions/'))return Response.json({}, {status:404})
    throw Error(`Unexpected Google URL ${url}`)
  })
  kv.set('drive-project-folder:qa:project', { id: 'folder', readOnly: false })
  const body = { orgId: 'org', projectId: 'project', fileId: 'file', email: 'external@example.test', role: 'reader' }
  assert.equal((await worker.fetch(request('/api/google/drive/sharing', { ...body, fileId: 'foreign' }), privateEnv)).status, 403); assert.equal(mutations, 0)
  assert.equal((await worker.fetch(request('/api/google/drive/sharing', body), privateEnv)).status, 200); assert.equal(mutations, 1)
  const revoke = permissionId => new Request('https://qa.example.test/api/google/drive/sharing', { method: 'DELETE', headers: { authorization: 'Bearer qa-token', 'content-type': 'application/json' }, body: JSON.stringify({ ...body, permissionId }) })
  assert.equal((await worker.fetch(revoke('owner-permission'), privateEnv)).status, 403); assert.equal(mutations, 1)
  assert.equal((await worker.fetch(revoke('permission'), privateEnv)).status, 200); assert.equal(mutations, 2)
})

for(const outcome of ['resolved','inherited','owner','different-recipient','changed-role','different-project','preexisting','partial'])test(`Drive alias grant reconciliation protects ${outcome}`,async t=>{
  let granted=false,writes=0
  const permission={id:'resolved-permission',type:'user',emailAddress:outcome==='different-recipient'?'other@gmail.com':'qa@gmail.com',role:outcome==='owner'?'owner':outcome==='changed-role'?'commenter':'reader',permissionDetails:[{inherited:outcome==='inherited'}]}
  const {privateEnv,kv}=projectMailFixture(t,async(url,init)=>{
    if(url.pathname.endsWith('/files/file'))return Response.json({id:'file',parents:['folder']})
    if(init.method==='POST'){granted=true;writes++;return Response.json({id:'invitation-permission',type:'user',emailAddress:'q.a+acceptance@googlemail.com',role:'reader'})}
    if(init.method==='DELETE'){writes++;return new Response(null,{status:204})}
    if(url.pathname.endsWith('/permissions'))return Response.json({permissions:granted || outcome==='preexisting'?[permission]:[],...(outcome==='partial'?{nextPageToken:'more'}:{})})
    if(url.pathname.endsWith('/permissions/resolved-permission'))return Response.json(permission)
    throw Error('Unexpected controlled provider route')
  })
  kv.set('drive-project-folder:qa:project',{id:'folder',readOnly:false})
  const body={orgId:'org',projectId:'project',fileId:'file',email:'q.a+acceptance@googlemail.com',role:'reader'}
  const posted=await worker.fetch(request('/api/google/drive/sharing',body),privateEnv)
  if(['preexisting','partial'].includes(outcome)){assert.equal(posted.status,409);assert.equal(writes,0);assert.equal([...kv.keys()].some(key=>key.startsWith('drive-share')),false);return}
  assert.equal(posted.status,200)
  if(outcome==='different-project'){const key=[...kv.keys()].find(key=>key.startsWith('drive-share-recipient:'));kv.set(key,{...kv.get(key),projectId:'unrelated'})}
  const listed=await worker.fetch(request('/api/google/drive/sharing?orgId=org&projectId=project&fileId=file'),privateEnv)
  assert.equal(listed.status,200);assert.equal((await listed.json()).permissions[0].canRevoke,outcome==='resolved')
  const removed=await worker.fetch(new Request('https://qa.example.test/api/google/drive/sharing',{method:'DELETE',headers:{authorization:'Bearer qa-token','content-type':'application/json'},body:JSON.stringify({...body,permissionId:'resolved-permission',email:'forged@gmail.com'})}),privateEnv)
  assert.equal(removed.status,outcome==='resolved'?200:403);assert.equal(writes,outcome==='resolved'?2:1)
  if(outcome==='resolved')assert.equal([...kv.keys()].some(key=>key.startsWith('drive-share')),false)
})

test('protected Drive folders reject category creation and sharing without provider writes', async t => {
  const { privateEnv, kv } = projectMailFixture(t, async () => { throw Error('Protected folder must not be modified') })
  kv.set('drive-project-folder:qa:project', { id: 'folder', readOnly: false }); kv.set('drive-protected-folder:folder', true)
  assert.equal((await worker.fetch(request('/api/google/drive/sharing', { orgId: 'org', projectId: 'project', fileId: 'folder', email: 'external@example.test', role: 'reader' }), privateEnv)).status, 403)
  assert.equal((await worker.fetch(request('/api/google/drive/category', { orgId: 'org', projectId: 'project', folderId: 'folder', categoryId: 'architecture', name: 'אדריכלות' }), privateEnv)).status, 403)
})

test('Drive per-file OAuth rejection gives actionable feedback without recording a permission', async t => {
  const { privateEnv, kv } = projectMailFixture(t, async () => Response.json({ error: { errors: [{ reason: 'appNotAuthorizedToFile' }] } }, { status: 403 }))
  kv.set('drive-project-folder:qa:project', { id: 'folder', readOnly: false })
  const result = await worker.fetch(request('/api/google/drive/sharing', { orgId: 'org', projectId: 'project', fileId: 'folder', email: 'external@example.test', role: 'reader' }), privateEnv)
  assert.equal(result.status, 403)
  assert.match((await result.json()).error, /קובץ שהועלה דרך המערכת/)
  assert.equal([...kv.keys()].some(key => key.startsWith('drive-share:')), false)
})

test('meeting export uses current linked task fields, preserves manual notes, escapes HTML and excludes other project tasks', async () => {
  const { meetingHtml } = await server.ssrLoadModule('/src/components/MeetingSummaries.tsx')
  const workspace = cloneWorkspace(); workspace.projects = [{ id: 'project', name: 'פרויקט' }]; workspace.tasks = [{ id: 'task', projectId: 'project', title: '<img onerror=alert(1)>', status: 'בטיפול', dueDate: '2026-10-09' }, { id: 'private', projectId: 'other', title: 'secret' }]
  const summary = { title: 'סיכום פגישה', date: '2026-10-08', projectId: 'project', taskIds: ['task','private'], notes: 'הערה ידנית', taskNotes: { task: 'החלטה לפגישה' } }
  const html = meetingHtml(summary, workspace)
  assert.match(html, /dir="rtl"/); assert.match(html, /הערה ידנית/); assert.match(html, /החלטה לפגישה/); assert.match(html, /&lt;img onerror=alert\(1\)&gt;/); assert.doesNotMatch(html, /secret/)
  workspace.tasks[0].description = 'תיאור ארוך mixed English <script>alert(1)</script>'
  assert.match(meetingHtml(summary, workspace), /תיאור ארוך mixed English &lt;script&gt;alert\(1\)&lt;\/script&gt;/)
  workspace.tasks[0].status = 'בוצע'; assert.match(meetingHtml(summary, workspace), /בוצע/); assert.equal(summary.taskNotes.task, 'החלטה לפגישה')
  workspace.tasks = workspace.tasks.filter(task => task.id !== 'task')
  const deletedHtml = meetingHtml(summary, workspace)
  assert.match(deletedHtml, /משימה שהוסרה/); assert.doesNotMatch(deletedHtml, /משימה שהוסרה: task/); assert.match(deletedHtml, /הערה ידנית/)
  assert.equal(summary.taskNotes.task, 'החלטה לפגישה')
})

test('professional Drive folder creation reuses its stored folder instead of duplicating it', async t => {
  let creates = 0
  const { privateEnv, kv } = projectMailFixture(t, async (url, init) => {
    if (url.pathname.endsWith('/files/category-folder')) return Response.json({ id: 'category-folder', parents: ['folder'] })
    if (init.method === 'POST') { creates++; assert.equal(JSON.parse(init.body).appProperties.ramCategory, 'architecture'); return Response.json({ id: 'category-folder', name: 'אדריכלות' }) }
    return Response.json({ files: [] })
  })
  kv.set('drive-project-folder:qa:project', { id: 'folder' })
  const body = { orgId: 'org', projectId: 'project', folderId: 'folder', categoryId: 'architecture', name: 'אדריכלות' }
  for (let i = 0; i < 2; i++) assert.equal((await worker.fetch(request('/api/google/drive/category', body), privateEnv)).status, 200)
  assert.equal(creates, 1)
})

for (const outcome of ['sent', 'failed', 'uncertain', 'server-error', 'timeout-response', 'standalone', 'database-error']) test(`assignment email handles ${outcome} delivery without duplicate or lost sends`, async t => {
  let sends = 0; const states = []
  const { privateEnv } = projectMailFixture(t, async (url, init) => {
    assert.ok(url.pathname.endsWith('/messages/send')); sends++
    const mime = Buffer.from(JSON.parse(init.body).raw, 'base64url').toString('utf8')
    assert.match(mime, /To: external@example.test/)
    if (outcome === 'uncertain') throw Error('Connection lost after send started')
    if (outcome === 'server-error') return Response.json({}, { status: 503 })
    if (outcome === 'timeout-response') return Response.json({}, { status: 408 })
    return Response.json({ id: 'sent' }, { status: outcome === 'failed' ? 403 : 200 })
  })
  privateEnv.SUPABASE_SECRET_KEY = 'qa-server-secret'
  const priorFetch = globalThis.fetch
  t.mock.method(globalThis, 'fetch', async (target, init = {}) => {
    const url = new URL(String(target))
    if (url.pathname.endsWith('/rest/v1/workspace_state')) return outcome === 'database-error' ? Response.json({ message: 'Database unavailable' }, { status: 503 }) : Response.json({ data: { tasks: [{ id: 'task', ...(outcome === 'standalone' ? {} : { projectId: 'project' }), assigneeId: 'external', title: 'בדיקת תכנית', status: 'בטיפול' }] } })
    if (url.pathname.endsWith('/rest/v1/project_collaborators')) return Response.json([{ project_id: 'project' }])
    if (url.pathname.endsWith('/rest/v1/memberships') && url.searchParams.get('user_id') === 'eq.external') return Response.json([{ role: outcome === 'standalone' ? 'engineer' : 'external' }])
    if (url.pathname.endsWith('/rest/v1/task_notifications')) {
      if (init.method === 'PATCH') { const state = JSON.parse(init.body).state; states.push(state); return Response.json(state === 'sending' ? [{ id: 'n' }] : []) }
      return Response.json([{ id: 'n', task_id: 'task', project_id: outcome === 'standalone' ? null : 'project', user_id: 'external', assigned_by: 'qa', email: 'external@example.test' }])
    }
    return priorFetch(target, init)
  })
  const response = await worker.fetch(request('/api/task-notifications/send', { orgId: 'org' }), privateEnv)
  if (outcome === 'database-error') { assert.equal(response.status, 502); assert.deepEqual(states, []); assert.equal(sends, 0); return }
  const success = ['sent','standalone'].includes(outcome)
  assert.equal(response.status, 200); assert.deepEqual(await response.json(), { sent: success ? 1 : 0, failed: success ? 0 : 1 })
  assert.deepEqual(states, ['sending', success ? 'sent' : outcome === 'failed' ? 'failed' : 'uncertain']); assert.equal(sends, 1)
})

test('Drive writes reject protected ancestors through folder relinking, creation, upload, category and sharing endpoints', async t => {
  let mutations = 0
  const { privateEnv, kv } = projectMailFixture(t, async (url, init) => {
    if (init.method && init.method !== 'GET') { mutations++; throw Error('Protected content must never be modified') }
    return Response.json({ id: 'child', mimeType: 'application/vnd.google-apps.folder', parents: ['protected'], capabilities: { canAddChildren: true } })
  }, 'admin', false, { child: ['protected'] })
  kv.set('drive-protected-folder:protected', true)
  kv.set('drive-project-folder:qa:project', { id: 'child', readOnly: false })
  const bodies = [
    ['/api/google/drive/project-folder', { projectId: 'new-project', folderId: 'child', readOnly: false }],
    ['/api/google/drive/project-folder', { projectId: 'new-project', name: 'New', parentId: 'child' }],
    ['/api/google/drive/upload', { projectId: 'project', recordId: 'r', automatic: false, file: { name: 'test.txt', type: 'text/plain', data: 'AQID' } }],
    ['/api/google/drive/category', { orgId: 'org', projectId: 'project', folderId: 'child', categoryId: 'architecture', name: 'Architecture' }],
    ['/api/google/drive/sharing', { orgId: 'org', projectId: 'project', fileId: 'child', email: 'external@example.test', role: 'reader' }],
  ]
  for (const [path, body] of bodies) assert.equal((await worker.fetch(request(path, body), privateEnv)).status, 403, path)
  assert.equal(mutations, 0)
  assert.equal(kv.has('drive-project-folder:qa:new-project'), false)
})

test('Drive relinking cannot turn a descendant of a read-only linked folder into a writable root', async t => {
  const { privateEnv, kv } = googleFixture(t, async () => Response.json({ id: 'child', mimeType: 'application/vnd.google-apps.folder', capabilities: { canAddChildren: true } }), 'admin', { child: ['read-only'] })
  kv.set('drive-readonly-folder:qa:read-only', true)
  assert.equal((await worker.fetch(request('/api/google/drive/project-folder', { projectId: 'new', folderId: 'child', readOnly: false }), privateEnv)).status, 403)
  assert.equal(kv.has('drive-project-folder:qa:new'), false)
})

test('reopened tasks immediately leave the archive while server completion metadata refreshes', async () => {
  const { isCompleted } = await server.ssrLoadModule('/src/components/TaskBoard.tsx')
  assert.equal(isCompleted({ status: 'בטיפול', completedAt: '2026-10-08T18:00:00Z' }), false)
  assert.equal(isCompleted({ status: 'בוצע', completedAt: undefined }), true)
  assert.equal(isCompleted({ status: '', completedAt: '2026-10-08T18:00:00Z' }), true)
})

test('task table tolerates absent optional custom fields', async () => {
  const { default: TaskBoard } = await server.ssrLoadModule('/src/components/TaskBoard.tsx')
  const { createElement } = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const workspace = cloneWorkspace()
  workspace.tasks = [{ id: 't', title: 'Legacy task', status: 'בטיפול', priority: 'רגילה', order: 1, createdAt: '2026-10-08' }]
  workspace.taskColumns.push({ id: 'optional', key: 'custom.optional', label: 'Optional', type: 'text', visible: true })
  assert.match(renderToStaticMarkup(createElement(TaskBoard, { workspace, setWorkspace() {} })), /Legacy task/)
})

test('restricted workspace hydration supplies safe missing settings on load and refresh', async () => {
  const { hydrateWorkspace } = await server.ssrLoadModule('/src/seed.ts')
  const projection = { settings: { organizationName: 'Restricted', organizationShortName: 'RAM', logoUrl: '' }, tasks: [] }
  const workspace = hydrateWorkspace(projection)
  assert.equal(workspace.settings.organizationName, 'Restricted')
  assert.equal(typeof workspace.settings.website, 'string')
  assert.doesNotThrow(() => workspace.settings.website.replace(/^https?:\/\//, ''))
  assert.deepEqual(workspace.contacts, [])
  assert.equal(projection.settings.website, undefined)
})

test('expired or rejected invitation callbacks cannot render a working password-change form', async () => {
  const { invitationUrlError } = await server.ssrLoadModule('/src/lib/runtime.ts')
  assert.match(invitationUrlError('#error=access_denied&error_code=otp_expired'), /פג תוקף/)
  assert.match(invitationUrlError('#error_code=otp_expired'), /קישור חדש/)
  assert.equal(invitationUrlError('#type=invite&access_token=fixture'), '')
  const { SetPasswordScreen } = await server.ssrLoadModule('/src/components/AuthSetup.tsx')
  const { createElement } = await import('react'); const { renderToStaticMarkup } = await import('react-dom/server')
  const oldWindow = globalThis.window
  try {
    globalThis.window = { location: { hash: '#error=access_denied&error_code=otp_expired' } }
    const html = renderToStaticMarkup(createElement(SetPasswordScreen, { onSuccess() {} }))
    assert.match(html, /קישור חדש/); assert.doesNotMatch(html, /<form|type="password"/)
  } finally { globalThis.window = oldWindow }
})

for (const outcome of ['sent','uncertain','provider-error','revoked-sender','missing-google','already-claimed','interrupted','blocked-front']) test(`cron outbox handles ${outcome} with no browser session and no duplicate retry`, async t => {
  let sends=0; let state=outcome==='interrupted' ? 'sending' : 'pending'; const transitions=[]
  const { privateEnv, kv }=projectMailFixture(t,async (_url,init)=>{
    sends++
    const raw=Buffer.from(JSON.parse(init.body).raw,'base64url').toString('utf8')
    assert.match(raw,/To: external@example.test/)
    if(outcome==='uncertain') throw Error('Interrupted Gmail send')
    return Response.json({id:'sent'},{status:outcome==='provider-error'?503:200})
  })
  privateEnv.SUPABASE_SECRET_KEY='qa-server-secret'
  if(outcome==='missing-google') kv.delete('rameng:google-tokens:v2:qa')
  const priorFetch=globalThis.fetch
  t.mock.method(globalThis,'fetch',async(target,init={})=>{
    const url=new URL(String(target))
    if(url.pathname.endsWith('/rest/v1/task_notifications')) {
      if(init.method==='PATCH') {
        const patch=JSON.parse(init.body)
        if(url.searchParams.has('delivery_started_at')) {
          if(state==='sending') { state='uncertain'; transitions.push(state) }
          return Response.json([])
        }
        if(patch.state==='sending') {
          assert.ok(patch.delivery_started_at)
          if(state!=='pending'||outcome==='already-claimed') return Response.json([])
          state='sending'; transitions.push(state); return Response.json([{id:'n'}])
        }
        state=patch.state; transitions.push(state); return Response.json([])
      }
      assert.equal(url.searchParams.get('background_ready'),'eq.true')
      if(state!=='pending') return Response.json([])
      if(outcome==='blocked-front' && url.searchParams.get('select')==='id,org_id,assigned_by') {
        if(!url.searchParams.has('id')) return Response.json(Array.from({length:10},(_,index)=>({id:`blocked-${index}`,org_id:'org',assigned_by:'offline'})))
        assert.equal(url.searchParams.get('id'),'gt.blocked-9')
      }
      return Response.json([{id:'n',org_id:'org',assigned_by:'qa',task_id:'task',project_id:'project',user_id:'external',email:'external@example.test'}])
    }
    if(url.pathname.endsWith('/rest/v1/memberships')) {
      const recipient=url.searchParams.get('user_id')==='eq.external'
      return Response.json([{role:recipient?'external':outcome==='revoked-sender'?'external':'admin',permissions:null}])
    }
    if(url.pathname.endsWith('/rest/v1/workspace_state')) return Response.json({data:{tasks:[{id:'task',projectId:'project',assigneeId:'external',title:'QA task',status:'בטיפול'}]}})
    if(url.pathname.endsWith('/rest/v1/project_collaborators')) return Response.json([{project_id:'project'}])
    // Cron must never manufacture a user's login session.
    assert.ok(!url.pathname.endsWith('/auth/v1/user'))
    return priorFetch(target,init)
  })
  for(let iteration=0;iteration<(outcome==='blocked-front'?3:2);iteration++) { let completion; await worker.scheduled({},privateEnv,{waitUntil:promise=>{completion=promise}}); await completion }
  const attempted=['sent','uncertain','provider-error','blocked-front'].includes(outcome)
  assert.equal(sends,attempted?1:0)
  if(outcome==='interrupted') assert.deepEqual(transitions,['uncertain'])
  else if(attempted) assert.deepEqual(transitions,['sending',['sent','blocked-front'].includes(outcome)?'sent':'uncertain'])
  else assert.deepEqual(transitions,[])
})


test('Jerusalem scheduling converts winter and summer and rejects DST gaps and overlaps', async () => {
  const { jerusalemInstant, taskCalendarTime, jerusalemDate } = await server.ssrLoadModule('/src/lib/taskTime.ts')
  assert.equal(jerusalemDate('2026-07-15T21:30:00Z'), '2026-07-16')
  const task = { startDate: '2026-10-13', dueDate: '2026-10-14', scheduledTime: '14:35' }
  assert.equal(taskCalendarTime(task, '2026-10-13'), '14:35')
  assert.equal(taskCalendarTime(task, '2026-10-14'), undefined)
  assert.equal(jerusalemInstant('2026-01-15', '09:30'), '2026-01-15T07:30:00.000Z')
  assert.equal(jerusalemInstant('2026-07-15', '09:30'), '2026-07-15T06:30:00.000Z')
  assert.throws(() => jerusalemInstant('2026-03-27', '02:30'))
  assert.throws(() => jerusalemInstant('2026-10-25', '01:30'))
  assert.equal(jerusalemInstant('2026-03-27', '03:30'), '2026-03-27T00:30:00.000Z')
  assert.equal(jerusalemInstant('2026-10-25', '02:30'), '2026-10-25T00:30:00.000Z')
  assert.throws(() => jerusalemInstant('2026-02-30', '09:30'))
  assert.throws(() => jerusalemInstant('2026-01-15', '24:00'))
})

test('profession normalization requires an explicit configured replacement and preserves other values', async () => {
  const { professionValues, normalizeProfessionValue, taskColumnChoices } = await server.ssrLoadModule('/src/lib/taskProfession.ts')
  const state = cloneWorkspace(); state.categories = [{ id: 'cat', name: 'חשמל' }]
  state.tasks = ['חשמלאי', 'חשמל?', 'חשמל'].map((value, index) => ({ id: String(index), custom: { profession: value, another: 'keep' } }))
  const column = { key: 'custom.profession', label: 'מקצוע' }; const original = JSON.stringify(state)
  assert.deepEqual(taskColumnChoices(column, state), ['חשמל'])
  assert.deepEqual(professionValues(state, column), ['חשמלאי', 'חשמל?'])
  assert.equal(normalizeProfessionValue(state, column, 'חשמלאי', 'unknown'), state)
  const next = normalizeProfessionValue(state, column, 'חשמלאי', 'חשמל')
  assert.deepEqual(next.tasks.map(task => task.custom.profession), ['חשמל', 'חשמל?', 'חשמל'])
  assert.equal(next.tasks[0].custom.another, 'keep'); assert.equal(JSON.stringify(state), original)
})

test('report CSV preserves Hebrew and quotes while preventing formula execution', async () => {
  const { tableCsv, escapeTableHtml } = await server.ssrLoadModule('/src/lib/tableExport.ts')
  const csv = tableCsv(['שם'], [['חשמל, תוכנית'], ['=HYPERLINK("bad")'], [' @SUM(1)']])
  assert.ok(csv.startsWith('\uFEFF')); assert.ok(csv.includes('"חשמל, תוכנית"'))
  assert.ok(csv.includes('"\'=HYPERLINK(""bad"")"')); assert.ok(csv.includes('"\' @SUM(1)"'))
  assert.equal(escapeTableHtml('<script>"'), '&lt;script&gt;&quot;')
})

test('opening Gmail threads always reads current provider content and sending invalidates cached reads', async (t) => {
  let reads = 0
  const { privateEnv, kv } = googleFixture(t, async (url) => {
    if (url.pathname.endsWith('/send')) return Response.json({ id: 'sent', threadId: 'thread' })
    reads++; return Response.json({ messages: [{ id: 'm' + reads, threadId: 'thread', payload: { headers: [], body: {} } }] })
  })
  await worker.fetch(request('/api/google/gmail/thread?threadId=thread'), privateEnv)
  await worker.fetch(request('/api/google/gmail/thread?threadId=thread'), privateEnv)
  assert.equal(reads, 2)
  const response = await worker.fetch(request('/api/google/gmail/send', { to: 'client@example.test', subject: 'Reply', body: 'content' }), privateEnv)
  assert.equal(response.status, 200); assert.ok(kv.get('google-read-epoch:qa'))
})

for (const allowed of [true, false]) test(`task comments enforce filtered task access: ${allowed}`, async (t) => {
  const kv = new Map([['rameng:admin-config:v1', config]])
  const privateEnv = { CONFIG: { get: async key => kv.get(key) || null, put: async (key, value) => kv.set(key, JSON.parse(value)), list: async ({ prefix }) => ({ keys: [...kv.keys()].filter(key => key.startsWith(prefix)).map(name => ({ name })), list_complete: true }) } }
  t.mock.method(globalThis, 'fetch', async (target, init) => {
    const url = String(target)
    if (url.endsWith('/auth/v1/user')) return Response.json({ id: 'qa', email: 'qa@example.test' })
    if (url.includes('/rest/v1/memberships')) return Response.json([{ role: 'external' }])
    assert.ok(url.endsWith('/rpc/get_workspace_state')); assert.equal(init.headers.authorization, 'Bearer qa-token')
    return Response.json([{ data: { tasks: allowed ? [{ id: 'assigned' }] : [] } }])
  })
  t.mock.method(console, 'error', () => undefined)
  const posted = await worker.fetch(request('/api/task-comments', { orgId: 'org', taskId: 'assigned', body: 'תגובה' }), privateEnv)
  assert.equal(posted.status, allowed ? 200 : 403)
  const response = await worker.fetch(request('/api/task-comments?orgId=org&taskId=assigned'), privateEnv)
  assert.equal(response.status, allowed ? 200 : 403)
  if (allowed) { const { comments } = await response.json(); assert.equal(comments[0].body, 'תגובה'); assert.equal(comments[0].authorId, 'qa') }
  else assert.equal([...kv.keys()].some(key => key.startsWith('task-comment:')), false)
})


for (const outcome of ['allowed', 'read-only', 'unrelated', 'external']) test(`Drive rename preserves project scope: ${outcome}`, async t => {
  let renamed = false
  const { privateEnv, kv } = projectMailFixture(t, async (url, init) => {
    if (init.method === 'PATCH') { renamed = true; assert.deepEqual(JSON.parse(init.body), { name: 'תכנית מעודכנת.pdf' }); return Response.json({ id: 'plan', name: 'תכנית מעודכנת.pdf', modifiedTime: '2026-10-12T12:00:00Z' }) }
    return Response.json({ id: url.pathname.split('/').at(-1), parents: outcome === 'unrelated' ? [] : ['folder'] })
  }, outcome === 'external' ? 'external' : 'admin', false, { plan: ['folder'], folder: [] })
  kv.set('drive-project-folder:qa:project', { id: 'folder', readOnly: outcome === 'read-only' })
  const response = await worker.fetch(new Request('https://crm.test/api/google/drive/rename', { method: 'PATCH', headers: { authorization: 'Bearer qa-token', 'content-type': 'application/json' }, body: JSON.stringify({ orgId: 'org', projectId: 'project', fileId: 'plan', name: 'תכנית מעודכנת.pdf' }) }), privateEnv)
  assert.equal(response.status, outcome === 'allowed' ? 200 : 403)
  assert.equal(renamed, outcome === 'allowed')
})


for(const outcome of ['success','readonly','unrelated','invalid-pdf','stale','provider-error'])test(`PDF version upload preserves the original Drive file: ${outcome}`,async t=>{
 let writes=0
 const {privateEnv,kv}=projectMailFixture(t,async(url,init)=>{
  if(init.method==='PATCH') {writes++;assert.match(url.pathname,/files\/plan$/);assert.equal(init.headers['content-type'],'application/pdf');assert.equal(init.headers['if-match'],'"revision-1"');assert.equal(new TextDecoder().decode(init.body),'%PDF-1.4 controlled');return outcome==='provider-error'?Response.json({error:{}},{status:403}):Response.json({id:'plan',version:'2',mimeType:'application/pdf',name:'Original.pdf'})}
  return Response.json({id:'plan',parents:outcome==='unrelated'?[]:['folder'],name:'Original.pdf',mimeType:'application/pdf',version:'1',capabilities:{canEdit:true}},{headers:{etag:'"revision-1"'}})
 },'admin',false,{plan:outcome==='unrelated'?[]:['folder'],folder:[]})
 kv.set('drive-project-folder:qa:project',{id:'folder',readOnly:outcome==='readonly'})
 const response=await worker.fetch(new Request('https://crm.test/api/google/drive/version',{method:'PATCH',headers:{authorization:'Bearer qa-token','content-type':'application/json'},body:JSON.stringify({orgId:'org',projectId:'project',fileId:'plan',expectedVersion:outcome==='stale'?'0':'1',file:{name:'Edited.pdf',type:'application/pdf',data:btoa(outcome==='invalid-pdf'?'not PDF':'%PDF-1.4 controlled')}})}),privateEnv)
 assert.equal(response.status,{success:200,readonly:403,unrelated:403,'invalid-pdf':400,stale:409,'provider-error':403}[outcome]);assert.equal(writes,['success','provider-error'].includes(outcome)?1:0)
 if(outcome==='success')assert.equal((await response.json()).file.id,'plan')
})

test('selected-plan report ties names and modification dates to the project and never claims delivery', async () => {
  const React = await import('react'); const { renderToStaticMarkup } = await import('react-dom/server')
  const { default: Report } = await server.ssrLoadModule('/src/components/PlanDeliveryReport.tsx')
  const html = renderToStaticMarkup(React.createElement(Report, { projectName: 'פרויקט בדיקה', files: [{ id: 'plan', name: 'תכנית <ב>.pdf', modifiedTime: '2026-10-12T10:00:00Z', mimeType: 'application/pdf' }] }))
  assert.ok(html.includes('תכנית &lt;ב&gt;.pdf')); assert.ok(html.includes('12.10.2026'))
  assert.ok(html.includes('נבחר לדוח — לא אישור מסירה')); assert.ok(html.includes('קבצים נבחרו'));assert.ok(!html.includes('יצירת הדוח אינה שולחת קבצים'))
})

test('printable tables escape data and retain the chosen project title', async t => {
  const { printTable } = await server.ssrLoadModule('/src/lib/tableExport.ts'); let html = ''; let printed = false
  t.mock.property(globalThis, 'window', { open: () => ({ document: { write: value => { html = value }, close() {} }, focus() {}, print() { printed = true } }) })
  printTable('פרויקט בדיקה', ['שם קובץ'], [['<script>bad()</script>.pdf']], 'קבצים נבחרים בלבד')
  assert.ok(printed); assert.ok(html.includes('פרויקט בדיקה')); assert.ok(html.includes('dir="rtl"'))
  assert.ok(html.includes('&lt;script&gt;bad()&lt;/script&gt;.pdf')); assert.ok(!html.includes('<script>'))
})


for (const path of ['/api/task-comments', '/api/google/drive/rename']) test(`target organization role governs mutation: ${path}`, async t => {
  const privateEnv = { CONFIG: { get: async key => key === 'rameng:admin-config:v1' ? config : null } }
  let providerCalls = 0
  t.mock.method(globalThis, 'fetch', async (target) => {
    const url = new URL(String(target))
    if (url.pathname.endsWith('/auth/v1/user')) return Response.json({ id: 'qa', email: 'qa@example.test' })
    if (url.pathname.endsWith('/memberships')) return Response.json([{ role: url.searchParams.get('org_id') === 'eq.other-org' ? 'viewer' : 'admin' }])
    providerCalls++; throw new Error('Must deny before provider/workspace access')
  })
  t.mock.method(console, 'error', () => undefined)
  const body = { orgId: 'other-org', taskId: 'assigned', projectId: 'project', fileId: 'file', name: 'file.pdf', body: 'comment' }
  const response = await worker.fetch(new Request('https://crm.test' + path, { method: path.endsWith('rename') ? 'PATCH' : 'POST', headers: { authorization: 'Bearer qa-token', 'content-type': 'application/json' }, body: JSON.stringify(body) }), privateEnv)
  assert.equal(response.status, 403); assert.equal(providerCalls, 0)
})


test('legacy time captions normalize without replacing custom names or changing saved proportions', async () => {
  const { normalizeTaskColumns, percentageTaskColumns, taskTableMinWidth } = await server.ssrLoadModule('/src/lib/taskColumns.ts')
  const input = [
    { id: 'clock', key: 'scheduledTime', label: 'שעה (ירושלים)', type: 'time', visible: true, widthPercent: 10 },
    { id: 'actions', key: '__actions', label: 'פעולות', type: 'text', visible: true, widthPercent: 4 },
    { id: 'title', key: 'title', label: 'משימה', type: 'text', visible: true, widthPercent: 86 },
  ]
  const before = JSON.stringify(input)
  assert.equal(normalizeTaskColumns(input)[0].label, 'שעה')
  assert.equal(normalizeTaskColumns([{ ...input[0], label: 'שעת ביקור' }])[0].label, 'שעת ביקור')
  const columns = percentageTaskColumns(input)
  const minWidth = taskTableMinWidth(columns)
  assert.ok(minWidth * columns[1].widthPercent / 100 >= 240)
  assert.equal(JSON.stringify(input), before)
})


test('English and padded task headers normalize every mapped field and omit repeated headers', async () => {
  const csv = ' Task ,Project ID,Status,Start Date,DueDate,Follow Up Date,Email,Description\nבדיקה,project,בטיפול,19/10/2026,2026-10-23,24.10.2026,qa@example.test,פרטים\n Task ,Project ID,Status,Start Date,DueDate,Follow Up Date,Email,Description'
  const rows = await readImportRows(new TextEncoder().encode(csv).buffer, true)
  assert.equal(rows.length, 1)
  assert.deepEqual(rows[0], { 'משימה': 'בדיקה', 'פרויקט': 'project', 'סטטוס': 'בטיפול', 'תאריך התחלה': '2026-10-19', 'תאריך סיום': '2026-10-23', 'מועד מעקב': '2026-10-24', 'מייל': 'qa@example.test', 'הערות': 'פרטים' })
})

test('conflicting task aliases and invalid English dates reject the entire import', async () => {
  for (const csv of ['Task,title\nOne,Two', 'Task,Due Date\nOne,31/02/2026']) await assert.rejects(readImportRows(new TextEncoder().encode(csv).buffer, true))
})

test('file validation rejects unsupported, empty and oversized imports', async () => {
  const { validateImportFile } = await server.ssrLoadModule('/src/lib/imports.ts')
  for (const file of [{ name: 'test.exe', size: 100 }, { name: 'test.csv', size: 0 }, { name: 'test.xlsx', size: 10485761 }]) assert.throws(() => validateImportFile(file))
  assert.doesNotThrow(() => validateImportFile({ name: 'TEST.XLSX', size: 100 }))
})

test('custom status renaming and retirement preserve task identities and completion timestamps', async () => {
  const { replaceTaskStatus, coreTaskStatuses } = await server.ssrLoadModule('/src/lib/taskStatuses.ts')
  const source = cloneWorkspace(); source.taskStatuses.push('בדיקה'); source.tasks = [{ id: 'one', status: 'בדיקה', title: 'משימה', completedAt: 'stale' }, { id: 'other', status: 'בטיפול' }]
  const renamed = replaceTaskStatus(source, 'בדיקה', 'ממתין לאישור')
  assert.equal(renamed.tasks[0].status, 'ממתין לאישור'); assert.equal(renamed.tasks[0].completedAt, undefined)
  assert.equal(renamed.tasks[1], source.tasks[1]); assert.equal(source.tasks[0].status, 'בדיקה')
  const retired = replaceTaskStatus(renamed, 'ממתין לאישור', 'בוצע', true)
  assert.equal(retired.taskStatuses.includes('ממתין לאישור'), false)
  assert.equal(retired.tasks[0].id, 'one'); assert.ok(retired.tasks[0].completedAt)
  for (const status of coreTaskStatuses) assert.throws(() => replaceTaskStatus(source, status, 'החלפה'))
  assert.throws(() => replaceTaskStatus(source, 'בדיקה', 'בטיפול'))
  assert.throws(() => replaceTaskStatus(source, 'בדיקה', 'אינו קיים', true))
})

test('deep task trees evaluate matches once and include ancestors without recursive stack growth', async () => {
  const { taskTreeRows } = await server.ssrLoadModule('/src/lib/taskTree.ts')
  const tasks = Array.from({ length: 10000 }, (_, i) => ({ id: `t${i}`, parentId: i ? `t${i - 1}` : undefined, title: String(i), order: i }))
  let calls = 0
  const rows = taskTreeRows(tasks, task => { calls++; return task.id === 't9999' })
  assert.equal(calls, 10000); assert.equal(rows.length, 10000); assert.equal(rows.at(-1).depth, 9999)
})

test('cyclic and orphaned task records remain visible once without mutating parent links', async () => {
  const { taskTreeRows } = await server.ssrLoadModule('/src/lib/taskTree.ts')
  const tasks = [{ id: 'a', parentId: 'b', order: 1 }, { id: 'b', parentId: 'a', order: 2 }, { id: 'self', parentId: 'self', order: 3 }, { id: 'orphan', parentId: 'missing', order: 4 }]
  const original = structuredClone(tasks)
  const rows = taskTreeRows(tasks, () => true)
  assert.deepEqual(new Set(rows.map(row => row.task.id)), new Set(tasks.map(task => task.id)))
  assert.equal(rows.length, 4); assert.deepEqual(tasks, original)
})

test('task report retains the reporting period, exact source status and due date snapshot', () => {
  const workspace = cloneWorkspace(); workspace.projects = [{ id: 'p', name: 'בדיקה' }]; workspace.tasks = [{ id: 't', projectId: 'p', title: 'פעולה', status: 'דורש מעקב', dueDate: '2026-10-23' }]
  const report = createReportFromTasks(workspace, 'p', ['t'], { title: 'שבועי', periodStart: '2026-10-18', periodEnd: '2026-10-24' })
  assert.equal(report.periodStart, '2026-10-18'); assert.equal(report.periodEnd, '2026-10-24')
  const item = report.sections.flatMap(section => section.items)[0]
  assert.equal(item.sourceTaskStatus, 'דורש מעקב'); assert.equal(item.dueDate, '2026-10-23')
  workspace.tasks[0].status = 'בוצע'; assert.equal(item.sourceTaskStatus, 'דורש מעקב')
  assert.throws(() => createReportFromTasks(workspace, 'p', ['t'], { title: 'bad', periodStart: '2026-10-24', periodEnd: '2026-10-18' }))
})

test('printable reports include source references, responsible parties, deadlines and escaped notes', async () => {
  const { renderToStaticMarkup } = await import('react-dom/server'); const { createElement } = await import('react')
  const { PrintableReport } = await server.ssrLoadModule('/src/components/Reports.tsx')
  const report = { id: 'r', title: 'בדיקה', siteAddress: 'ירושלים', inspectionDate: '2026-10-19', inspector: 'QA', layout: 'table', periodStart: '2026-10-18', periodEnd: '2026-10-24', notes: '<script>unsafe()</script>', sections: [{ id: 's', title: 'חשמל', items: [{ id: 'i', sourceTaskId: 't', sourceTaskStatus: 'דורש מעקב', description: 'שורה א\nשורה ב', status: 'פתוח', treatment: 'פעולה', responsible: 'אחראי בדיקה', dueDate: '2026-10-23', photos: [] }] }] }
  const html = renderToStaticMarkup(createElement(PrintableReport, { report, projectName: 'פרויקט', settings: cloneWorkspace().settings }))
  for (const text of ['אחראי בדיקה', new Intl.DateTimeFormat('he-IL', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date('2026-10-23')), 'משימת מקור:', 'דורש מעקב', 'תקופת דיווח:', 'סיכום והערות']) assert.ok(html.includes(text), text)
  assert.ok(!html.includes('<script>')); assert.ok(html.includes('&lt;script&gt;'))
})


test('Drive rename CORS preflight permits PATCH without invoking authentication or provider writes', async () => {
  const response = await worker.fetch(new Request('https://crm.example.test/api/google/drive/rename', { method: 'OPTIONS', headers: { Origin: 'http://localhost:5173', 'Access-Control-Request-Method': 'PATCH' } }), {})
  assert.equal(response.status, 204)
  assert.ok(response.headers.get('access-control-allow-methods').split(',').includes('PATCH'))
})


test('unexpected API failures expose neither secrets nor provider message bodies in logs or responses', async t => {
  const logs = []; t.mock.method(console, 'error', (...args) => logs.push(args))
  const response = await worker.fetch(new Request('https://crm.example.test/api/public-config?token=private-query'), { CONFIG: { get: async () => { throw new Error('credential-and-private-mail-content') } } })
  assert.equal(response.status, 500)
  assert.ok(!(await response.text()).includes('credential'))
  const recorded = JSON.stringify(logs)
  assert.ok(!recorded.includes('private-query')); assert.ok(!recorded.includes('private-mail'))
  assert.ok(recorded.includes('/api/public-config'))
})


test('configured developer cannot manage a client-supplied organization without target membership', async t => {
  const privateEnv = { CONFIG: { get: async () => ({ ...config, developerEmails: ['qa@example.test'] }) } }
  let checked = false
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (String(url).endsWith('/auth/v1/user')) return Response.json({ id: 'qa', email: 'qa@example.test' })
    if (String(url).endsWith('/rpc/is_org_admin')) { checked = true; assert.equal(JSON.parse(init.body).target_org, 'unrelated'); return Response.json(false) }
    throw new Error('Unexpected privileged operation')
  })
  t.mock.method(console, 'error', () => undefined)
  const response = await worker.fetch(request('/api/users/password-reset', { orgId: 'unrelated', userId: 'target' }), privateEnv)
  assert.equal(response.status, 403); assert.equal(checked, true)
})

test('organization user deletion cannot cascade into a different organization', async t => {
  const privateEnv = { SUPABASE_SECRET_KEY: 'sb_secret_synthetic_test_only', CONFIG: { get: async () => config } }
  let deleted = false; const calls = []
  t.mock.method(globalThis, 'fetch', async (input, supplied) => {
    calls.push(String(input)); const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url)
    const method = supplied?.method || (typeof input === 'object' ? input.method : 'GET')
    if (url.pathname.endsWith('/auth/v1/user')) return Response.json({ id: 'qa', email: 'qa@example.test' })
    if (url.pathname.endsWith('/rpc/is_org_admin')) return Response.json(true)
    if (url.pathname.endsWith('/rest/v1/memberships')) {
      if (url.searchParams.get('select') === 'org_id') { assert.equal(url.searchParams.get('org_id'), 'neq.org'); return Response.json([{ org_id: 'other-org' }]) }
      return Response.json({ user_id: '10000000-0000-4000-8000-000000000099', role: 'viewer' })
    }
    if (url.pathname.endsWith('/auth/v1/admin/users/10000000-0000-4000-8000-000000000099')) {
      if (method === 'DELETE') deleted = true
      return Response.json({ id: '10000000-0000-4000-8000-000000000099', email: 'target@example.test' })
    }
    throw new Error('Unexpected outbound operation')
  })
  t.mock.method(console, 'error', () => undefined)
  const response = await worker.fetch(request('/api/users/delete', { orgId: 'org', userId: '10000000-0000-4000-8000-000000000099' }), privateEnv)
  assert.equal(response.status, 409, (await response.text()) + JSON.stringify(calls)); assert.equal(deleted, false)
})


test('edit without delete cannot omit, null or replace nested report entities', () => {
  const before = cloneWorkspace(); before.reports = [{ id: 'r', sections: [{ id: 's', items: [{ id: 'i', photos: [{ id: 'photo', url: 'private' }] }] }] }]
  const permissions = normalizePermissions('viewer', { reports: { edit: true } })
  for (const replacement of [undefined, null, {}, [], 'invalid']) {
    const after = structuredClone(before)
    if (replacement === undefined) delete after.reports[0].sections[0].items[0].photos
    else after.reports[0].sections[0].items[0].photos = replacement
    assert.match(workspaceMutationError(before, after, permissions, options), /מחיקה/)
  }
  const after = structuredClone(before); delete after.reports[0].sections
  assert.match(workspaceMutationError(before, after, permissions, options), /מחיקה/)
})


test('downloaded Hebrew CSV and Excel examples round-trip every supported field safely', async () => {
  const { taskImportSample, taskImportExcel } = await server.ssrLoadModule('/src/lib/importSample.ts')
  for (const projectId of ['', 'existing-project']) {
    const csv = taskImportSample(projectId)
    const buffer = new TextEncoder().encode(csv).buffer
    const parsed = await readImportRows(buffer, true)
    assert.equal(parsed.length, 1)
    assert.equal(parsed[0]['פרויקט'], projectId)
    assert.equal(parsed[0]['סטטוס'], 'טרם התחיל')
    assert.equal(parsed[0]['תאריך סיום'], '2026-10-27')
    assert.equal(parsed[0]['הערות'], 'הערה לדוגמה, עם פסיק')
    assert.deepEqual(await readImportRows(await taskImportExcel(projectId), false), parsed)
    assert.deepEqual(await readImportRows(new TextEncoder().encode(csv.replace(/^\uFEFF/, '')).buffer, true), parsed)
  }
})

test('external status API sends only the task-local compare-and-set payload and maps safe errors', async () => {
  const originalFetch = globalThis.fetch
  const calls=[]
  try {
    backend.configureBackend({supabaseUrl:'https://qa.example.test',supabaseAnonKey:'qa-public'})
    globalThis.fetch=async (url,init) => {
      calls.push({url:String(url),body:JSON.parse(init.body)})
      return new Response(JSON.stringify(7),{status:200,headers:{'content-type':'application/json'}})
    }
    await backend.updateExternalTaskStatus('qa-org','qa-task','בוצע','בטיפול')
    assert.equal(calls.length,1)
    assert.ok(calls[0].url.endsWith('/rpc/set_assigned_task_status'))
    assert.deepEqual(calls[0].body,{target_org:'qa-org',target_task:'qa-task',next_status:'בוצע',expected_status:'בטיפול'})
    globalThis.fetch=async () => new Response(JSON.stringify({code:'40001',message:'TASK_STATUS_CONFLICT'}),{status:409,headers:{'content-type':'application/json'}})
    await assert.rejects(backend.updateExternalTaskStatus('qa-org','qa-task','בוצע','בטיפול'),/סטטוס המשימה עודכן/)
    globalThis.fetch=async () => new Response(JSON.stringify({code:'42501',message:'Only the developer can grant Google connection, import, or settings permissions'}),{status:403,headers:{'content-type':'application/json'}})
    await assert.rejects(backend.setOrganizationMemberPermissions('qa-org','qa-user',{}),/רק המפתח/)
  } finally { globalThis.fetch=originalFetch; backend.configureBackend({}) }
})


test('reporting weeks use Sunday through Saturday across Israel DST changes', async () => {
  const {reportWeekPeriod}=await server.ssrLoadModule('/src/lib/reportPeriod.ts')
  assert.deepEqual(reportWeekPeriod('2026-10-20'),{periodStart:'2026-10-18',periodEnd:'2026-10-24'})
  assert.deepEqual(reportWeekPeriod('2026-10-25'),{periodStart:'2026-10-25',periodEnd:'2026-10-31'})
  assert.deepEqual(reportWeekPeriod('2026-03-27'),{periodStart:'2026-03-22',periodEnd:'2026-03-28'})
  assert.throws(() => reportWeekPeriod('2026-02-30'))
})

test('organizational journal refuses unapproved mailboxes before contacting Google', async () => {
  const {handleCommunicationJournal}=await import('../worker/src/communicationJournal.js')
  const originalFetch=globalThis.fetch; let googleCalls=0
  const deps={json:(_request,body,status=200) => Response.json(body,{status}),requireUser:async () => ({id:'actor'}),currentMembership:async () => ({role:'admin'}),allowed:() => true,getGoogleTokens:async () => ({email:'private@example.test'}),googleFetch:async () => {googleCalls++;throw Error('must not ingest')}}
  try {
    globalThis.fetch=async () => Response.json([])
    const response=await handleCommunicationJournal(new Request('https://qa.example.test/api/communication-journal',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({orgId:'40000000-0000-0000-0000-000000000001',threadId:'thread',projectId:'p',taskIds:[],contactIds:[]})}),{}, {supabaseUrl:'https://db.example.test',supabaseAnonKey:'public'},deps)
    assert.equal(response.status,403);assert.equal(googleCalls,0)
    assert.match((await response.json()).error,/אישור מפורש/)
    deps.currentMembership=async () => null
    assert.equal((await handleCommunicationJournal(new Request('https://qa.example.test/api/communication-journal?orgId=40000000-0000-0000-0000-000000000002'),{},{},deps)).status,403)
  } finally {globalThis.fetch=originalFetch}
})

test('journal ingestion ignores forged browser bodies and uses provider-verified messages', async () => {
  const {handleCommunicationJournal}=await import('../worker/src/communicationJournal.js')
  const originalFetch=globalThis.fetch;let stored
  const deps={json:(_request,body,status=200) => Response.json(body,{status}),requireUser:async () => ({id:'actor'}),currentMembership:async () => ({role:'admin'}),allowed:() => true,getGoogleTokens:async () => ({email:'business@example.test'}),googleFetch:async () => Response.json({id:'thread',historyId:'h2',messages:[{id:'verified-message',payload:{headers:[{name:'Cc',value:'copy@example.test'}],parts:[{filename:'plan.pdf',mimeType:'application/pdf',body:{size:12,attachmentId:'provider-file'}}]}}]}),normalize:message => ({id:message.id,from:'contractor@example.test',to:'business@example.test',subject:'Business',date:'2026-10-20T10:00:00Z',body:'verified body'}),admin:() => ({rpc:async (_name,payload) => {stored=payload;return {data:'journal-thread'}}})}
  try {
    globalThis.fetch=async () => Response.json([{email:'business@example.test',active:true}])
    const response=await handleCommunicationJournal(new Request('https://qa.example.test/api/communication-journal',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({orgId:'40000000-0000-0000-0000-000000000001',threadId:'thread',projectId:'p',taskIds:['task-1','task-2'],contactIds:[],messages:[{body:'forged'}]})}),{}, {supabaseUrl:'https://db.example.test',supabaseAnonKey:'public'},deps)
    assert.equal(response.status,200)
    assert.equal(stored.actor,'actor');assert.equal(stored.history,'h2');assert.deepEqual(stored.tasks,['task-1','task-2'])
    assert.equal(stored.messages[0].body,'verified body');assert.equal(stored.messages[0].id,'verified-message');assert.equal(stored.messages[0].cc,'copy@example.test')
    assert.deepEqual(stored.messages[0].attachments,[{name:'plan.pdf',mimeType:'application/pdf',size:12,providerAttachmentId:'provider-file'}])
  } finally {globalThis.fetch=originalFetch}
})


test('Google calendar event IDs scope retries to both mailbox and organization', async () => {
  const {calendarRequestId}=await import('../worker/src/calendarMutations.js')
  const first=await calendarRequestId('owner','org','operation')
  assert.match(first,/^[0-9a-f]{64}$/)
  assert.equal(await calendarRequestId('owner','org','operation'),first)
  assert.notEqual(await calendarRequestId('other-owner','org','operation'),first)
  assert.notEqual(await calendarRequestId('owner','other-org','operation'),first)
})

test('calendar mutations enforce target membership, ownership and ETag before provider writes', async () => {
  const {handleCalendarMutation}=await import('../worker/src/calendarMutations.js')
  let writes=[];let role='admin';let current={id:'event',etag:'v1',organizer:{self:true},start:{dateTime:'2026-10-20T07:00:00Z'}}
  const deps={json:(_request,body,status=200) => Response.json(body,{status}),requireUser:async () => ({id:'owner'}),currentMembership:async () => role ? {role} : null,allowed:role => role==='admin',googleFetch:async (_env,_config,_user,url,options) => {if (!options) return Response.json(current);writes.push({url,options});return Response.json({id:'event',etag:'v2'})}}
  const payload={orgId:'40000000-0000-0000-0000-000000000001',id:'event',etag:'v1',summary:'Changed',start:'2026-10-20T07:00:00Z',end:'2026-10-20T08:00:00Z',attendees:[{email:'must-not-send@example.test'}]}
  const perform=(method='PATCH') => handleCalendarMutation(new Request('https://qa.example.test/api/google/calendar/event',{method,body:JSON.stringify(payload),headers:{'content-type':'application/json'}}),{}, {},deps)
  role=null;assert.equal((await perform()).status,403);assert.equal(writes.length,0)
  role='external';assert.equal((await perform()).status,403);assert.equal(writes.length,0)
  role='admin';current.extendedProperties={private:{ramengOrgId:'different-org'}};assert.equal((await perform()).status,403);assert.equal(writes.length,0);delete current.extendedProperties;current.organizer.self=false;assert.equal((await perform()).status,403);assert.equal(writes.length,0)
  current.organizer.self=true;current.etag='changed';assert.equal((await perform()).status,409);assert.equal(writes.length,0)
  current.etag='v1';assert.equal((await perform()).status,200)
  assert.equal(writes[0].options.headers['If-Match'],'v1')
  assert.equal(new URL(writes[0].url).searchParams.get('sendUpdates'),'none')
  const sent=JSON.parse(writes[0].options.body);assert.equal(sent.attendees,undefined);assert.equal(sent.start.timeZone,'Asia/Jerusalem')
  assert.equal((await perform('DELETE')).status,200)
  assert.equal(writes[1].options.body,undefined)
})

test('retrying calendar creation resolves the existing provider event instead of duplicating it', async t => {
  const privateEnv={CONFIG:{get:async key => key==='rameng:admin-config:v1' ? config : key==='rameng:google-tokens:v2:qa' ? {access_token:'qa-google',expires_at:Date.now()+3600000} : null,put:async () => {}}}
  let event;let posts=0
  t.mock.method(globalThis,'fetch',async (url,init={}) => {
    const target=String(url)
    if (target.endsWith('/auth/v1/user')) return Response.json({id:'qa',email:'qa@example.test'})
    if (target.includes('/rest/v1/memberships')) return Response.json([{role:'admin',permissions:null}])
    if (target.includes('/calendar/v3/calendars/primary/events') && init.method==='POST') {event=JSON.parse(init.body);posts++;return Response.json({error:{message:'already exists'}},{status:409})}
    if (event && target.endsWith(`/events/${event.id}`)) return Response.json({...event,id:event.id,etag:'v1',htmlLink:'https://calendar.google.com/event'})
    throw Error('Unexpected network request')
  })
  const result=await worker.fetch(request('/api/google/calendar/events',{orgId:'40000000-0000-0000-0000-000000000001',requestKey:'local-event',localEventId:'local-event',summary:'QA',start:'2026-10-20T07:00:00Z'}),privateEnv)
  assert.equal(result.status,200);assert.equal(posts,1);assert.match((await result.json()).id,/^[0-9a-f]{64}$/)
  assert.equal(event.extendedProperties.private.ramengOwnerId,'qa')
})


test('primary Google calendar reads all pages and preserves owner-specific provider metadata', async t => {
  const privateEnv={CONFIG:{get:async key => key==='rameng:admin-config:v1' ? config : key==='rameng:google-tokens:v2:qa' ? {access_token:'qa-google',expires_at:Date.now()+3600000} : null,put:async () => {}}}
  const pages=[]
  t.mock.method(globalThis,'fetch',async url => {
    const target=String(url)
    if (target.endsWith('/auth/v1/user')) return Response.json({id:'qa',email:'qa@example.test'})
    if (target.includes('/rest/v1/memberships')) return Response.json([{role:'admin',permissions:null}])
    if (target.includes('/calendar/v3/calendars/primary/events')) {
      const cursor=new URL(target).searchParams.get('pageToken');pages.push(cursor)
      return Response.json(cursor ? {items:[{id:'second',start:{dateTime:'2026-10-21T07:00:00Z'}}]} : {items:[{id:'first',etag:'etag',organizer:{self:true},start:{dateTime:'2026-10-20T07:00:00Z'},extendedProperties:{private:{ramengOwnerId:'qa',ramengLocalEventId:'local-id',ramengOrgId:'organization'}}}],nextPageToken:'next'})
    }
    throw Error('Unexpected outbound request')
  })
  const response=await worker.fetch(request('/api/google/calendar/events?from=2026-10-01T00:00:00Z&to=2026-11-01T00:00:00Z&force=true'),privateEnv)
  assert.equal(response.status,200);assert.deepEqual(pages,[null,'next'])
  const body=await response.json();assert.deepEqual(body.items.map(item=>item.id),['first','second']);assert.equal(body.partial,false);assert.equal(body.items[0].localEventId,'local-id');assert.equal(body.items[0].etag,'etag')
})


test('document column choices preserve order, visibility, legacy defaults and immutable input', async () => {
  const { documentColumns, reportColumnDefaults } = await server.ssrLoadModule('/src/lib/documentColumns.ts')
  const value = [{ key: 'status', visible: false }, { key: 'description', visible: true }, { key: 'status', visible: true }, { key: 'unknown', visible: true }]
  const before = JSON.stringify(value)
  const columns = documentColumns(value, reportColumnDefaults)
  assert.equal(JSON.stringify(value), before)
  assert.deepEqual(columns.slice(0, 2).map(column => column.key), ['status', 'description'])
  assert.equal(columns[0].visible, false)
  assert.equal(new Set(columns.map(column => column.key)).size, reportColumnDefaults.length)
  assert.deepEqual(documentColumns(undefined, reportColumnDefaults), reportColumnDefaults)
  assert.equal(documentColumns(reportColumnDefaults.map(column => ({ ...column, visible: false })), reportColumnDefaults).filter(column => column.visible).length, 1)
})

test('report print and meeting export honor hidden and reordered fields without losing source data', async () => {
  const React = await import('react'); const { renderToStaticMarkup } = await import('react-dom/server')
  const { PrintableReport } = await server.ssrLoadModule('/src/components/Reports.tsx')
  const { meetingHtml } = await server.ssrLoadModule('/src/components/MeetingSummaries.tsx')
  const { reportColumnDefaults, meetingColumnDefaults } = await server.ssrLoadModule('/src/lib/documentColumns.ts')
  const workspace = cloneWorkspace()
  const columns = [{ key:'treatment', visible:true }, ...reportColumnDefaults.filter(column => column.key !== 'treatment').map(column => ({...column,visible:column.key!=='status'}))]
  const report = {id:'r',title:'בדיקה',inspectionDate:'2026-11-02',layout:'table',columns,sections:[{id:'s',title:'בנייה',items:[{id:'i',description:'ממצא',status:'סטטוס פרטי',treatment:'טיפול',photos:[]}]}]}
  const html = renderToStaticMarkup(React.createElement(PrintableReport, {report, projectName:'בדיקה',settings:workspace.settings}))
  assert.ok(html.indexOf('data-column="treatment"') < html.indexOf('data-column="number"'))
  assert.doesNotMatch(html,/סטטוס פרטי/)
  for (const layout of ['cards','photo']) assert.doesNotMatch(renderToStaticMarkup(React.createElement(PrintableReport,{report:{...report,layout},projectName:'בדיקה',settings:workspace.settings})),/סטטוס פרטי/)
  workspace.projects=[{id:'p',name:'בדיקה'}];workspace.tasks=[{id:'t',projectId:'p',title:'בדיקה',status:'סטטוס פרטי'}]
  const summary={title:'סיכום',date:'2026-11-02',projectId:'p',taskIds:['t','removed'],notes:'',taskNotes:{},columns:[{key:'notes',visible:true},...meetingColumnDefaults.filter(column=>column.key!=='notes').map(column=>({...column,visible:column.key!=='status'}))],photos:[{url:'javascript:alert(1)',caption:'bad'},{url:'data:image/png;base64,abc',caption:'<script>caption</script>'}]}
  const exported=meetingHtml(summary,workspace)
  assert.ok(exported.indexOf('<th>הערות לפגישה')<exported.indexOf('<th>משימה'))
  assert.match(exported,/colspan="5"/);assert.doesNotMatch(exported,/סטטוס פרטי|javascript:alert/);assert.match(exported,/&lt;script&gt;caption/)
  assert.equal(report.sections[0].items[0].status,'סטטוס פרטי')
})

test('new task reports inherit the project template and copy its column layout', () => {
  const workspace=cloneWorkspace()
  workspace.projects=[{id:'p',name:'בדיקה',reportTemplateId:'chosen'}]
  workspace.tasks=[{id:'t',projectId:'p',title:'בדיקה',status:'טרם התחיל'}]
  workspace.reportTemplates=[{id:'first',layout:'table',sectionTitles:[]},{id:'chosen',layout:'cards',sectionTitles:[],columns:[{key:'status',visible:false}]}]
  const report=createReportFromTasks(workspace,'p',['t'],{title:'בדיקה'})
  assert.equal(report.layout,'cards');assert.equal(report.columns[0].visible,false)
  report.columns[0].visible=true
  assert.equal(workspace.reportTemplates[1].columns[0].visible,false)
  assert.equal(createReportFromTasks(workspace,'p',['t'],{title:'בדיקה',templateId:'first'}).layout,'table')
})


test('private storage keys accept Hebrew, emoji and long filenames without altering display names', async () => {
  const { storageObjectName } = await server.ssrLoadModule('/src/lib/storageObjectName.ts')
  for (const name of ['תוכנית בעברית.pdf', 'צילום 📷 מהשטח.JPEG', 'plan?.pdf', '../תוכנית.pdf', 'תוכנית'.repeat(500)+'.pdf', 'שם ללא סיומת', '.hidden', 'drawing.TIFF']) {
    const stored=storageObjectName(name)
    assert.match(stored,/^[a-f0-9-]{36}(\.[a-z0-9]{1,12})?$/)
    assert.ok(stored.length<=49)
    assert.notEqual(stored,storageObjectName(name))
    if (name.endsWith('.pdf')) assert.ok(stored.endsWith('.pdf'))
  }
})

test('project file rows keep their project context when no navigation callback is supplied', async () => {
  const React=await import('react'); const {renderToStaticMarkup}=await import('react-dom/server')
  const { FilesPage }=await server.ssrLoadModule('/src/components/CalendarFiles.tsx')
  const workspace=cloneWorkspace();workspace.projects=[{id:'p',name:'פרויקט בדיקה',address:'כתובת בדיקה',clientIds:[]}]
  workspace.files=[{id:'f',projectId:'p',name:'תוכנית.pdf',type:'application/pdf',url:'data:application/pdf;base64,JVBERi0=',version:1,uploadedAt:'2026-11-02'}]
  const savedWindow=globalThis.window;globalThis.window={}
  try {
    const html=renderToStaticMarkup(React.createElement(FilesPage,{workspace,setWorkspace:()=>{},orgId:'org',projectId:'p',canEdit:true}))
    assert.match(html,/פרויקט: פרויקט בדיקה/)
  } finally {globalThis.window=savedWindow}
})


test('one profession selector reconciles legacy dropdowns, keeps old links and follows renames', async () => {
  const {taskProfessionIds,taskProfessionName,withTaskProfession,renameProfession}=await server.ssrLoadModule('/src/lib/taskProfession.ts')
  const {visibleTaskColumns}=await server.ssrLoadModule('/src/lib/taskColumns.ts')
  const w=cloneWorkspace();w.categories=[{id:'a',name:'אדריכלות'},{id:'e',name:'חשמל'}];w.projects=[{id:'p',name:'QA',categoryIds:['a']}]
  w.taskColumns=[{id:'profession',key:'custom.profession',label:'מקצוע',type:'text',visible:true}]
  const old={id:'task',projectId:'p',categoryIds:['a'],custom:{profession:'חשמל',other:'preserve'}};w.tasks=[old]
  assert.equal(taskProfessionName(old,w),'חשמל');assert.deepEqual(taskProfessionIds(old,w),['e','a'])
  assert.equal(visibleTaskColumns(w.taskColumns).some(column=>column.key==='__categories'),false)
  const selected=withTaskProfession(old,'e',w)
  assert.equal(selected.professionId,'e');assert.deepEqual(selected.categoryIds,[]);assert.equal(selected.custom.other,'preserve')
  assert.equal(old.custom.profession,'חשמל')
  w.tasks=[selected];const renamed=renameProfession(w,'e','חשמל ובקרה')
  assert.equal(taskProfessionName(renamed.tasks[0],renamed),'חשמל ובקרה');assert.equal(renamed.tasks[0].custom.profession,'חשמל ובקרה')
  const report=createReportFromTasks(renamed,'p',['task'],{title:'QA'})
  assert.equal(report.sections.find(section=>section.items.length)?.title,'חשמל ובקרה')
})

test('developer error reports redact secrets, fix the recipient and deduplicate repeated failures', async () => {
  const {enqueueApplicationError,deliverApplicationError,safeDiagnostic}=await import('../worker/src/applicationErrors.js')
  const values=new Map();const local={CONFIG:{get:async key=>values.get(key)||null,put:async(key,value)=>values.set(key,JSON.parse(value))}}
  const input={orgId:'org',userId:'user',operation:'workspace-save',code:'P0001',page:'tasks',message:'Category error token=private "password":"do-not-send" https://secret.test/?token=private sb_secret_private'}
  const first=await enqueueApplicationError(local,input,['sender'])
  assert.equal((await enqueueApplicationError(local,input,['other'])).duplicate,true)
  const sent=[];const result=await deliverApplicationError(local,first.key,first.report,{tokens:async()=>({}),send:async(id,message)=>{sent.push({id,message});return new Response('{}')}})
  assert.equal(result.state,'sent');assert.equal(sent.length,1);assert.equal(sent[0].message.to,'moshe.sch.idf@gmail.com')
  assert.doesNotMatch(sent[0].message.body,/private|do-not-send|secret\.test/)
  await deliverApplicationError(local,first.key,first.report,{tokens:async()=>({}),send:async()=>{throw Error('must not resend')}})
  assert.equal(sent.length,1)
  assert.match(safeDiagnostic('Bearer abc eyJabc.def.ghi'),/redacted/)
})

test('ambiguous diagnostic delivery is not automatically resent; disconnected reports stay queued', async()=>{
  const {enqueueApplicationError,deliverApplicationError}=await import('../worker/src/applicationErrors.js')
  const values=new Map();const local={CONFIG:{get:async key=>values.get(key)||null,put:async(key,value)=>values.set(key,JSON.parse(value))}}
  const item=await enqueueApplicationError(local,{orgId:'org',userId:'u',operation:'save',message:'failed'},['sender'])
  assert.equal((await deliverApplicationError(local,item.key,item.report,{tokens:async()=>null,send:async()=>{throw Error('must not send')}})).state,'pending')
  const result=await deliverApplicationError(local,item.key,item.report,{tokens:async()=>({}),send:async()=>{throw Error('network interrupted')}})
  assert.equal(result.state,'uncertain')
  assert.equal((await deliverApplicationError(local,item.key,item.report,{tokens:async()=>({}),send:async()=>{throw Error('must not retry')}})).state,'uncertain')
})

test('external invitation uses a contextual Gmail message with secure Supabase setup and server verified names', async t=>{
  const kv=new Map([['rameng:admin-config:v1',config],['rameng:google-tokens:v2:qa',{access_token:'qa-google-token',email:'qa@example.test',expires_at:Date.now()+3600000}]])
  const local={SUPABASE_SECRET_KEY:'test-service-key',CONFIG:{get:async key=>kv.get(key)||null,put:async(key,value)=>kv.set(key,JSON.parse(value))}}
  let mail='';let generated=0;let upserts=0
  t.mock.method(globalThis,'fetch',async(input,init={})=>{
    const url=new URL(input instanceof Request?input.url:String(input));const method=input instanceof Request?input.method:init.method||'GET'
    const body=input instanceof Request?await input.clone().text():init.body
    if(url.pathname.endsWith('/auth/v1/user'))return Response.json({id:'qa',email:'qa@example.test'})
    if(url.pathname.endsWith('/rpc/is_org_admin'))return Response.json(true)
    if(url.pathname.endsWith('/rpc/get_workspace_state'))return Response.json([{data:{projects:[{id:'p',name:'שם פרויקט מאומת'}],tasks:[{id:'task',projectId:'p',title:'משימה מאומתת',dueDate:'2026-11-20'}]}}])
    if(url.pathname.endsWith('/auth/v1/admin/users'))return Response.json({users:[],aud:'authenticated'})
    if(url.pathname.endsWith('/auth/v1/admin/generate_link')){generated++;return Response.json({id:'external',email:'external@example.test',action_link:'https://qa.supabase.co/auth/v1/verify?token=secret-link&type=invite',properties:{action_link:'https://qa.supabase.co/auth/v1/verify?token=secret-link&type=invite'}})}
    if(url.pathname.endsWith('/memberships')){
      if(method==='POST'){upserts++;return new Response(null,{status:201})}
      return url.searchParams.get('select')==='role'?Response.json(null):Response.json([{role:'admin',permissions:null}])
    }
    if(url.hostname==='gmail.googleapis.com'&&url.pathname.endsWith('/messages/send')){const raw=JSON.parse(body).raw;mail=Buffer.from(raw,'base64url').toString('utf8');return Response.json({id:'sent'})}
    throw Error(`Unexpected ${method} ${url.pathname}`)
  })
  t.mock.method(console,'error',()=>undefined)
  const response=await worker.fetch(request('/api/users/invite',{orgId:'org',email:'external@example.test',name:'אחראי',role:'external',projectId:'p',taskId:'task',taskTitle:'forged'}),local)
  assert.equal(response.status,200,await response.clone().text());assert.equal(generated,1);assert.equal(upserts,1)
  const encoded=mail.split('Content-Transfer-Encoding: base64\r\n\r\n')[1].replace(/\r\n/g,'')
  const text=Buffer.from(encoded,'base64').toString('utf8')
  assert.match(text,/שם פרויקט מאומת/);assert.match(text,/משימה מאומתת/);assert.match(text,/עדכנו סטטוס/);assert.match(text,/secret-link/);assert.doesNotMatch(text,/forged/)
  const reply=await response.json();assert.equal(reply.invited,true);assert.equal('action_link' in reply,false)
})


test('offline diagnostics retain sanitized account-scoped reports and flush after reconnect', async t=>{
  const reporter=await server.ssrLoadModule('/src/lib/errorReporting.ts')
  const saved=globalThis.localStorage;const values=new Map()
  globalThis.localStorage={getItem:key=>values.get(key)||null,setItem:(key,value)=>values.set(key,value)}
  backend.configureBackend({supabaseUrl:'https://qa.supabase.co',supabaseAnonKey:'qa-public'})
  t.mock.method(backend.getBackend().auth,'getSession',async()=>({data:{session:{access_token:'qa-token'}}}))
  t.mock.method(globalThis,'fetch',async()=>{throw Error('offline')})
  reporter.setErrorReportingContext('org','tasks','qa')
  try{
    await reporter.reportClientError('workspace-save',new Error('save failed token=private'))
    const queued=values.get('rameng-pending-errors:org:qa');assert.match(queued,/save failed/);assert.doesNotMatch(queued,/private/)
    t.mock.method(globalThis,'fetch',async(_url,init)=>{assert.equal(JSON.parse(init.body).orgId,'org');return Response.json({state:'sent'})})
    await reporter.flushPendingReports()
    assert.deepEqual(JSON.parse(values.get('rameng-pending-errors:org:qa')),[])
  }finally{globalThis.localStorage=saved;backend.configureBackend({});reporter.setErrorReportingContext('','','')}
})


test('application error endpoint is authenticated, fixes the recipient and derives the actor', async t=>{
  let sends=0;let mime=''
  const {privateEnv,kv}=projectMailFixture(t,async(url,init)=>{assert.ok(url.pathname.endsWith('/messages/send'));sends++;mime=Buffer.from(JSON.parse(init.body).raw,'base64url').toString('utf8');return Response.json({id:'diagnostic'})})
  const body={orgId:'org',userId:'forged',to:'other@example.test',operation:'workspace-save',code:'P0001',message:'Category error token=do-not-send'}
  assert.equal((await worker.fetch(request('/api/application-errors',body,false),privateEnv)).status,401)
  const response=await worker.fetch(request('/api/application-errors',body),privateEnv)
  assert.equal(response.status,200);assert.equal((await response.json()).state,'sent');assert.match(mime,/To: moshe.sch.idf@gmail.com/)
  const item=[...kv.entries()].find(([key])=>key.startsWith('application-error:'))[1]
  assert.equal(item.userId,'qa');assert.doesNotMatch(item.message,/do-not-send/)
  await worker.fetch(request('/api/application-errors',body),privateEnv);assert.equal(sends,1)
})

test('application diagnostics cannot target an organization outside the caller membership', async t=>{
  t.mock.method(globalThis,'fetch',async url=>String(url).endsWith('/auth/v1/user')?Response.json({id:'qa'}):String(url).includes('/rest/v1/memberships')?Response.json([]):Promise.reject(Error('No provider or service write permitted')))
  t.mock.method(console,'error',()=>undefined)
  assert.equal((await worker.fetch(request('/api/application-errors',{orgId:'unrelated',message:'forged'}),env)).status,403)
})


test('outgoing Hebrew MIME gives every unformatted block an explicit right alignment and retains deliberate alignment', async t => {
  const { privateEnv } = googleFixture(t, async (url, init) => {
    if (url.pathname.includes('/threads/')) return Response.json({messages:[{payload:{headers:[{name:'Message-ID',value:'<original@example.test>'}]}}]})
    const payload = JSON.parse(init.body)
    const raw = Buffer.from(payload.raw, 'base64url').toString('utf8')
    assert.match(raw, /In-Reply-To: <original@example.test>/)
    const encoded = raw.match(/Content-Type: text\/html[^]*?base64\r\n\r\n([A-Za-z0-9+/=\r\n]+)/)?.[1]
    const html = Buffer.from(encoded, 'base64').toString('utf8')
    assert.match(html, /<p dir="rtl" style="text-align:right;direction:rtl;">שלום/)
    assert.doesNotMatch(html, /<script/)
    return Response.json({id:'sent',threadId:'incoming'})
  })
  const result = await worker.fetch(request('/api/google/gmail/send', {to:'qa@example.test',subject:'בדיקה',body:'שלום',html:'<p>שלום</p><script>bad()</script>',threadId:'incoming'}), privateEnv)
  assert.equal(result.status, 200)
  const html = mailContent('<p>שלום</p><p style="text-align:center">כותרת</p><div><p>תוכן</p></div>').html
  assert.doesNotMatch(html, /max-width:640px/)
  assert.match(html, /style="direction:rtl;text-align:center"|style="direction:rtl;text-align:center;"/)
  assert.equal((html.match(/text-align:right/g) || []).length, 4)
})

test('calendar derives deadlines from current tasks through move, clear, delete and invalid dates', async () => {
  const {taskCalendarDates} = await server.ssrLoadModule('/src/lib/taskCalendar.ts')
  const task = {dueDate:'2026-11-13',startDate:'2026-11-12',followUpDate:'2026-11-14'}
  assert.deepEqual(taskCalendarDates(task,'due').map(item=>item.date),['2026-11-13'])
  assert.deepEqual(taskCalendarDates({...task,dueDate:'2026-11-20'},'due').map(item=>item.date),['2026-11-20'])
  assert.deepEqual(taskCalendarDates({...task,dueDate:undefined},'due'),[])
  assert.deepEqual(taskCalendarDates({dueDate:'2026-02-30'},'due'),[])
  assert.deepEqual([].flatMap(task=>taskCalendarDates(task,'due')),[])
})


const { taskGoogleEvents, syncTaskCalendar, handleTaskCalendarSync } = await import('../worker/src/taskCalendarSync.js')
function taskGoogleFixture() {
  const events = new Map(); const writes = []; let generation = 0
  const google = async (_env, _config, _user, target, init = {}) => {
    const url = new URL(target), id = url.pathname.split('/').at(-1)
    if (!init.method) return id === 'events' ? Response.json({items:[...events.values()].filter(event=>event.status!=='cancelled')}) : events.has(id) ? Response.json(events.get(id)) : Response.json({}, {status:404})
    writes.push({method:init.method,id,body:init.body?JSON.parse(init.body):null})
    assert.equal(url.searchParams.get('sendUpdates'),'none')
    if (init.method==='POST') {
      const body = JSON.parse(init.body)
      if (events.has(body.id)) return Response.json({}, {status:409})
      assert.equal(body.attendees, undefined)
      events.set(body.id,{...body,etag:`v${++generation}`})
      return Response.json(events.get(body.id))
    }
    const current = events.get(id)
    if (!current || current.status==='cancelled') return Response.json({}, {status:410})
    assert.equal(init.headers['If-Match'],current.etag)
    if (init.method==='DELETE') {events.set(id,{...current,status:'cancelled',etag:`v${++generation}`});return new Response(null,{status:204})}
    events.set(id,{...current,...JSON.parse(init.body),etag:`v${++generation}`})
    return Response.json(events.get(id))
  }
  return {events,writes,google,env:{CONFIG:{put:async()=>{}}}}
}

test('Google task plan includes start-only, distinct deadlines and follow-up days, deduplicates days and respects Jerusalem time', async()=>{
  const workspace = {projects:[{id:'p',name:'פרויקט'}],tasks:[{id:'t',projectId:'p',title:'בדיקה',status:'בטיפול',startDate:'2026-11-13'}]}
  let events = await taskGoogleEvents(workspace,'user','org')
  assert.equal(events.length,1);assert.deepEqual(events[0].start,{date:'2026-11-13'});assert.deepEqual(events[0].end,{date:'2026-11-14'})
  assert.match(events[0].summary,/תחילת משימה/)
  workspace.tasks[0] = {...workspace.tasks[0],dueDate:'2026-11-13',followUpDate:'2026-11-14',scheduledTime:'09:30'}
  events=await taskGoogleEvents(workspace,'user','org')
  assert.equal(events.length,2);assert.match(events[0].summary,/תחילת משימה \/ סיום משימה/)
  assert.equal(events[0].start.dateTime,'2026-11-13T07:30:00.000Z');assert.equal(events[0].end.dateTime,'2026-11-13T08:30:00.000Z')
  await assert.rejects(taskGoogleEvents({...workspace,tasks:[{id:'t',title:'invalid',startDate:'2026-02-30'}]},'user','org'))
  await assert.rejects(taskGoogleEvents({...workspace,tasks:[{id:'t',title:'invalid',startDate:'2026-03-27',scheduledTime:'02:30'}]},'user','org'))
})

test('Google task synchronization creates, retries without duplicates, moves, renames, clears, deletes and restores a deleted event', async()=>{
  const fixture=taskGoogleFixture();const workspace={projects:[],tasks:[{id:'t',title:'בדיקה',startDate:'2026-11-13'}]}
  const sync=()=>syncTaskCalendar(fixture.env,{},'user','org',workspace,fixture.google)
  assert.equal((await sync()).created,1)
  const initial=[...fixture.events.keys()][0]
  assert.equal((await sync()).unchanged,1);assert.equal(fixture.writes.length,1)
  workspace.tasks[0].startDate='2026-11-14';workspace.tasks[0].title='מעודכן'
  assert.equal((await sync()).updated,1);assert.equal(fixture.events.get(initial).start.date,'2026-11-14')
  workspace.tasks[0].startDate=''
  assert.equal((await sync()).deleted,1)
  workspace.tasks[0].startDate='2026-11-13'
  assert.equal((await sync()).created,1)
  assert.equal([...fixture.events.values()].filter(event=>event.status!=='cancelled').length,1)
  assert.equal((await sync()).unchanged,1)
  workspace.tasks=[];assert.equal((await sync()).deleted,1)
})

test('Google task sync clears incompatible fields for both all-day and timed transitions', async () => {
  const fixture = taskGoogleFixture()
  const task = {id:'t',title:'timed transition',dueDate:'2026-12-12'}
  const workspace = {projects:[],tasks:[task]}
  const sync = () => syncTaskCalendar(fixture.env,{},'user','org',workspace,fixture.google)
  assert.equal((await sync()).created,1)
  const id = [...fixture.events.keys()][0]
  task.dueTime = '18:20'
  assert.equal((await sync()).updated,1)
  assert.equal(fixture.writes.at(-1).id,id)
  for (const key of ['start','end']) assert.equal(fixture.writes.at(-1).body[key].date,null)
  assert.equal(fixture.events.get(id).start.dateTime,'2026-12-12T16:20:00.000Z')
  assert.equal((await sync()).unchanged,1)
  delete task.dueTime
  assert.equal((await sync()).updated,1)
  assert.equal(fixture.writes.at(-1).id,id)
  for (const key of ['start','end']) {
    assert.equal(fixture.writes.at(-1).body[key].dateTime,null)
    assert.equal(fixture.writes.at(-1).body[key].timeZone,null)
  }
  assert.equal((await sync()).unchanged,1)
  assert.equal(fixture.events.size,1)
})

test('Google task synchronization never changes ordinary meetings, other organizations or other accounts', async()=>{
  const fixture=taskGoogleFixture()
  const markers=await taskGoogleEvents({projects:[],tasks:[{id:'other',title:'other',dueDate:'2026-11-13'}]},'user','other-org')
  fixture.events.set('manual',{id:'manual',summary:'ordinary',etag:'v0'})
  fixture.events.set('foreign', {...markers[0],id:'foreign',etag:'v1'})
  const result=await syncTaskCalendar(fixture.env,{},'user','org',{tasks:[],projects:[]},fixture.google)
  assert.equal(result.deleted,0);assert.equal(fixture.writes.length,0)
  assert.equal(fixture.events.size,2)
})

test('Google task synchronization fails closed on partial lists and reports write conflicts without deleting the existing event', async()=>{
  let writes=0
  await assert.rejects(syncTaskCalendar({}, {},'u','o',{tasks:[],projects:[]},async(_e,_c,_u,_url,init)=>{if(init)writes++;return Response.json({items:[],nextPageToken:'loop'})}))
  assert.equal(writes,0)
  const fixture=taskGoogleFixture();const workspace={projects:[],tasks:[{id:'t',title:'task',dueDate:'2026-11-13'}]}
  await syncTaskCalendar(fixture.env,{},'u','o',workspace,fixture.google)
  workspace.tasks[0].dueDate='2026-11-14'
  const result=await syncTaskCalendar(fixture.env,{},'u','o',workspace,async(...args)=>args[4]?.method==='PATCH'?Response.json({}, {status:412}):fixture.google(...args))
  assert.equal(result.failed,1);assert.equal(result.deleted,0)
  assert.equal([...fixture.events.values()][0].start.date,'2026-11-13')
})

test('Google task synchronization bounds provider writes and converges on a large workspace', async()=>{
  const fixture=taskGoogleFixture();const workspace={projects:[],tasks:Array.from({length:23},(_,i)=>({id:`t${i}`,title:'task',dueDate:'2026-11-13'}))}
  let result=await syncTaskCalendar(fixture.env,{},'u','o',workspace,fixture.google)
  assert.equal(result.created,10);assert.equal(result.failed,13)
  result=await syncTaskCalendar(fixture.env,{},'u','o',workspace,fixture.google)
  assert.equal(result.created,10);assert.equal(result.failed,3)
  result=await syncTaskCalendar(fixture.env,{},'u','o',workspace,fixture.google)
  assert.equal(result.created,3);assert.equal(result.failed,0)
})

test('task Google sync endpoint rechecks org permissions and uses saved caller-filtered tasks, ignoring browser task payloads', async t=>{
  const fixture=taskGoogleFixture();const org='40000000-0000-0000-0000-000000000001'
  let reads=0
  t.mock.method(globalThis,'fetch',async(url,init)=>{assert.match(String(url),/rpc\/get_workspace_state$/);assert.equal(init.headers.authorization,'Bearer caller');assert.deepEqual(JSON.parse(init.body),{target_org:org});reads++;return Response.json([{data:{tasks:[{id:'saved',title:'saved',startDate:'2026-11-13'}],projects:[]}}])})
  const deps={requireUser:async()=>({id:'u'}),currentMembership:async()=>({role:'admin'}),allowed:()=>true,json:(_r,data,status=200)=>Response.json(data,{status}),googleFetch:fixture.google}
  const req=payload=>new Request('https://qa.test/api/google/calendar/tasks/sync',{method:'POST',headers:{authorization:'Bearer caller'},body:JSON.stringify({orgId:org,...payload})})
  const config={supabaseUrl:'https://qa.supabase.test',supabaseAnonKey:'anon'}
  assert.equal((await handleTaskCalendarSync(req({ownerId:'other'}),fixture.env,config,deps)).status,409)
  assert.equal((await handleTaskCalendarSync(req({}),fixture.env,config,{...deps,allowed:()=>false})).status,403)
  assert.equal(reads,0)
  const response=await handleTaskCalendarSync(req({tasks:[{id:'forged',title:'forged',dueDate:'2026-11-15'}]}),fixture.env,config,deps)
  assert.equal((await response.json()).synced,true)
  assert.equal([...fixture.events.values()][0].extendedProperties.private.ramengTaskId,'saved')
  assert.equal(reads,1)
})

test('task Google sync route denies anonymous, viewer and hidden calendar access before touching Google', async t => {
  mockAuth(t, 'admin', { calendar: { view: false, create: true, edit: true, delete: true } })
  const body = { orgId: '40000000-0000-0000-0000-000000000001' }
  assert.equal((await worker.fetch(request('/api/google/calendar/tasks/sync', body, false), env)).status, 401)
  assert.equal((await worker.fetch(request('/api/google/calendar/tasks/sync', body), env)).status, 403)
})

test('concurrent Google task sync and an uncertain creation response never create duplicate events', async () => {
  const fixture = taskGoogleFixture()
  const workspace = { projects: [], tasks: [{ id: 't', title: 'task', startDate: '2026-11-13' }] }
  const run = () => syncTaskCalendar(fixture.env, {}, 'u', 'o', workspace, fixture.google)
  const results = await Promise.all([run(), run()])
  assert.equal(results.reduce((sum, result) => sum + result.failed, 0), 0)
  assert.equal(fixture.events.size, 1)
  workspace.tasks.push({ id: 'uncertain', title: 'uncertain', startDate: '2026-11-13' })
  let uncertain = true
  const google = async (...args) => {
    const response = await fixture.google(...args)
    if (args[4]?.method === 'POST' && uncertain) { uncertain = false; throw Error('Response lost after provider creation') }
    return response
  }
  assert.equal((await syncTaskCalendar(fixture.env, {}, 'u', 'o', workspace, google)).failed, 1)
  assert.equal((await run()).unchanged, 2)
  assert.equal(fixture.events.size, 2)
})


test('overlapping page scroll locks release safely in either order and preserve the original overflow', async () => {
  const original=globalThis.document
  globalThis.document={body:{style:{overflow:''}}}
  try {
    const menu=lockPageScroll(),dialog=lockPageScroll()
    menu();assert.equal(document.body.style.overflow,'hidden')
    dialog();assert.equal(document.body.style.overflow,'')
    dialog();assert.equal(document.body.style.overflow,'')
    document.body.style.overflow='auto'
    const first=lockPageScroll(),second=lockPageScroll()
    second();assert.equal(document.body.style.overflow,'hidden')
    first();assert.equal(document.body.style.overflow,'auto')
  } finally {globalThis.document=original}
})

test('shared workspace saves require a positive version acknowledgement and never fall back to an unversioned write', async () => {
  const originalFetch = globalThis.fetch
  const requests = []
  let result = { status: 200, body: 9 }
  globalThis.fetch = async input => {
    const url = String(input instanceof Request ? input.url : input)
    assert.match(url, /\/rest\/v1\/rpc\/save_workspace_state$/)
    requests.push(url)
    return new Response(JSON.stringify(result.body), {status:result.status,headers:{'content-type':'application/json'}})
  }
  backend.configureBackend({configured:true,supabaseUrl:'https://qa-backend.example.test',supabaseAnonKey:'disposable-qa-key',apiBase:''})
  try {
    assert.deepEqual(await backend.saveOrganizationWorkspace('qa-org','qa-user',cloneWorkspace(),8),{version:9})
    for (const response of [{status:200,body:null},{status:200,body:8},{status:404,body:{code:'PGRST202',message:'save_workspace_state missing from schema cache'}},{status:403,body:{code:'42501',message:'permission denied'}},{status:409,body:{code:'P0001',message:'WORKSPACE_VERSION_CONFLICT'}}]) {
      result=response
      await assert.rejects(backend.saveOrganizationWorkspace('qa-org','qa-user',cloneWorkspace(),8))
    }
    assert.equal(requests.length,6)
  } finally {
    backend.configureBackend({configured:false,supabaseUrl:'',supabaseAnonKey:'',apiBase:''})
    globalThis.fetch=originalFetch
  }
})

test('custom task statuses update the existing calendar event without changing its schedule or sending invitations', async () => {
  const fixture=taskGoogleFixture()
  const workspace={projects:[{id:'p',name:'QA project'}],tasks:[{id:'t',projectId:'p',title:'QA task',status:'בטיפול',dueDate:'2026-11-27'}]}
  const sync=()=>syncTaskCalendar(fixture.env,{},'user','org',workspace,fixture.google)
  assert.equal((await sync()).created,1)
  const eventId=[...fixture.events.keys()][0]
  for (const status of ['QA בדיקה מותאמת','בוצע','QA נפתח מחדש']) {
    workspace.tasks[0].status=status
    assert.equal((await sync()).updated,1)
    assert.equal(fixture.events.size,1)
    assert.equal(fixture.events.get(eventId).start.date,'2026-11-27')
    assert.ok(fixture.events.get(eventId).description.includes(`סטטוס: ${status}`))
  }
  assert.equal((await sync()).unchanged,1)
})
