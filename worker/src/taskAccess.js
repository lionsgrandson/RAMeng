export function eligibleAssignment(workspace, task, contact) {
  if (!task || !contact || task.externalContactId !== contact.id) return false
  if (!task.projectId) return true
  const project = workspace.projects?.find(project => project.id === task.projectId)
  return !!project && [...(project.clientIds || []), ...(project.contactIds || [])].includes(contact.id)
}
export async function accessHash(token) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))),byte=>byte.toString(16).padStart(2,'0')).join('')
}
export function externalTaskProjection(task, statuses) {
  return {title:task.title,description:task.externalDescription || '',dueDate:task.dueDate || '',dueTime:task.dueTime || '',status:task.status,statuses:statuses.filter(status=>['בטיפול','בוצע'].includes(status))}
}
export async function taskAccess(request, admin, authorized) {
  const token = request.headers.get('authorization')?.replace(/^Bearer /,'') || ''
  const denied = () => Object.assign(new Error('הקישור פג תוקף או שהגישה בוטלה'),{status:403})
  if (!/^[a-f0-9]{64}$/.test(token)) throw denied()
  const hash = await accessHash(token)
  const grant = await admin.from('task_deliveries').select('*').eq('access_hash',hash).maybeSingle()
  if (grant.error) throw Object.assign(new Error('המשימה אינה זמינה כרגע. נסו שוב.'),{status:503})
  const row=grant.data
  if (!row || row.state!=='sent' || row.access_revoked_at || Date.parse(row.access_expires_at)<=Date.now() || !row.access_expires_at) throw denied()
  if (!await authorized(row)) throw denied()
  const result = await admin.from('workspace_state').select('data').eq('org_id',row.org_id).single()
  if(result.error) throw Object.assign(new Error('טעינת המשימה נכשלה. נסו שוב.'),{status:503})
  const workspace=result.data.data, task=workspace.tasks.find(task=>task.id===row.task_id),contact=workspace.contacts.find(contact=>contact.id===row.contact_id)
  if (!eligibleAssignment(workspace,task,contact) || contact.email?.trim().toLowerCase()!==row.recipient.trim().toLowerCase()) throw denied()
  if(request.method==='POST') {
    const reader=request.body?.getReader();let size=0,text=''
    const decoder=new TextDecoder()
    if(reader)while(true){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>32768){await reader.cancel();throw Object.assign(new Error('התגובה ארוכה מדי'),{status:413})}text+=decoder.decode(value,{stream:true})}
    text+=decoder.decode()
    let body;try{body=JSON.parse(text)}catch{body={}}
    if(!body || typeof body!=='object')body={}
    if(!/^[0-9a-f-]{36}$/i.test(body.requestKey || '') || typeof body.body!=='string' || !body.body.trim() || body.body.length>4000 || (body.status && !['בטיפול','בוצע'].includes(body.status))) throw Object.assign(new Error('יש להזין תגובה תקינה'),{status:400})
    const saved=await admin.rpc('respond_task_access',{target_hash:hash,target_request:body.requestKey,response_body:body.body,response_status:body.status || null})
    if(saved.error) throw Object.assign(new Error('שמירת התגובה נכשלה. רעננו את המשימה ונסו שוב.'),{status:saved.error.code==='42501'?403:409})
    return {ok:true}
  }
  return {task:externalTaskProjection(task,workspace.taskStatuses || [])}
}
