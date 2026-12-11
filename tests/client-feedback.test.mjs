import { test,after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import worker from '../worker/src/index.js'
import { mailRecipients,recipientList } from '../shared/mailRecipients.js'
import { zonedInstant } from '../shared/deadlines.js'
import { handleTaskMailPreferences } from '../worker/src/taskMailPreferences.js'
import { composeInternalTaskDigest } from '../worker/src/taskReminderDigest.js'
import { runTaskDeliveries } from '../worker/src/taskDelivery.js'
import { mailRewriteConfig,rewriteMail } from '../worker/src/mailRewrite.js'

const server=await createServer({configFile:false,optimizeDeps:{noDiscovery:true,include:[],entries:[]},cacheDir:'node_modules/.vite-feedback',server:{middlewareMode:true,hmr:false},appType:'custom'})
after(()=>server.close())
const {cloneWorkspace}=await server.ssrLoadModule('/src/seed.ts')
const {taskSaveErrorMessage}=await server.ssrLoadModule('/src/lib/taskSaveError.ts')
const {taskMailFields,defaultTaskMailText,missingTaskMailText}=await server.ssrLoadModule('/src/lib/taskMailFields.ts')
const {addProfession,importProfessions,clientProfessions}=await server.ssrLoadModule('/src/lib/professions.ts')
const {taskDeadlineFields,isTaskOverdue}=await server.ssrLoadModule('/src/lib/taskTime.ts')
const {planProjectContactImport}=await server.ssrLoadModule('/src/lib/imports.ts')

test('save errors distinguish permissions, external assignments, validation and network failures without exposing raw messages',()=>{
  assert.match(taskSaveErrorMessage({code:'P0001',message:'External assignee requires project access'}),/אחראי חיצוני/)
  assert.match(taskSaveErrorMessage({diagnostic:{code:'42501'},message:'private raw data'}),/הרשאה/)
  assert.match(taskSaveErrorMessage({code:'23514',message:'secret constraint'}),/נתוני המשימה/)
  assert.match(taskSaveErrorMessage({message:'Failed to fetch'}),/חיבור/)
  assert.doesNotMatch(taskSaveErrorMessage({message:'private raw data'}),/private/)
})

test('internal reminder digest is opt-in, workspace-scoped, timezone-aware, and never includes private fields',()=>{
  const member={id:'dev',orgId:'qa-org',active:true,external:false,digestOptIn:true}
  const base={id:'due-a',orgId:'qa-org',assigneeId:'dev',canRead:true,remindersEnabled:true,title:'בדיקת <תג>',dueDate:'2026-12-12',dueTime:'13:15',projectId:'p1',projectName:'פרויקט & א',description:'private-note'}
  const ctx={orgId:'qa-org',member,now:new Date('2026-12-11T22:15:00Z'),rows:[
    base,base,{...base,id:'other-project',projectId:'p2',projectName:'פרויקט ב',title:'משימה נפרדת'},
    {...base,id:'other',orgId:'not-qa-org',title:'other-org-data'},
    {...base,id:'old-assignment',assigneeId:'former',title:'old-assignment'},
    {...base,id:'private',canRead:false,title:'private-task'},
    {...base,id:'disabled',remindersEnabled:false,title:'disabled-task'},
    {...base,id:'done',status:'בוצע',title:'done-task'},
    {...base,id:'future',dueDate:'2026-12-13',title:'future-task'}
  ]}
  const result=composeInternalTaskDigest(ctx)
  assert.equal(result.key,'["qa-org","dev","2026-12-12"]')
  assert.equal(result.count,2)
  assert.match(result.html,/lang="he" dir="rtl"/)
  assert.match(result.html,/&lt;תג&gt;/)
  assert.match(result.html,/פרויקט &amp; א/)
  assert.doesNotMatch(result.text,/private-note|other-org-data|old-assignment|private-task|disabled-task|done-task|future-task/)
  assert.equal(composeInternalTaskDigest({...ctx,member:{...member,external:true}}),null)
  assert.equal(composeInternalTaskDigest({...ctx,member:{...member,digestOptIn:false}}),null)
  assert.equal(composeInternalTaskDigest({...ctx,rows:[{...base,dueDate:'2026-12-13'}]}),null)
  const batch=composeInternalTaskDigest({...ctx,rows:Array.from({length:53},(_,i)=>({...base,id:'q'+i}))})
  assert.equal(batch.count,50)
  assert.equal(batch.omitted,3)
})

test('task email defaults are per account, validate keys, and distinguish no defaults from an empty selection',async()=>{
  const kv=new Map()
  const env={CONFIG:{async get(key){return kv.has(key)?JSON.parse(kv.get(key)):null},async put(key,value){kv.set(key,value)}}}
  const run=(userId,body)=>handleTaskMailPreferences({method:body?'PUT':'GET'},env,{},{
    requireUser:async()=>({id:userId}),parseBody:async()=>body,apiJson:(_request,result,status=200)=>({result,status})
  })
  assert.deepEqual((await run('qa-account-a')).result,{fieldIds:null})
  assert.deepEqual((await run('qa-account-a',{fieldIds:['dueDate','title','title']})).result,{fieldIds:['dueDate','title']})
  assert.deepEqual((await run('qa-account-b')).result,{fieldIds:null})
  assert.equal((await run('qa-account-a',{fieldIds:['assignee']})).status,400)
  assert.deepEqual((await run('qa-account-a')).result,{fieldIds:['dueDate','title']})
  assert.deepEqual((await run('qa-account-a',{fieldIds:[]})).result,{fieldIds:[]})
  assert.deepEqual((await run('qa-account-a')).result,{fieldIds:[]})
})

test('task mail defaults never include private descriptions and repeated insertion is idempotent',()=>{
  const workspace={projects:[{id:'p',name:'Project'}],team:[],contacts:[],categories:[]}
  const task={title:'Task',projectId:'p',description:'PRIVATE SECRET',externalDescription:'Approved description',dueDate:'2026-12-15',status:'Open',priority:'Normal',createdAt:'2026-12-11'}
  const fields=taskMailFields(task,workspace);const text=defaultTaskMailText(fields)
  assert.doesNotMatch(text,/Approved description|Project/);assert.match(text,/Task/);assert.match(text,/2026-12-15/);assert.equal(missingTaskMailText(fields.filter(field=>field.id==='description'),text),'תיאור לשיתוף: Approved description');assert.doesNotMatch(JSON.stringify(fields),/PRIVATE SECRET/);assert.doesNotMatch(text,/Open/)
  assert.equal(missingTaskMailText(fields.filter(field=>field.selectedByDefault),text),'')
  assert.equal(missingTaskMailText(fields.filter(field=>field.id==='status'),text),'סטטוס: Open')
  assert.equal(taskMailFields({...task,projectId:undefined},workspace).some(field=>field.id==='project'),false)
})

test('all 42 supplied disciplines import idempotently, retain ids, and accept later additions',()=>{
  let workspace=cloneWorkspace();workspace.categories=[{id:'existing',name:' חשמל '}]
  const result=importProfessions(workspace)
  assert.equal(clientProfessions.length,42);assert.equal(result.categories.length,42)
  assert.equal(result.categories.find(item=>item.id==='existing').name,' חשמל ')
  assert.deepEqual(importProfessions(result),result)
  assert.equal(addProfession(result,'\u200fחשמל').id,'existing')
  assert.equal(addProfession(result,'מקצוע נוסף').workspace.categories.length,43)
})
test('recipient validation deduplicates within and across To CC BCC and rejects every injection channel',()=>{
  assert.deepEqual(mailRecipients({to:'A@example.test, b@example.test',cc:'a@example.test; c@example.test',bcc:'C@example.test,d@example.test'}),{to:['A@example.test','b@example.test'],cc:['c@example.test'],bcc:['d@example.test']})
  for(const field of ['to','cc','bcc'])assert.throws(()=>mailRecipients({[field]:'a@example.test\r\nBcc: hidden@example.test'}))
  assert.throws(()=>recipientList('invalid'));assert.throws(()=>recipientList('A <a@example.test>'))
})
test('deadline instants distinguish scheduling, legacy dates, DST and configured zones',()=>{
  assert.equal(zonedInstant('2026-11-25','14:30'),'2026-11-25T12:30:00.000Z')
  assert.equal(zonedInstant('2026-07-01','14:30'),'2026-07-01T11:30:00.000Z')
  assert.equal(zonedInstant('2026-11-25','14:30','America/New_York'),'2026-11-25T19:30:00.000Z')
  assert.throws(()=>zonedInstant('2026-03-27','02:30'));assert.throws(()=>zonedInstant('2026-10-25','01:30'));assert.throws(()=>zonedInstant('2026-02-30','12:00'))
  assert.throws(()=>taskDeadlineFields('','14:00'))
  const base={status:'בטיפול',dueDate:'2026-11-25'}
  assert.equal(isTaskOverdue(base,new Date('2026-11-25T21:59:00Z')),false)
  assert.equal(isTaskOverdue({...base,...taskDeadlineFields(base.dueDate,'14:30')},new Date('2026-11-25T12:31Z')),true)
  assert.equal(isTaskOverdue({...base,...taskDeadlineFields(base.dueDate,'14:30')},new Date('2026-11-25T12:29Z')),false)
})
test('contact association preview reuses changed existing contacts, supports multiple projects and reports ambiguity',()=>{
  const existing=[{id:'c',name:'Old name',email:'ARCH@example.test',notes:'keep',tags:[],status:'פעיל'}]
  const projects=[{id:'p1',name:'אחד',clientIds:[]},{id:'p2',name:'שניים',clientIds:[]},{id:'x',name:'כפול',clientIds:[]},{id:'y',name:'כפול',clientIds:[]}]
  const incoming=[{id:'new',name:'Architect',email:'arch@example.test',projectReferences:'אחד;שניים;לא קיים;כפול',tags:[],status:'פעיל'}]
  const plan=planProjectContactImport(existing,projects,incoming)
  assert.equal(plan.added,0);assert.equal(plan.associations,2);assert.equal(plan.issues.length,2);assert.equal(plan.contacts[0].notes,'keep')
  assert.deepEqual(plan.projects.slice(0,2).map(item=>item.contactIds),[['c'],['c']])
  assert.equal(planProjectContactImport(plan.contacts,plan.projects,incoming).associations,0)
  assert.deepEqual(projects[0].contactIds,undefined)
})

const apiRequest=(path,body,method=body?'POST':'GET')=>new Request(`https://qa.example.test${path}`,{method,headers:{authorization:'Bearer qa-token','content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{})})
function gmailFixture(t,handler,role='admin'){
  const config={supabaseUrl:'https://qa.supabase.co',supabaseAnonKey:'public-test',developerEmails:[]}
  const values=new Map([['rameng:admin-config:v1',config],['rameng:google-tokens:v2:qa',{access_token:'test-token',expires_at:Date.now()+3600000,email:'qa@example.test'}]])
  const env={CONFIG:{get:async key=>values.get(key)||null,put:async(key,value)=>values.set(key,JSON.parse(value)),delete:async key=>values.delete(key),list:async({prefix})=>({keys:[...values.keys()].filter(key=>key.startsWith(prefix)).map(name=>({name})),list_complete:true})}}
  t.mock.method(globalThis,'fetch',async(url,init={})=>{
    if(String(url).endsWith('/auth/v1/user'))return Response.json({id:'qa',email:'qa@example.test'})
    if(String(url).includes('/rest/v1/memberships'))return Response.json([{role,permissions:null}])
    assert.equal(init.headers.authorization,'Bearer test-token')
    return handler(new URL(url),init)
  })
  t.mock.method(console,'log',()=>{});t.mock.method(console,'error',()=>{})
  return env
}
test('Google OAuth authorization uses the requesting environment and rejects a cross-environment callback',async t=>{
  const env=gmailFixture(t,()=>assert.fail('OAuth mismatch must not contact Google'))
  const config=await env.CONFIG.get('rameng:admin-config:v1')
  await env.CONFIG.put('rameng:admin-config:v1',JSON.stringify({...config,googleClientId:'qa.apps.googleusercontent.com',googleClientSecret:'fake-test-secret'}))
  const production='https://rameng-crm.rameng-crm-worker.workers.dev'
  const staging='https://staging-rameng-crm.rameng-crm-worker.workers.dev'
  for(const origin of [production,staging]){
    const response=await worker.fetch(new Request(origin+'/api/google/auth-url',{headers:{authorization:'Bearer qa-token'}}),env)
    assert.equal(response.status,200)
    const url=new URL((await response.json()).url)
    assert.equal(url.searchParams.get('redirect_uri'),origin+'/api/google/callback')
    const state=url.searchParams.get('state')
    assert.ok(state)
    const wrongOrigin=origin===production?staging:production
    const wrong=await worker.fetch(new Request(wrongOrigin+'/api/google/callback?code=fake&state='+state),env)
    assert.equal(wrong.status,400)
    assert.ok(await env.CONFIG.get('rameng:oauth-state:'+state))
  }
})
test('sent mail queries Gmail SENT including direct Gmail sends, server search, paging and attachments',async t=>{
  const env=gmailFixture(t,async url=>{
    if(url.pathname.endsWith('/profile'))return Response.json({historyId:'901'})
    if(url.pathname.endsWith('/labels/INBOX'))return Response.json({messagesUnread:8})
    if(url.pathname.endsWith('/messages')){assert.equal(url.searchParams.get('labelIds'),'SENT');assert.equal(url.searchParams.get('q'),'to:architect@example.test');assert.equal(url.searchParams.get('pageToken'),'next');return Response.json({messages:[{id:'sent-directly'}],nextPageToken:'more'})}
    return Response.json({id:'sent-directly',threadId:'t',labelIds:['SENT'],payload:{headers:[{name:'To',value:'architect@example.test'}],parts:[{filename:'plan.pdf',partId:'1',mimeType:'application/pdf',body:{attachmentId:'attachment',size:100}}]},snippet:'sent externally'})
  })
  const response=await worker.fetch(apiRequest('/api/google/gmail/inbox?folder=sent&q=to%3Aarchitect%40example.test&pageToken=next'),env)
  assert.equal(response.status,200);const result=await response.json();assert.equal(result.messages[0].incoming,false);assert.equal(result.messages[0].attachments[0].name,'plan.pdf');assert.equal(result.historyId,'901');assert.equal(result.unreadCount,8);assert.equal(result.nextPageToken,'more')
})
for(const condition of ['unchanged','changed','expired','rate-limit'])test(`incremental Gmail history ${condition} never downloads mailbox bodies`,async t=>{
  const env=gmailFixture(t,async url=>{assert.ok(url.pathname.endsWith('/history'));assert.equal(url.searchParams.get('startHistoryId'),'900');return condition==='expired'?Response.json({error:{}},{status:404}):condition==='rate-limit'?Response.json({error:{}},{status:429}):Response.json({historyId:'901',history:condition==='changed'?[{messagesDeleted:[{message:{id:'gone'}}],labelsRemoved:[{message:{id:'read'},labelIds:['UNREAD']}]}]:[]})})
  const response=await worker.fetch(apiRequest('/api/google/gmail/changes?historyId=900'),env)
  assert.equal(response.status,condition==='rate-limit'?429:200)
  const result=await response.json();if(condition!=='rate-limit'){assert.equal(result.changed,condition!=='unchanged');assert.equal(result.reset,condition==='expired')}
})
test('multi-recipient MIME contains correct To CC BCC and thread reference headers',async t=>{
  let raw=''
  const env=gmailFixture(t,async(url,init)=>{
    if(url.pathname.includes('/threads/'))return Response.json({messages:[{payload:{headers:[{name:'Message-ID',value:'<original@example.test>'}]}}]})
    raw=Buffer.from(JSON.parse(init.body).raw,'base64url').toString('utf8');assert.equal(JSON.parse(init.body).threadId,'thread');return Response.json({id:'sent',threadId:'thread'})
  })
  const response=await worker.fetch(apiRequest('/api/google/gmail/send',{to:'one@example.test,two@example.test',cc:'two@example.test,copy@example.test',bcc:'blind@example.test',subject:'שלום',body:'טקסט',threadId:'thread'}),env)
  assert.equal(response.status,200);assert.match(raw,/To: one@example.test, two@example.test\r\n/);assert.match(raw,/Cc: copy@example.test\r\n/);assert.match(raw,/Bcc: blind@example.test\r\n/);assert.match(raw,/In-Reply-To: <original@example.test>/)
})
for(const role of ['viewer','external'])test(`${role} cannot queue task mail or read private mail changes`,async t=>{
  const env=gmailFixture(t,()=>assert.fail('must not contact Google'),role)
  assert.equal((await worker.fetch(apiRequest('/api/task-deliveries',{orgId:'org',taskId:'t'}),env)).status,403)
  if(role==='external')assert.equal((await worker.fetch(apiRequest('/api/google/gmail/changes?historyId=900'),env)).status,403)
})

function memoryOutbox(records){
  const rows=records.map(row=>({...row}));const admin={from(table){assert.equal(table,'task_deliveries');let conditions=[];let patch;let count=Infinity
    const query={select(){return query},update(value){patch=value;return query},eq(key,value){conditions.push(row=>row[key]===value);return query},lte(key,value){conditions.push(row=>row[key]<=value);return query},order(){return query},limit(value){count=value;return query},then(resolve,reject){return Promise.resolve().then(()=>{const selected=rows.filter(row=>conditions.every(condition=>condition(row))).slice(0,count);if(patch)for(const row of selected)Object.assign(row,patch);return {data:selected.map(row=>({...row})),error:null}}).then(resolve,reject)}};return query}}
  return {admin,rows}
}
const queued={id:'delivery',state:'pending',sender_id:'u',org_id:'o',task_id:'t',recipient:'architect@example.test',scheduled_at:'2026-11-24T00:00:00Z',next_attempt_at:'2026-11-24T00:00:00Z',revision:0,attempts:0}
const now=new Date('2026-11-24T09:00:00Z')
test('concurrent notification workers atomically send once and sent records never retry',async()=>{
  const {admin,rows}=memoryOutbox([queued]);let sends=0;const dependencies={authorized:async()=>true,connect:async()=>{},send:async()=>{sends++;return Response.json({id:'sent',threadId:'thread'})}}
  await Promise.all([runTaskDeliveries(admin,dependencies,{now}),runTaskDeliveries(admin,dependencies,{now})]);assert.equal(sends,1);assert.equal(rows[0].state,'sent');await runTaskDeliveries(admin,dependencies,{now});assert.equal(sends,1)
})
for(const outcome of ['future','cancelled','revoked','network','rejected','rate-limit','stale'])test(`outbox ${outcome} respects scheduling, cancellation, retry and uncertainty`,async()=>{
  const row={...queued,...(outcome==='future'?{scheduled_at:'2027-01-01T00:00:00Z'}:outcome==='cancelled'?{state:'cancelled'}:outcome==='stale'?{state:'sending',delivery_started_at:'2026-11-24T08:00:00Z'}:{})};const {admin,rows}=memoryOutbox([row]);let sends=0
  const dependencies={authorized:async()=>outcome!=='revoked',connect:async()=>{if(outcome==='rejected')throw new Error('OAuth unavailable')},send:async()=>{sends++;if(outcome==='network')throw new Error('network');return Response.json({}, {status:outcome==='rate-limit'?429:200})}}
  await runTaskDeliveries(admin,dependencies,{now});assert.equal(rows[0].state,{future:'pending',cancelled:'cancelled',revoked:'cancelled',network:'uncertain',rejected:'pending','rate-limit':'pending',stale:'uncertain'}[outcome]);assert.equal(sends,['network','rate-limit'].includes(outcome)?1:0)
  if(['rejected','rate-limit'].includes(outcome)){assert.ok(rows[0].next_attempt_at>now.toISOString());await runTaskDeliveries(admin,dependencies,{now});assert.equal(rows[0].attempts,1)}
})
test('mail rewrite is opt-in, bounded, preserves draft-only payload and does not retain provider response',async()=>{
  assert.throws(()=>mailRewriteConfig({},{}));assert.throws(()=>mailRewriteConfig({MAIL_AI_PROVIDER:'compatible',MAIL_AI_ENDPOINT:'http://bad',MAIL_AI_API_KEY:'key',MAIL_AI_MODEL:'model'},{}))
  const config=mailRewriteConfig({MAIL_AI_PROVIDER:'openai',MAIL_AI_API_KEY:'key',MAIL_AI_MODEL:'model',MAIL_AI_DAILY_LIMIT:'3'},{});assert.equal(config.dailyLimit,3)
  const output=await rewriteMail('שלום\nנא לעדכן','mail-clarity',config,async(url,init)=>{const payload=JSON.parse(init.body);assert.equal(payload.input,'שלום\nנא לעדכן');assert.equal(payload.store,false);assert.equal(payload.max_output_tokens,4000);assert.equal(payload.mailbox,undefined);return Response.json({output:[{content:[{type:'output_text',text:'שלום,\nנא לעדכן.'}]}]})})
  assert.equal(output,'שלום,\nנא לעדכן.')
})
