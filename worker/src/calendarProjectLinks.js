const prefix = (owner, org) => `calendar-project-link:${owner}:${org}:`
const identity = (calendar, id) => JSON.stringify([calendar, id])
const key = (owner, org, calendar, id) => prefix(owner, org) + encodeURIComponent(identity(calendar,id))

export async function readCalendarProjectLinks(env, owner, org) {
  const links = new Map(); let cursor
  do {
    const page = await env.CONFIG.list({prefix:prefix(owner,org),cursor})
    const records = await Promise.all(page.keys.map(row => env.CONFIG.get(row.name,'json')))
    for (const row of records) if (row && row.orgId === org && row.ownerId === owner) links.set(identity(row.calendarId,row.id),row)
    cursor = page.list_complete ? undefined : page.cursor
  } while (cursor)
  return links
}
export function calendarProjectReference(item, calendar, owner, org, workspace, links) {
  const manual = links.get(identity(calendar.id,item.id)) || (calendar.primary ? links.get(identity('primary',item.id)) : undefined)
  if (manual) return manual.projectId && (!workspace || workspace.projects?.some(project=>project.id===manual.projectId)) ? manual.projectId : ''
  const marker = item.extendedProperties?.private
  if (marker?.ramengOwnerId !== owner || marker.ramengOrgId !== org) return ''
  // Saved task/local-record links are authoritative after a CRM reassignment.
  if (marker.ramengTaskSync) return workspace?.tasks?.find(task=>task.id===marker.ramengTaskId)?.projectId || ''
  const local = workspace?.events?.find(event=>event.id===marker.ramengLocalEventId)
  return local ? local.projectId || '' : marker.ramengProjectId || ''
}
export async function saveCalendarProjectLink(request, env, config, deps) {
  const body = await request.json().catch(()=>({}))
  const user = await deps.requireUser(request,env,config,'calendar','edit')
  if (!body.orgId || !/^[a-zA-Z0-9_-]{1,1024}$/.test(body.id || '') || typeof body.projectId !== 'string') throw Object.assign(new Error('פרטי שיוך האירוע אינם תקינים'),{status:400})
  const calendarId = body.calendarId || 'primary'
  if (typeof calendarId !== 'string' || !calendarId || calendarId.length > 1024 || /[\r\n]/.test(calendarId)) throw Object.assign(new Error('מזהה יומן אינו תקין'),{status:400})
  const workspace = await deps.workspace(request,env,config,user,body.orgId,'calendar','edit')
  if (body.projectId && !workspace.projects.some(project=>project.id===body.projectId)) throw Object.assign(new Error('הפרויקט אינו זמין בחשבון שלך'),{status:403})
  const response = await deps.googleFetch(env,{...config,dailyGoogleRead:false},user.id,`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(body.id)}`)
  if (!response.ok) throw Object.assign(new Error('האירוע אינו זמין בחשבון Google שלך'),{status:response.status===404?404:503})
  const event = await response.json(); const marker = event.extendedProperties?.private
  if (marker?.ramengOrgId && (marker.ramengOrgId !== body.orgId || marker.ramengOwnerId !== user.id)) throw Object.assign(new Error('האירוע שייך לארגון או לחשבון אחר'),{status:403})
  if (marker?.ramengTaskSync || workspace.events?.some(item=>item.id===marker?.ramengLocalEventId && item.taskId)) throw Object.assign(new Error('שיוך אירוע של משימה מתעדכן דרך המשימה עצמה.'),{status:409})
  if (workspace.events?.some(item=>item.id===marker?.ramengLocalEventId)) throw Object.assign(new Error('יש לעדכן את שיוך אירוע המערכת מתוך היומן במערכת.'),{status:409})
  await env.CONFIG.put(key(user.id,body.orgId,calendarId,body.id),JSON.stringify({orgId:body.orgId,ownerId:user.id,calendarId,id:body.id,projectId:body.projectId}))
  return deps.json(request,{ok:true,projectId:body.projectId})
}
