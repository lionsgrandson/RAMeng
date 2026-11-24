// Persistent outbox: atomically claim each row, recheck authority and recipient,
// and never retry ambiguous provider outcomes. Scheduling uses UTC instants.
export async function runTaskDeliveries(admin, dependencies, { senderId, orgId, id, limit = 10, now = new Date() } = {}) {
  const iso = now.toISOString()
  const stale = await admin.from('task_deliveries').update({state:'uncertain',error:'השליחה נקטעה. בדקו את תיקיית נשלח לפני שליחה נוספת.'}).eq('state','sending').lte('delivery_started_at',new Date(now.getTime()-15*60000).toISOString())
  if (stale.error) throw new Error('שחזור תור השליחה נכשל')
  let query = admin.from('task_deliveries').select('*').eq('state','pending').lte('scheduled_at',iso).lte('next_attempt_at',iso).order('next_attempt_at').limit(limit)
  if (senderId) query = query.eq('sender_id',senderId)
  if (orgId) query = query.eq('org_id',orgId)
  if (id) query = query.eq('id',id)
  const pending = await query
  if (pending.error) throw new Error('טעינת תור השליחה נכשלה')
  let sent = 0; let failed = 0
  for (const row of pending.data || []) {
    const claimed = await admin.from('task_deliveries').update({state:'sending',delivery_started_at:iso,attempts:row.attempts+1,revision:row.revision+1}).eq('id',row.id).eq('state','pending').eq('revision',row.revision).select('id')
    if (claimed.error || !claimed.data?.length) continue
    let attempted = false
    try {
      const allowed = await dependencies.authorized(row)
      if (!allowed) { await admin.from('task_deliveries').update({state:'cancelled',error:'המשימה, איש הקשר או הרשאות השולח השתנו. יש לבדוק ולאשר שליחה מחדש.'}).eq('id',row.id).eq('state','sending'); continue }
      await dependencies.connect(row.sender_id)
      attempted = true
      const response = await dependencies.send(row)
      if (!response.ok) {
        attempted = response.status >= 500 || response.status === 408
        throw Object.assign(new Error(attempted ? 'לא התקבל אישור ודאי לשליחה. בדקו את תיקיית נשלח.' : 'Google דחה את השליחה'),{retryable:response.status===429 || response.status===403})
      }
      const message = await response.json()
      const saved = await admin.from('task_deliveries').update({state:'sent',sent_at:iso,error:null,gmail_message_id:message.id,gmail_thread_id:message.threadId}).eq('id',row.id).eq('state','sending')
      if (saved.error) throw new Error('המייל נשלח, אך האישור לא נשמר. אין לשלוח שוב.')
      sent++
      try { await dependencies.onSent?.(row,message) } catch { /* Delivery success is independent of UI associations. */ }
    } catch (error) {
      failed++
      const retry = !attempted && row.attempts < 4
      await admin.from('task_deliveries').update({state:attempted ? 'uncertain' : retry ? 'pending' : 'failed',next_attempt_at:new Date(now.getTime()+Math.min(3600000,60000*2**Math.min(row.attempts+1,6))).toISOString(),error:String(error.message).slice(0,500)}).eq('id',row.id).eq('state','sending')
    }
  }
  return {sent,failed}
}
