// Real deployed Worker and database, inside a newly created disposable QA org.
// Delivery state is simulated; this test never calls Gmail or grants client access.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
export async function outstandingLive({origin,qa,admin,orgId,checked}){
 const load=async()=>{const result=await qa.client.rpc('get_workspace_state',{target_org:orgId});assert.equal(result.error,null);return result.data[0]}
 const original=await load(),contactId='qa-outstanding-contact',taskId='qa-outstanding-task',projectId='qa-outstanding-project'
 const data={...original.data,contacts:[...original.data.contacts,{id:contactId,name:'QA controlled',email:'qa@example.invalid',tags:[],status:'פעיל',createdAt:new Date().toISOString()}],projects:[...original.data.projects,{id:projectId,name:'QA controlled',address:'QA',clientIds:[],status:'בתכנון',progress:0,createdAt:new Date().toISOString()}],taskStatuses:[...new Set([...original.data.taskStatuses,'בטיפול','בוצע'])],tasks:[...original.data.tasks,{id:taskId,title:'QA shared capability',description:'PRIVATE EMAIL MUST NOT LEAK',externalDescription:'Controlled shared description',externalContactId:contactId,status:'בטיפול',priority:'רגילה',order:99,custom:{},createdAt:new Date().toISOString()}]}
 await checked('live database accepts a private projectless assignment and rejects an unrelated project',async()=>{
  const saved=await qa.client.rpc('save_workspace_state',{target_org:orgId,next_data:data,expected_version:original.version});assert.equal(saved.error,null)
  const current=await load(),invalid={...current.data,tasks:current.data.tasks.map(task=>task.id===taskId?{...task,projectId}:task)}
  assert.equal((await qa.client.rpc('save_workspace_state',{target_org:orgId,next_data:invalid,expected_version:current.version})).error?.code,'23514')
 })
 let delivery,token
 await checked('live scheduling is durable and request replay creates one delivery without sending',async()=>{
  const payload={orgId,taskId,contactId,recipient:'qa@example.invalid',subject:'QA scheduled capability',body:'Controlled QA review',requestKey:randomUUID(),scheduledAt:new Date(Date.now()+86400000).toISOString()}
  const first=await qa.call('/api/task-deliveries','POST',payload);assert.equal(first.status,200);delivery=(await first.json()).delivery;assert.equal(delivery.state,'pending')
  const second=await qa.call('/api/task-deliveries','POST',payload);assert.equal(second.status,200);assert.equal((await second.json()).delivery.id,delivery.id)
  const rows=await admin.from('task_deliveries').select('id').eq('org_id',orgId).eq('request_key',payload.requestKey);assert.equal(rows.data.length,1)
  token=delivery.body.match(/#task-access=([0-9a-f]{64})/)?.[1];assert.ok(token)
 })
 const call=(payload)=>fetch(origin+'/api/task-access',{method:payload?'POST':'GET',headers:{authorization:'Bearer '+token,'content-type':'application/json'},...(payload?{body:JSON.stringify(payload)}:{}),signal:AbortSignal.timeout(30000)})
 await checked('live task capability rejects pending, isolates content, deduplicates responses and revokes',async()=>{
  assert.equal((await call()).status,403)
  // Simulated provider receipt on this isolated record only; no email is sent.
  assert.equal((await admin.from('task_deliveries').update({state:'sent',sent_at:new Date().toISOString()}).eq('id',delivery.id).eq('org_id',orgId)).error,null)
  const response=await call();assert.equal(response.status,200);const shared=await response.json();assert.equal(shared.task.description,'Controlled shared description');assert.ok(!JSON.stringify(shared).includes('PRIVATE EMAIL'));assert.ok(!JSON.stringify(shared).includes(contactId))
  const payload={body:'Controlled external response',status:'בוצע',requestKey:randomUUID()}
  assert.equal((await call(payload)).status,200);assert.equal((await call(payload)).status,200)
  const responses=await admin.from('task_access_responses').select('id').eq('delivery_id',delivery.id);assert.equal(responses.data.length,1)
  const task=(await load()).data.tasks.find(task=>task.id===taskId);assert.equal(task.status,'בוצע');assert.equal(task.externalResponse,'Controlled external response')
  const notices=await admin.from('task_notifications').select('state,background_ready').eq('org_id',orgId).eq('task_id',taskId);assert.equal(notices.data.length,1);assert.equal(notices.data[0].background_ready,false)
  assert.equal((await qa.call('/api/task-deliveries','PATCH',{orgId,taskId,id:delivery.id,revision:delivery.revision,action:'revoke'})).status,200)
  assert.equal((await call()).status,403)
 })
}
