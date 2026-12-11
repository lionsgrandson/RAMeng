// Pure composition only. Not called by the Worker scheduler or an email sender.
const closed = new Set(['בוצע','סגור'])
const entities = {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}
const html = value => String(value).replace(/[&<>"']/g, char=>entities[char])
const clean = (value, length = 180) => typeof value === 'string' ? value.trim().slice(0,length) : ''
function validDate(value) {
  if (typeof value !== 'string' || !/^d{4}-d{2}-d{2}$/.test(value)) return false
  const stamp = Date.parse(value+'T00:00:00Z')
  return Number.isFinite(stamp) && new Date(stamp).toISOString().slice(0,10) === value
}
function dateLabel(now, zone) {
  const parts = new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now)
  const values = Object.fromEntries(parts.map(({type,value})=>[type,value]))
  return values.year+'-'+values.month+'-'+values.day
}

// Supply only one authorized workspace and freshly checked internal-member context.
export function composeInternalTaskDigest({ orgId, member, rows, now, timeZone = 'Asia/Jerusalem' }) {
  if (!orgId || !member?.id || member.orgId !== orgId || member.active !== true ||
      member.external !== false || member.digestOptIn !== true || !Number.isFinite(now?.getTime?.())) return null
  const today = dateLabel(now, timeZone)
  const seen = new Set()
  const projects = new Map()
  let count = 0, omitted = 0
  for (const row of rows || []) {
    if (row.orgId !== orgId || row.assigneeId !== member.id || row.canRead !== true ||
        row.remindersEnabled !== true || row.completedAt || closed.has(row.status) ||
        !row.id || seen.has(row.id) || !/^\d{4}-\d{2}-\d{2}$/.test(row.dueDate || '') || row.dueDate > today) continue
    seen.add(row.id)
    if (count >= 50) { omitted++; continue }
    const projectKey = row.projectId || ''
    if (!projects.has(projectKey)) projects.set(projectKey, {
      name: clean(row.projectName) || 'ללא פרויקט', tasks: [],
    })
    const suffix = /^\d{2}:\d{2}$/.test(row.dueTime || '') ? ' '+row.dueTime : ''
    projects.get(projectKey).tasks.push({ title: clean(row.title) || 'משימה ללא שם', deadline: row.dueDate + suffix })
    count++
  }
  if (!count) return null
  const groups = [...projects.values()]
  const subject = 'סיכום משימות יומי'
  const extra = omitted ? 'יש '+omitted+' משימות נוספות במערכת.' : ''
  const text = [subject, ...groups.map(group=>group.name+'\n'+group.tasks.map(row=>row.title+' — '+row.deadline).join('\n')),extra].filter(Boolean).join('\n\n')
  return {
    key: JSON.stringify([orgId, member.id, today]),
    subject, text,
    html: '<div lang="he" dir="rtl"><h1>'+subject+'</h1>'+groups.map(group=>'<h2>'+html(group.name)+'</h2><ul>'+group.tasks.map(row=>'<li>'+html(row.title)+' — <bdi>'+html(row.deadline)+'</bdi></li>').join('')+'</ul>').join('')+(extra?'<p>'+html(extra)+'</p>':'')+'</div>',
    count, omitted,
  }
}
