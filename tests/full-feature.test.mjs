import {test} from 'node:test'
import assert from 'node:assert/strict'
import worker from '../worker/src/index.js'
import {handleDraftV2,handleDraftList} from '../worker/src/mailDrafts.js'
import {beginSend,finishSend} from '../worker/src/mailStore.js'
import {googleReadHash} from '../worker/src/googleSync.js'
import {mergeMailDraftRows} from '../shared/mailDraftRows.js'

function memoryDatabase() {
 const tables={mail_draft_records:[],mail_send_operations:[],mail_draft_provider_owners:[]}
 function from(table) {
  let filters=[],operation='read',values,ignore=false,single=false,projection=''
  const q={select(columns=''){projection=columns;return q},eq(key,value){filters.push(row=>row[key]===value);return q},in(key,values){filters.push(row=>values.includes(row[key]));return q},not(key,_operator,value){filters.push(row=>row[key]!==value);return q},order(){return q},limit(){return q},maybeSingle(){single=true;return q},insert(value){operation='insert';values=value;return q},upsert(value){operation='insert';values=value;ignore=true;return q},update(value){operation='update';values=value;return q},delete(){operation='delete';return q},then(resolve,reject){
   try{
    let rows=tables[table].filter(row=>filters.every(filter=>filter(row)))
    if(operation==='insert'){
     const duplicate=tables[table].some(row=>row.user_id===values.user_id && (table==='mail_draft_records'?row.key===values.key:table==='mail_draft_provider_owners'?row.provider_id===values.provider_id:row.request_key===values.request_key))
     if(duplicate&&!ignore)return Promise.resolve({error:{code:'23505'},data:null}).then(resolve,reject)
     if(!duplicate){tables[table].push({...values,provider_id:table==='mail_draft_records'?values.data?.draftId:values.provider_id,revision:values.revision || 0});if(table==='mail_draft_records'&&values.data?.draftId)tables.mail_draft_provider_owners.push({user_id:values.user_id,provider_id:values.data.draftId,draft_key:values.key})}
     rows=[]
    }
    if(operation==='update')for(const row of rows){Object.assign(row,values);if('data' in values){row.provider_id=values.data?.draftId;if(row.provider_id&&!tables.mail_draft_provider_owners.some(owner=>owner.user_id===row.user_id&&owner.provider_id===row.provider_id))tables.mail_draft_provider_owners.push({user_id:row.user_id,provider_id:row.provider_id,draft_key:row.key})}}
    if(operation==='delete')for(const row of rows){tables[table].splice(tables[table].indexOf(row),1);if(table==='mail_draft_records')tables.mail_draft_provider_owners=tables.mail_draft_provider_owners.filter(owner=>owner.user_id!==row.user_id||owner.draft_key!==row.key)}
    if(projection.includes('draftId:data'))rows=rows.map(row=>({...row,...row.data}))
    return Promise.resolve({error:null,data:single?rows[0] || null:rows.map(row=>({...row}))}).then(resolve,reject)
   }catch(error){return Promise.reject(error).then(resolve,reject)}
  }}
  return q
 }
 const admin={from,async rpc(name,args){if(name==='list_mail_draft_summaries')return {data:tables.mail_draft_records.filter(row=>row.user_id===args.target_user&&row.data).map(row=>({...row,...row.data})).slice(args.offset_rows,args.offset_rows+101)};let row=tables.mail_draft_records.find(row=>row.user_id===args.target_user&&row.key===args.target_key);if(!row){row={user_id:args.target_user,key:args.target_key,context:args.target_context,revision:0,data:null};tables.mail_draft_records.push(row)};if(row.revision!==args.expected_revision)return {error:{code:'PT409'}};if(row.busy_until>Date.now())return {error:{code:'PT409'}};row.revision++;row.busy_until=Date.now()+90000;return {data:{...row}}}}
 return {admin,tables}
}
function draftFixture({record,providerStatus=200,providerFailure=false,denied=false}={}) {
 const {admin,tables}=memoryDatabase(),calls=[]
 if(record)tables.mail_draft_records.push({user_id:'owner',key:'key:context',context:'context',revision:0,data:null,...record,provider_id:record.data?.draftId})
 if(record?.data?.draftId)tables.mail_draft_provider_owners.push({user_id:'owner',provider_id:record.data.draftId,draft_key:'key:context'})
 const deps={requireUser:async()=>{if(denied)throw Object.assign(Error('Denied'),{status:403});return {id:'owner'}},admin:()=>admin,key:async(_user,context)=>`key:${context}`,legacy:async()=>null,json:(_request,body)=>Response.json(body),cleanHtml:value=>value,attachments:value=>value || [],build:async value=>({raw:JSON.stringify(value)}),normalize:message=>({...message,attachments:[]}),googleFetch:async(_env,_config,_user,url,init={})=>{calls.push({url,init});if(providerFailure)throw Error('Network interrupted');return init.method==='DELETE'?new Response(null,{status:providerStatus}):Response.json({id:'provider-draft',message:{id:'message',threadId:'thread',subject:'Provider draft',payload:{headers:[]}}},{status:providerStatus})}}
 const env={CONFIG:{put:async()=>{}}}
 const request=(method,body={})=>new Request('https://qa.test/api/google/gmail/draft-v2?key=context',{method,headers:{'content-type':'application/json'},...(method==='GET'?{}:{body:JSON.stringify({key:'context',...body})})})
 return {admin,tables,calls,deps,env,run:(method,body)=>handleDraftV2(request(method,body),env,{},deps)}
}
test('a deleted draft rejects stale autosave across distinct Worker invocations',async()=>{
 const f=draftFixture({record:{data:{subject:'preserve',draftId:'only-this-draft'}}})
 const deleted=await f.run('DELETE',{revision:0});assert.equal((await deleted.json()).revision,1)
 await assert.rejects(f.run('PUT',{revision:0,to:'x@example.test',subject:'stale',body:'old'}),{status:409,category:'stale_draft'})
 assert.equal(f.tables.mail_draft_records[0].data,null)
 assert.equal(f.calls.length,1);assert.match(f.calls[0].url,/drafts\/only-this-draft$/)
 assert.equal(f.calls[0].init.method,'DELETE')
 const reopened=await (await f.run('GET')).json();assert.equal(reopened.draft,null);assert.equal(reopened.revision,1)
})
test('deleting a draft already absent in Gmail succeeds without touching a thread',async()=>{
 const f=draftFixture({record:{data:{draftId:'gone'}},providerStatus:404})
 assert.equal((await (await f.run('DELETE',{revision:0})).json()).ok,true)
 assert.ok(f.calls.every(call=>!call.url.includes('/threads/')))
})
test('failed provider deletion preserves recoverable draft contents and blocks the stale revision',async()=>{
 const f=draftFixture({record:{data:{draftId:'keep',body:'unsent'}},providerStatus:503})
 await assert.rejects(f.run('DELETE',{revision:0}),{status:503})
 assert.equal(f.tables.mail_draft_records[0].data.body,'unsent')
 await assert.rejects(f.run('PUT',{revision:0}),{category:'stale_draft'})
})
test('an unsynchronized local draft can be deleted without contacting Google',async()=>{
 const f=draftFixture({record:{data:{body:'local',synced:false}}})
 await f.run('DELETE',{revision:0});assert.equal(f.calls.length,0);assert.equal(f.tables.mail_draft_records[0].data,null)
})
test('provider outages preserve a newly edited local draft and return its durable revision',async()=>{
 const f=draftFixture({providerFailure:true})
 const result=await (await f.run('PUT',{revision:0,to:'qa@example.test',subject:'Unsent',body:'keep me',requestKey:crypto.randomUUID()})).json()
 assert.equal(result.draft.synced,false);assert.equal(result.draft.revision,1)
 assert.equal((await (await f.run('GET')).json()).draft.body,'keep me')
})
test('opening a synchronized draft refreshes external Gmail edits before the editor can overwrite them',async()=>{
 const f=draftFixture({record:{data:{subject:'old',draftId:'provider-draft',synced:true}}})
 const result=await (await f.run('GET')).json()
 assert.equal(result.draft.subject,'Provider draft');assert.equal(result.revision,1)
 assert.equal(f.calls.length,1);assert.ok(f.calls.every(call=>!call.init.method))
})
test('opening a Gmail-only draft fetches it once and retains its canonical mailbox identity',async()=>{
 const f=draftFixture()
 const response=await handleDraftV2(new Request('https://qa.test/api/google/gmail/draft-v2?key=context&draftId=provider-draft'),f.env,{},f.deps)
 assert.equal((await response.json()).draft.draftId,'provider-draft');assert.equal(f.calls.length,1)
})
test('a missing Gmail draft is retired instead of recreated from a stale editor',async()=>{
 const f=draftFixture({record:{data:{draftId:'gone'}},providerStatus:404})
 await assert.rejects(f.run('PUT',{revision:0,to:'qa@example.test',subject:'Do not recreate',body:'old'}),{category:'stale_draft'})
 assert.equal(f.calls.length,1);assert.equal(f.calls[0].init.method,'PUT');assert.equal(f.tables.mail_draft_records[0].data,null)
})
test('draft endpoint denies unauthorized users before reading storage or contacting Gmail',async()=>{
 const f=draftFixture({denied:true})
 await assert.rejects(f.run('GET'),{status:403});assert.equal(f.tables.mail_draft_records.length,0);assert.equal(f.calls.length,0)
})
test('draft listing keeps local-only drafts available during Google reconnection',async()=>{
 const f=draftFixture({record:{data:{subject:'Local subject',to:'qa@example.test'}},providerFailure:true})
 const response=await handleDraftList(new Request('https://qa.test/api/google/gmail/drafts'),f.env,{},f.deps)
 const result=await response.json();assert.equal(result.messages.length,1);assert.equal(result.messages[0].subject,'Local subject');assert.ok(result.warning)
})
test('legacy draft import fits the Worker budget and resumes the same page without skipping records',async()=>{
 const f=draftFixture(),keys=['a','b','c'].map(letter=>`mail-draft:owner:${letter.repeat(64)}`)
 f.env.CONFIG.list=async options=>{assert.equal(options.limit,3);return {keys:keys.map(name=>({name})),list_complete:true}}
 f.deps.legacy=async(_env,key)=>({key:'legacy:'+keys.indexOf(key),subject:'Saved local draft',to:'qa@example.test'})
 const first=await (await handleDraftList(new Request('https://qa.test/api/google/gmail/drafts'),f.env,{},f.deps)).json()
 assert.equal(f.tables.mail_draft_records.length,2);assert.equal(first.legacyCursor,'initial')
 const next=await (await handleDraftList(new Request('https://qa.test/api/google/gmail/drafts?legacyCursor=initial'),f.env,{},f.deps)).json()
 assert.equal(f.tables.mail_draft_records.length,3);assert.equal(next.legacyCursor,'')
 assert.equal(new Set(f.tables.mail_draft_records.map(row=>row.context)).size,3)
})
test('a disappeared or temporarily unavailable Gmail draft does not discard successfully loaded rows',async()=>{
 const f=draftFixture()
 f.deps.googleFetch=async(_env,_config,_owner,url)=>{
  if(new URL(url).pathname.endsWith('/drafts'))return Response.json({drafts:[{id:'good'},{id:'gone'},{id:'unavailable'}],nextPageToken:'next'})
  if(url.includes('/gone?'))return new Response(null,{status:404})
  if(url.includes('/unavailable?'))return new Response(null,{status:503})
  return Response.json({id:'good',message:{id:'message',threadId:'thread',subject:'Available draft',payload:{headers:[]}}})
 }
 const result=await (await handleDraftList(new Request('https://qa.test/api/google/gmail/drafts'),f.env,{},f.deps)).json()
 assert.equal(result.messages.length,1);assert.equal(result.messages[0].draftId,'good');assert.equal(result.nextPageToken,'next');assert.match(result.warning,/1 טיוטות/)
})
test('mailbox page merges replace canonical provider aliases without dropping loaded pages or duplicating rows',()=>{
 const rows=mergeMailDraftRows([{draftId:'one',draftKey:'gmail:one'},{draftId:'two',draftKey:'gmail:two'}],[{draftId:'one',draftKey:'legacy:canonical'},{draftKey:'local:three'}])
 assert.deepEqual(rows.map(row=>row.draftKey),['legacy:canonical','gmail:two','local:three'])
 assert.equal(mergeMailDraftRows(rows,[{draftId:'one',draftKey:'legacy:canonical'}]).length,3)
})
test('a pre-migration Gmail context resolves to the existing canonical record for reads, saves and discard',async()=>{
 const f=draftFixture({record:{data:{draftId:'provider-draft',subject:'Canonical',synced:false}}})
 const get=await handleDraftV2(new Request('https://qa.test/api/google/gmail/draft-v2?key=gmail:provider-draft&draftId=provider-draft'),f.env,{},f.deps)
 assert.equal((await get.json()).draft.key,'context')
 await f.run('PUT',{key:'gmail:provider-draft',draftId:'provider-draft',revision:0,to:'qa@example.test',subject:'Updated',body:'keep'})
 assert.equal(f.tables.mail_draft_records.length,1);assert.equal(f.tables.mail_draft_records[0].data.key,'context')
 await f.run('DELETE',{key:'gmail:provider-draft',draftId:'provider-draft',revision:1})
 assert.equal(f.tables.mail_draft_records.length,1);assert.equal(f.tables.mail_draft_records[0].data,null)
 await assert.rejects(f.run('PUT',{key:'gmail:provider-draft',draftId:'provider-draft',revision:0,subject:'stale alias',body:'must not return'}),{category:'stale_draft'})
 assert.equal(f.tables.mail_draft_records.length,1)
})
test('discarding an unopened Gmail-only draft also retains its provider identity tombstone',async()=>{
 const f=draftFixture()
 await f.run('DELETE',{key:'gmail:provider-draft',draftId:'provider-draft',revision:0})
 assert.equal(f.tables.mail_draft_provider_owners.length,1);assert.equal(f.tables.mail_draft_records[0].data,null)
 await assert.rejects(f.run('PUT',{key:'another-context',draftId:'provider-draft',revision:0,subject:'stale',body:'must not reappear'}),{category:'stale_draft'})
 assert.equal(f.tables.mail_draft_records.length,1)
})
test('legacy aliases of retired provider identities are skipped without breaking or resurrecting the draft list',async()=>{
 const f=draftFixture({record:{data:null,revision:2}})
 f.tables.mail_draft_provider_owners.push({user_id:'owner',provider_id:'retired',draft_key:'key:context'})
 f.env.CONFIG.list=async()=>({keys:[{name:'mail-draft:owner:'+('a'.repeat(64))}],list_complete:true})
 f.deps.legacy=async()=>({key:'legacy-alias',draftId:'retired'})
 const response=await handleDraftList(new Request('https://qa.test/api/google/gmail/drafts'),f.env,{},f.deps)
 assert.equal(response.status,200);assert.equal((await response.json()).messages.length,0);assert.equal(f.tables.mail_draft_records.length,1)
})
test('failed deletion of an unopened Gmail draft does not leave a false tombstone that hides its contents',async()=>{
 const f=draftFixture({providerStatus:503})
 await assert.rejects(f.run('DELETE',{key:'gmail:provider-draft',draftId:'provider-draft',revision:0}),{status:503})
 assert.equal(f.tables.mail_draft_records.length,0);assert.equal(f.tables.mail_draft_provider_owners.length,0)
 f.deps.googleFetch=async()=>Response.json({id:'provider-draft',message:{id:'message',subject:'Recovered draft',payload:{headers:[]}}})
 const response=await handleDraftV2(new Request('https://qa.test/api/google/gmail/draft-v2?key=gmail:provider-draft&draftId=provider-draft'),f.env,{},f.deps)
 assert.equal((await response.json()).draft.subject,'Recovered draft')
})
test('duplicate send keys are claimed atomically and successful receipts are replayed without another send',async()=>{
 const {admin}=memoryDatabase(),key=crypto.randomUUID()
 const first=await beginSend(admin,'owner',key,'hash')
 await assert.rejects(beginSend(admin,'owner',key,'hash'),{category:'send_uncertain'})
 await finishSend(admin,first.row,'sent',{id:'sent',threadId:'thread'})
 assert.deepEqual((await beginSend(admin,'owner',key,'hash')).result,{id:'sent',threadId:'thread'})
 assert.ok((await beginSend(admin,'other-owner',key,'different-hash')).row)
})
test('ambiguous sends and changed content cannot be automatically retried; definite rejections can',async()=>{
 const {admin}=memoryDatabase(),key=crypto.randomUUID()
 const first=await beginSend(admin,'owner',key,'hash');await finishSend(admin,first.row,'uncertain')
 await assert.rejects(beginSend(admin,'owner',key,'hash'),{category:'send_uncertain'})
 await assert.rejects(beginSend(admin,'owner',key,'changed'),{category:'send_uncertain'})
 const rejected=await beginSend(admin,'owner',crypto.randomUUID(),'hash');await finishSend(admin,rejected.row,'failed')
 assert.ok((await beginSend(admin,'owner',rejected.row.request_key,'corrected content after definite rejection')).row)
})
test('a stuck Google refresh in an abandoned invocation cannot block the next request',async t=>{
 t.mock.method(console,'log',()=>{});t.mock.method(console,'error',()=>{})
 const config={supabaseUrl:'https://qa.supabase.co',supabaseAnonKey:'public',googleClientId:'client',googleClientSecret:'private'}
 const env={CONFIG:{get:async key=>key.includes('tokens')?{refresh_token:'private',expires_at:1}:config,put:async()=>{}}}
 let refreshes=0,release,started
 const refreshStarted=new Promise(resolve=>{started=resolve})
 t.mock.method(globalThis,'fetch',async url=>{
  if(String(url).includes('/auth/v1/user'))return Response.json({id:'owner'})
  if(String(url).includes('/memberships'))return Response.json([{role:'viewer'}])
  if(String(url).includes('oauth2')){refreshes++;if(refreshes===1){started();return new Promise(resolve=>{release=()=>resolve(Response.json({access_token:'fresh',expires_in:3600}))})}return Response.json({access_token:'fresh',expires_in:3600})}
  if(String(url).includes('/labels/INBOX'))return Response.json({messagesUnread:3})
  throw Error('Unexpected upstream')
 })
 const request=()=>worker.fetch(new Request('https://qa.test/api/google/gmail/unread',{headers:{authorization:'Bearer synthetic'}}),env)
 const abandoned=request();await refreshStarted
 try{const next=await Promise.race([request(),new Promise((_,reject)=>setTimeout(()=>reject(Error('Refresh reused abandoned request I/O')),1000))]);assert.equal(next.status,200);assert.equal((await next.json()).unreadCount,3)}finally{release();await abandoned}
})

async function sendFixture(t,{ambiguous=false}={}){
 const {admin,tables}=memoryDatabase(),owner='owner',context='compose:send-fixture',key=`mail-draft:${owner}:${await googleReadHash(context)}`
 tables.mail_draft_records.push({user_id:owner,key,context,revision:1,data:{body:'Original',requestKey:'stored'},busy_until:null})
 const config={supabaseUrl:'https://qa.supabase.co',supabaseAnonKey:'public'},values=new Map([['rameng:admin-config:v1',config],['rameng:google-tokens:v2:owner',{access_token:'synthetic',expires_at:Date.now()+3600000}]])
 const env={SUPABASE_SECRET_KEY:'synthetic-service',CONFIG:{get:async key=>values.get(key)||null,put:async(key,value)=>values.set(key,value)}}
 let sends=0
 t.mock.method(console,'log',()=>{});t.mock.method(console,'error',()=>{})
 t.mock.method(globalThis,'fetch',async(url,init={})=>{
  const address=new URL(url)
  if(address.pathname.endsWith('/auth/v1/user'))return Response.json({id:owner,email:'qa@example.test'})
  if(address.pathname.endsWith('/memberships'))return Response.json([{role:'admin'}])
  if(address.pathname.includes('/rest/v1/rpc/')){const response=await admin.rpc(address.pathname.split('/').at(-1),JSON.parse(init.body));return Response.json(response.error?response.error:response.data,{status:response.error?409:200})}
  if(address.pathname.includes('/rest/v1/')){
   const table=address.pathname.split('/').at(-1),query=admin.from(table)
   for(const [name,value] of address.searchParams){if(value.startsWith('eq.'))query.eq(name,name==='revision'?Number(value.slice(3)):value.slice(3))}
   if(init.method==='POST')query.insert(JSON.parse(init.body));if(init.method==='PATCH')query.update(JSON.parse(init.body))
   const response=await query
   return Response.json(response.error?response.error:response.data,{status:response.error?409:200})
  }
  assert.match(address.pathname,/(messages|drafts)\/send$/);sends++
  if(ambiguous)throw Error('Connection closed after provider accepted request')
  return Response.json({id:'sent',threadId:'thread'})
 })
 const body={requestKey:crypto.randomUUID(),draftKey:context,draftRevision:1,to:'qa@example.test',subject:'QA',body:'Original'}
 const send=(patch={})=>worker.fetch(new Request('https://qa.test/api/google/gmail/send',{method:'POST',headers:{authorization:'Bearer synthetic','content-type':'application/json'},body:JSON.stringify({...body,...patch})}),env)
 return {send,body,tables,values,key,sends:()=>sends}
}
test('the actual send endpoint replays its durable receipt and stale revisions never reach Gmail',async t=>{
 const f=await sendFixture(t)
 const first=await f.send();assert.equal(first.status,200);assert.equal((await first.json()).id,'sent')
 const replay=await f.send();assert.equal(replay.status,200);assert.equal((await replay.json()).id,'sent');assert.equal(f.sends(),1)
 assert.equal(f.tables.mail_draft_records[0].data,null)
 assert.equal((await f.send({requestKey:crypto.randomUUID()})).status,409);assert.equal(f.sends(),1)
})
test('the actual send endpoint holds an ambiguous outcome across retries without a second provider request',async t=>{
 const f=await sendFixture(t,{ambiguous:true})
 const first=await f.send();assert.equal(first.status,409);assert.equal((await first.json()).category,'send_uncertain')
 assert.equal(f.tables.mail_send_operations[0].state,'uncertain');assert.equal((await f.send()).status,409);assert.equal(f.sends(),1)
 assert.equal(f.tables.mail_draft_records[0].data.body,'Original')
})
test('sending from an older Gmail list context claims and retires the canonical draft only once',async t=>{
 const f=await sendFixture(t);const row=f.tables.mail_draft_records[0];row.data.draftId='provider';row.provider_id='provider';f.tables.mail_draft_provider_owners.push({user_id:'owner',provider_id:'provider',draft_key:f.key})
 const patch={draftKey:'gmail:provider',draftId:'provider'}
 assert.equal((await f.send(patch)).status,200);assert.equal((await f.send(patch)).status,200);assert.equal(f.sends(),1)
 assert.equal(f.tables.mail_draft_records.length,1);assert.equal(f.tables.mail_draft_records[0].data,null)
})
test('a retired legacy composer cannot bypass the new draft protocol when sending',async t=>{
 const f=await sendFixture(t);f.values.set(f.key+':retired','1')
 assert.equal((await f.send({requestKey:undefined})).status,409);assert.equal(f.sends(),0)
})
