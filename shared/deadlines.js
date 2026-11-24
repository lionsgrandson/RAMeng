export function zonedInstant(date, time, timeZone = 'Asia/Jerusalem') {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error('יש להזין תאריך ושעה תקינים')
  const wall = Date.parse(`${date}T${time}:00Z`)
  const formatter = new Intl.DateTimeFormat('en-CA', { timeZone, year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', second:'2-digit', hourCycle:'h23' })
  const parts = instant => Object.fromEntries(formatter.formatToParts(new Date(instant)).map(part => [part.type, part.value]))
  const offsets = new Set([-36,-12,0,12,36].map(hours => {
    const instant = wall + hours * 3600000; const p = parts(instant)
    return Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}Z`) - instant
  }))
  const candidates = [...offsets].map(offset => wall - offset).filter(instant => { const p = parts(instant); return `${p.year}-${p.month}-${p.day}` === date && `${p.hour}:${p.minute}` === time })
  if (candidates.length !== 1) throw new Error(candidates.length ? 'השעה מופיעה פעמיים במעבר לשעון חורף. בחרו שעה אחרת' : 'התאריך או השעה אינם קיימים. בחרו מועד אחר')
  return new Date(candidates[0]).toISOString()
}
