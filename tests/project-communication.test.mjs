import test from 'node:test'
import assert from 'node:assert/strict'
import worker from '../worker/src/index.js'
import {projectContacts,projectContactEmails} from '../shared/projectContacts.js'
import {calendarProjectReference} from '../worker/src/calendarProjectLinks.js'
const org='40000000-0000-0000-0000-000000000001'
const data=()=>({projects:[{id:'p',clientIds:['client'],contactIds:['consultant','client']},{id:'other',clientIds:['other']}],contacts:[{id:'client',email:'CLIENT@example.test'},{id:'consultant',email:'consultant@example.test'},{id:'other',email:'other@example.test'}],tasks:[{id:'task',projectId:'p'}],events:[{id:'local',projectId:'p'}]})
const req=(path,body,authorized=true)=>new Request('https://qa.example.test'+path,{method:body?'PUT':'GET',headers:{'content-type':'application/json',...(authorized?{authorization:'Bearer session'}:{})},...(body?{body:JSON.stringify(body)}:{})})
function fixture(t,provider,{workspace=data(),role='admin',permissions=null,mailboxEmail='owner@example.test'}={}){
 const config={supabaseUrl:'https://qa.supabase.co',supabaseAnonKey:'public',developerEmails:[]}
 const kv=new Map([['rameng:admin-config:v1',config],['rameng:google-tokens:v2:owner',{access_token:'google-owner',email:mailboxEmail,expires_at:Date.now()+3600000}]])
 const writes=[];const calls=[]
 const env={CONFIG:{get:async key=>kv.get(key)||null,put:async(key,value)=>{writes.push(key);try{kv.set(key,JSON.parse(value))}catch{kv.set(key,value)}},delete:async key=>kv.delete(key),list:async({prefix})=>({keys:[...kv.keys()].filter(key=>key.startsWith(prefix)).map(name=>({name})),list_complete:true})}}
 t.mock.method(globalThis,'fetch',async(target,init={})=>{
  const url=new URL(target)
  if(url.pathname.endsWith('/auth/v1/user'))return Response.json({id:'owner',email:'owner@example.test'})
  if(url.pathname.endsWith('/rest/v1/memberships'))return Response.json(url.searchParams.has('org_id') && url.searchParams.get('org_id')!==`eq.${org}` ? [] : [{role,permissions}])
  if(url.pathname.endsWith('/rpc/get_workspace_state')){assert.equal(init.headers.authorization,'Bearer session');assert.equal(JSON.parse(init.body).target_org,org);return Response.json([{data:workspace}])}
  assert.equal(init.headers.authorization,'Bearer google-owner');calls.push({url,init});return provider(url,init)
 })
 t.mock.method(console,'log',()=>{});t.mock.method(console,'error',()=>{})
 return {env,kv,writes,calls}
}
test('project contact matching includes both lists, deduplicates email and excludes unrelated contacts',()=>{
 assert.deepEqual(projectContacts(data(),'p').map(c=>c.id),['client','consultant'])
 assert.deepEqual(projectContactEmails(data(),'p'),['client@example.test','consultant@example.test'])
})
test('project mail derives exact addresses from authorized saved records and preserves pages and unread state',async t=>{
 const {env,calls,writes}=fixture(t,(url)=>{
  if(url.pathname.endsWith('/threads')){const query=url.searchParams.get('q');assert.match(query,/from:"client@example.test"/);assert.match(query,/to:"consultant@example.test"/);assert.doesNotMatch(query,/other|attacker/);assert.equal(url.searchParams.get('pageToken'),'next');return Response.json({threads:[{id:'thread'}],nextPageToken:'more'})}
  return Response.json({messages:[{id:'m',labelIds:['UNREAD','INBOX'],internalDate:'1791230000000',payload:{headers:[{name:'Subject',value:'Client discussion'}]}}]})
 })
 const response=await worker.fetch(req(`/api/google/gmail/contacts?orgId=${org}&projectId=p&emails=attacker@example.test&pageToken=next`),env)
 assert.equal(response.status,200);const body=await response.json();assert.equal(body.nextPageToken,'more');assert.equal(body.threads[0].unread,true);assert.equal(body.threads[0].incoming,true)
 assert.equal(calls.every(call=>!call.init.method || call.init.method==='GET'),true);assert.equal(writes.some(key=>key.startsWith('gmail-project-mail:')),false)
})
test('projects with more than twenty linked addresses are searched without dropping contacts',async t=>{
 const workspace=data();workspace.contacts=Array.from({length:25},(_,i)=>({id:'c'+i,email:`contact${i}@example.test`}));workspace.projects[0].contactIds=workspace.contacts.map(c=>c.id)
 const {env}=fixture(t,url=>{assert.match(url.searchParams.get('q'),/contact24@example.test/);return Response.json({threads:[]})},{workspace})
 assert.equal((await worker.fetch(req(`/api/google/gmail/contacts?orgId=${org}&projectId=p`),env)).status,200)
})
test('project communication cannot select another organization even with a known project ID',async t=>{
 const {env,calls}=fixture(t,()=>{throw Error('Provider must not be called')})
 for(const path of ['/api/google/gmail/contacts','/api/google/calendar/contacts'])assert.equal((await worker.fetch(req(`${path}?orgId=another&projectId=p`),env)).status,403)
 assert.equal((await worker.fetch(req('/api/google/calendar/project-link',{orgId:'another',id:'event',projectId:'p'}),env)).status,403)
 assert.equal(calls.length,0)
})
test('the connected mailbox owner listed as a project contact cannot match the entire mailbox or calendar',async t=>{
 const workspace=data();workspace.contacts.push({id:'self',email:'mailbox@example.test'});workspace.projects[0].contactIds.push('self')
 const {env}=fixture(t,url=>{
  if(url.pathname.endsWith('/threads')){assert.doesNotMatch(url.searchParams.get('q'),/mailbox@example.test/);assert.match(url.searchParams.get('q'),/consultant@example.test/);return Response.json({threads:[]})}
  if(url.pathname.endsWith('/calendarList'))return Response.json({items:[{id:'primary',primary:true}]})
  return Response.json({items:[{id:'unrelated',organizer:{email:'mailbox@example.test'},start:{date:'2026-11-01'}},{id:'related',organizer:{email:'mailbox@example.test'},attendees:[{email:'consultant@example.test'}],start:{date:'2026-11-02'}},{id:'explicit',organizer:{email:'mailbox@example.test'},extendedProperties:{private:{ramengOwnerId:'owner',ramengOrgId:org,ramengProjectId:'p'}},start:{date:'2026-11-03'}}]})
 },{workspace,mailboxEmail:'mailbox@example.test'})
 assert.equal((await worker.fetch(req(`/api/google/gmail/contacts?orgId=${org}&projectId=p`),env)).status,200)
 const response=await worker.fetch(req(`/api/google/calendar/contacts?orgId=${org}&projectId=p`),env)
 assert.equal(response.status,200);assert.deepEqual((await response.json()).items.map(item=>item.googleEventId),['explicit','related'])
})
test('project mail and calendar deny hidden projects, hidden areas and anonymous requests before provider access',async t=>{
 for(const area of ['gmail','calendar'])for(const kind of ['missing','denied','anonymous']){
  const {env,calls}=fixture(t,()=>{throw Error('Provider must not be called')},{permissions:kind==='denied'?{[area==='gmail'?'communication':'calendar']:{view:false}}:null})
  const response=await worker.fetch(req(`/api/google/${area}/contacts?orgId=${org}&projectId=${kind==='missing'?'hidden':'p'}`,undefined,kind!=='anonymous'),env)
  assert.equal(response.status,kind==='anonymous'?401:403);assert.equal(calls.length,0);t.mock.restoreAll()
 }
})
test('project calendar includes linked clients, contacts and explicit project events across pages, with no duplicate shared copies',async t=>{
 const marker={ramengOwnerId:'owner',ramengOrgId:org,ramengProjectId:'p'}
 const {env}=fixture(t,url=>{
  if(url.pathname.endsWith('/calendarList'))return Response.json({items:[{id:'primary',primary:true},{id:'shared'}]})
  if(url.pathname.includes('/shared/'))return Response.json({items:[{id:'copy',iCalUID:'same',attendees:[{email:'client@example.test'}],start:{date:'2026-11-01'}}]})
  if(url.searchParams.get('pageToken'))return Response.json({items:[{id:'project-only',extendedProperties:{private:marker},start:{date:'2026-11-03'}}]})
  return Response.json({nextPageToken:'page2',items:[{id:'client',iCalUID:'same',attendees:[{email:'CLIENT@example.test'}],start:{date:'2026-11-01'}},{id:'consultant',organizer:{email:'consultant@example.test'},start:{date:'2026-11-02'}},{id:'unrelated',attendees:[{email:'other@example.test'}],start:{date:'2026-11-04'}},{id:'foreign-marker',extendedProperties:{private:{...marker,ramengOwnerId:'another'}},start:{date:'2026-11-04'}}]})
 })
 const response=await worker.fetch(req(`/api/google/calendar/contacts?orgId=${org}&projectId=p`),env)
 assert.equal(response.status,200);assert.deepEqual((await response.json()).items.map(item=>item.googleEventId),['project-only','consultant','client'])
})
test('manual project links remain personal, preserve provider fields, survive reload and support unassignment',async t=>{
 const {env,calls,writes}=fixture(t,url=>url.pathname.endsWith('/events')?Response.json({items:[{id:'event',summary:'Private meeting',start:{date:'2026-11-01'}}]}):Response.json({id:'event',organizer:{email:'other@example.test'}}))
 const path='/api/google/calendar/project-link'
 assert.equal((await worker.fetch(req(path,{orgId:org,id:'event',projectId:'p'}),env)).status,200)
 assert.equal(calls.every(call=>!call.init.method || call.init.method==='GET'),true)
 assert.equal(writes.filter(key=>key.startsWith('calendar-project-link:owner:')).length,1)
 let response=await worker.fetch(req(`/api/google/calendar/events?orgId=${org}`),env);assert.equal(response.status,200);assert.equal((await response.json()).items[0].sourceProjectId,'p')
 assert.equal((await worker.fetch(req(path,{orgId:org,id:'event',projectId:''}),env)).status,200)
 response=await worker.fetch(req(`/api/google/calendar/events?orgId=${org}`),env);assert.equal((await response.json()).items[0].sourceProjectId,'')
})
test('event links reject unknown projects, read-only users and task-managed/foreign event markers',async t=>{
 for(const variant of ['unknown','viewer','task','foreign']){
  const {env,writes}=fixture(t,()=>Response.json({id:'event',extendedProperties:{private:variant==='task'?{ramengTaskSync:'v1',ramengOrgId:org,ramengOwnerId:'owner'}:variant==='foreign'?{ramengOrgId:'another',ramengOwnerId:'owner'}:{}}}),{role:variant==='viewer'?'viewer':'admin'})
  const response=await worker.fetch(req('/api/google/calendar/project-link',{orgId:org,id:'event',projectId:variant==='unknown'?'hidden':'p'}),env)
  assert.equal(response.status,variant==='task'?409:403);assert.equal(writes.some(key=>key.startsWith('calendar-project-link:')),false);t.mock.restoreAll()
 }
})
test('creation records validated project metadata without sending invitations',async t=>{
 const {env,calls}=fixture(t,(url,init)=>{const body=JSON.parse(init.body);assert.equal(body.extendedProperties.private.ramengProjectId,'p');assert.equal(body.extendedProperties.private.ramengOrgId,org);assert.equal(body.attendees,undefined);return Response.json({id:'created'})})
 const request=new Request('https://qa.example.test/api/google/calendar/events',{method:'POST',headers:{authorization:'Bearer session','content-type':'application/json'},body:JSON.stringify({orgId:org,projectId:'p',localEventId:'local',summary:'Meeting',start:'2026-11-29T10:00:00Z'})})
 assert.equal((await worker.fetch(request,env)).status,200);assert.equal(calls.length,1)
 const forbidden=new Request('https://qa.example.test/api/google/calendar/events',{method:'POST',headers:{authorization:'Bearer session','content-type':'application/json'},body:JSON.stringify({orgId:org,projectId:'hidden',summary:'Meeting',start:'2026-11-29T10:00:00Z'})})
 assert.equal((await worker.fetch(forbidden,env)).status,403);assert.equal(calls.length,1)
})
test('calendar retry cannot reuse an identical-looking event assigned to a different project',async t=>{
 let submitted
 const {env}=fixture(t,(url,init)=>{
  if(init.method==='POST'){submitted=JSON.parse(init.body);return Response.json({error:{message:'exists'}},{status:409})}
  return Response.json({...submitted,extendedProperties:{private:{...submitted.extendedProperties.private,ramengProjectId:'other'}}})
 })
 const request=new Request('https://qa.example.test/api/google/calendar/events',{method:'POST',headers:{authorization:'Bearer session','content-type':'application/json'},body:JSON.stringify({orgId:org,projectId:'p',localEventId:'local',requestKey:'local',summary:'Meeting',start:'2026-11-29T10:00:00Z'})})
 assert.equal((await worker.fetch(request,env)).status,409)
})
test('saved CRM and task project changes override old Google metadata',()=>{
 const workspace=data();const item={id:'event',extendedProperties:{private:{ramengOwnerId:'owner',ramengOrgId:org,ramengProjectId:'old',ramengLocalEventId:'local'}}}
 assert.equal(calendarProjectReference(item,{id:'primary'},'owner',org,workspace,new Map()),'p')
 item.extendedProperties.private={...item.extendedProperties.private,ramengTaskSync:'v1',ramengTaskId:'task'}
 assert.equal(calendarProjectReference(item,{id:'primary'},'owner',org,workspace,new Map()),'p')
})
