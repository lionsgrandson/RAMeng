const unavailable = () => Object.assign(new Error('אחסון המייל אינו זמין כרגע. הטיוטה נשארת פתוחה; נסו שוב.'),{status:503,category:'temporarily_unavailable',dependency:'supabase_database'})
export const staleDraft = () => Object.assign(new Error('הטיוטה השתנתה או נמחקה בכרטיסייה אחרת. יש לפתוח אותה מחדש לפני עריכה.'),{status:409,category:'stale_draft',dependency:'mail_draft'})

export async function readDraftRecord(admin,userId,key) {
 const result = await admin.from('mail_draft_records').select('*').eq('user_id',userId).eq('key',key).maybeSingle()
 if (result.error) throw unavailable()
 return result.data
}
export async function seedDraftRecord(admin,userId,key,context,data) {
 const result = await admin.from('mail_draft_records').upsert({user_id:userId,key,context,data},{onConflict:'user_id,key',ignoreDuplicates:true})
 if (result.error?.code==='23505')throw staleDraft()
 if (result.error) throw unavailable()
}
export async function providerDraftRecords(admin,userId,ids) {
 if(!ids.length)return []
 const result=await admin.from('mail_draft_records').select('key,context,revision,provider_id').eq('user_id',userId).in('provider_id',ids)
 if(result.error)throw unavailable()
 return result.data || []
}
export async function providerDraftOwners(admin,userId,ids) {
 if(!ids.length)return []
 const result=await admin.from('mail_draft_provider_owners').select('provider_id,draft_key').eq('user_id',userId).in('provider_id',ids)
 if(result.error)throw unavailable()
 return result.data || []
}
export async function resolveDraftIdentity(admin,userId,key,context,providerId) {
 let row=await readDraftRecord(admin,userId,key)
 if(!row && providerId){
  const owner=await admin.from('mail_draft_provider_owners').select('draft_key').eq('user_id',userId).eq('provider_id',providerId).maybeSingle()
  if(owner.error)throw unavailable()
  if(owner.data){key=owner.data.draft_key;row=await readDraftRecord(admin,userId,key);if(!row)throw staleDraft();context=row.context;if(row.data && row.data.draftId!==providerId)throw staleDraft()}
 }
 return {key,context,row}
}
export async function rememberProviderDraft(admin,userId,providerId,key) {
 const saved=await admin.from('mail_draft_provider_owners').upsert({user_id:userId,provider_id:providerId,draft_key:key},{onConflict:'user_id,provider_id',ignoreDuplicates:true})
 if(saved.error)throw unavailable()
 const owner=await admin.from('mail_draft_provider_owners').select('draft_key').eq('user_id',userId).eq('provider_id',providerId).maybeSingle()
 if(owner.error)throw unavailable()
 if(owner.data?.draft_key!==key)throw staleDraft()
}
export async function claimDraft(admin,userId,key,context,revision) {
 if (revision !== undefined && (!Number.isSafeInteger(revision) || revision < 0)) throw staleDraft()
 const result = await admin.rpc('claim_mail_draft',{target_user:userId,target_key:key,target_context:context,expected_revision:revision ?? 0})
 if (result.error) {
  if (['PT409','40001','55P03'].includes(result.error.code)) throw staleDraft()
  throw unavailable()
 }
 return result.data
}
export async function finishDraft(admin,row,data) {
 const result = await admin.from('mail_draft_records').update({data,busy_until:null,updated_at:new Date().toISOString()}).eq('user_id',row.user_id).eq('key',row.key).eq('revision',row.revision).select('revision').maybeSingle()
 if (result.error) throw unavailable()
 if (!result.data) throw staleDraft()
 return row.revision
}
export async function removeUncommittedDraft(admin,row) {
 const result=await admin.from('mail_draft_records').delete().eq('user_id',row.user_id).eq('key',row.key).eq('revision',row.revision).select('key').maybeSingle()
 if(result.error)throw unavailable()
 if(!result.data)throw staleDraft()
}
export async function recentDrafts(admin,userId,offset=0,query='') {
 const result = await admin.rpc('list_mail_draft_summaries',{target_user:userId,search_term:query,offset_rows:offset})
 if (result.error) throw unavailable()
 return result.data || []
}
const uncertainSend = () => Object.assign(new Error('לא ניתן לאשר אם המייל נשלח. בדקו בדואר יוצא ב-Gmail לפני פעולה נוספת; לא תבוצע שליחה כפולה.'),{status:409,category:'send_uncertain',dependency:'gmail'})
export async function beginSend(admin,userId,requestKey,hash) {
 if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestKey || '')) throw Object.assign(new Error('חסר מזהה שליחה תקין. פתחו מחדש את הטיוטה.'),{status:400})
 const row={user_id:userId,request_key:requestKey,request_hash:hash,state:'sending'}
 const inserted=await admin.from('mail_send_operations').insert(row)
 if (!inserted.error) return {row}
 if (inserted.error.code !== '23505') throw unavailable()
 const existing=await admin.from('mail_send_operations').select('*').eq('user_id',userId).eq('request_key',requestKey).maybeSingle()
 if (existing.error || !existing.data) throw unavailable()
 if (existing.data.state !== 'failed' && existing.data.request_hash !== hash) throw Object.assign(new Error('תוכן הטיוטה השתנה לאחר ניסיון שליחה. בדקו את הדואר היוצא לפני יצירת מייל חדש.'),{status:409,category:'send_uncertain'})
 if (existing.data.state === 'sent') return {result:existing.data.result}
 if (existing.data.state !== 'failed') throw uncertainSend()
 const retry=await admin.from('mail_send_operations').update({state:'sending',request_hash:hash}).eq('user_id',userId).eq('request_key',requestKey).eq('state','failed').select('request_key').maybeSingle()
 if (retry.error) throw unavailable()
 if (!retry.data) throw uncertainSend()
 return {row}
}
export async function finishSend(admin,row,state,result=null) {
 const saved=await admin.from('mail_send_operations').update({state,result}).eq('user_id',row.user_id).eq('request_key',row.request_key)
 if (saved.error) throw uncertainSend()
}
