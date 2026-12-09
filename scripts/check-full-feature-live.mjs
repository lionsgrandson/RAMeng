// Authorized release checks. Only random QA identities/organizations are mutated.
// Customer backups and credentials stay DPAPI protected outside the checkout.
import assert from 'node:assert/strict'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {randomUUID,randomBytes,createHash} from 'node:crypto'
import {createClient} from '@supabase/supabase-js'
import {dpapi} from './import-original-contacts.mjs'
const directory=join(process.env.USERPROFILE,'.codex-clean-test','backups',process.env.RAMENG_AUDIT_BACKUP_NAME || 'rameng-full-audit-20261201')
const connection=JSON.parse((await dpapi('decrypt',await readFile(join(process.env.USERPROFILE,'.codex-clean-test','backups','rameng-feedback-20261124','target-ramcrm','connection.private.json.dpapi')))).toString())
assert.equal(connection.projectId,'evnlggpetexwpnjxtxya')
const boundedFetch=(url,init={})=>fetch(url,{...init,signal:AbortSignal.timeout(45000)})
const options={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:boundedFetch}}
const admin=createClient(connection.url,connection.secretKey,options)
const canonical=value=>value&&typeof value==='object'?Array.isArray(value)?value.map(canonical):Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])):value
const hash=value=>createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex')
const tableNames=['organizations','memberships','workspace_state','project_collaborators','task_notifications','communication_mailboxes','communication_threads','communication_messages','communication_journal_audit','report_snapshots','task_deliveries','mail_rewrite_usage','business_options']
async function rows(table){const all=[];for(let offset=0;offset<100000;offset+=1000){const response=await admin.from(table).select('*').range(offset,offset+999);assert.equal(response.error,null,`Snapshot failed: ${table}`);all.push(...response.data);if(response.data.length<1000)return all}throw Error('Snapshot exceeded pagination bound')}
async function users(){const all=[];for(let page=1;page<=100;page++){const response=await admin.auth.admin.listUsers({page,perPage:1000});assert.equal(response.error,null);all.push(...response.data.users);if(response.data.users.length<1000)return all}throw Error('Identity pagination exceeded bound')}
const identity=user=>({id:user.id,email:user.email,created_at:user.created_at,email_confirmed_at:user.email_confirmed_at,user_metadata:user.user_metadata,app_metadata:user.app_metadata})
const writePrivate=async(name,value)=>{await mkdir(directory,{recursive:true});await writeFile(join(directory,name+'.json.dpapi'),await dpapi('encrypt',Buffer.from(JSON.stringify(value))))}
await mkdir('artifacts/audit',{recursive:true})
if(process.argv[2]==='backup'){
 const snapshot={createdAt:new Date().toISOString(),users:await users(),tables:{}}
 for(const table of tableNames)snapshot.tables[table]=await rows(table)
 const buckets=await admin.storage.listBuckets();assert.equal(buckets.error,null);snapshot.storageBuckets=buckets.data
 await writePrivate('before',snapshot)
 const summary={createdAt:snapshot.createdAt,tables:Object.fromEntries(tableNames.map(table=>[table,{count:snapshot.tables[table].length,sha256:hash(snapshot.tables[table])}])),users:snapshot.users.length,encryptedBackup:true,storageScope:'Bucket metadata; existing object bytes are not modified by this additive migration.'}
 await writeFile('artifacts/audit/full-feature-backup.json',JSON.stringify(summary,null,2));console.log('PASS encrypted pre-migration backup; '+snapshot.users.length+' identities; '+tableNames.length+' tables')
}else if(process.argv[2]==='integrity'){
 const before=JSON.parse((await dpapi('decrypt',await readFile(join(directory,'before.json.dpapi')))).toString())
 const after={createdAt:new Date().toISOString(),users:await users(),tables:{}}
 assert.deepEqual(new Map(after.users.map(user=>[user.id,hash(identity(user))])),new Map(before.users.map(user=>[user.id,hash(identity(user))])),'Existing identity/profile fingerprints changed')
 const results=[]
 for(const table of tableNames){after.tables[table]=await rows(table);const unchanged=hash(after.tables[table].map(canonical).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b))))===hash(before.tables[table].map(canonical).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b))));results.push({table,before:before.tables[table].length,after:after.tables[table].length,unchanged});assert.ok(unchanged,`Existing table changed: ${table}`)}
 after.newMailbox={};for(const table of ['mail_draft_records','mail_send_operations','mail_draft_provider_owners'])after.newMailbox[table]=await rows(table)
 await writePrivate('after',after);await writeFile('artifacts/audit/full-feature-integrity.json',JSON.stringify({checkedAt:after.createdAt,existingUsers:after.users.length,identitiesUnchanged:true,results,newMailboxBackupCounts:Object.fromEntries(Object.entries(after.newMailbox).map(([table,data])=>[table,data.length]))},null,2));console.log('PASS existing identities/profiles and all '+tableNames.length+' table snapshots unchanged; encrypted new mailbox state captured')
}else if(process.argv[2]==='qa'){
 const origin=process.env.RAMENG_AUDIT_ORIGIN || 'https://staging-rameng-crm.rameng-crm-worker.workers.dev'
 assert.match(origin,/^https:\/\/(?:staging-)?rameng-crm\.rameng-crm-worker\.workers\.dev$/)
 const runId=randomBytes(6).toString('hex'),orgId=randomUUID(),created=[],clients=[],results=[],observations=[]
 let orgCreated=false
 const checked=async(name,run)=>{await run();results.push({name,passed:true});console.log('PASS '+name)}
 const runtime=await (await import('vite')).createServer({configFile:false,optimizeDeps:{noDiscovery:true,include:[],entries:[]},server:{middlewareMode:true,hmr:false},appType:'custom'})
 let empty
 try{empty=(await runtime.ssrLoadModule('/src/seed.ts')).cloneWorkspace()}finally{await runtime.close()}
 empty.settings={...empty.settings,organizationName:`QA full audit ${runId}`,timeZone:'Asia/Jerusalem'}
 try{
  assert.equal((await admin.from('organizations').insert({id:orgId,name:`QA full audit ${runId}`})).error,null);orgCreated=true
  assert.equal((await admin.from('workspace_state').insert({org_id:orgId,data:empty,version:1})).error,null)
  const people={}
  for(const role of ['admin','viewer']){
   const email=`rameng-full-${role}-${runId}@example.invalid`,password=randomBytes(32).toString('base64url')
   const createdUser=await admin.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{full_name:`QA full ${role}`,qa_run:runId}});assert.equal(createdUser.error,null)
   const id=createdUser.data.user.id;created.push({id,email});assert.equal((await admin.from('memberships').insert({org_id:orgId,user_id:id,role})).error,null)
   const client=createClient(connection.url,connection.publishableKey,options);clients.push(client);const login=await client.auth.signInWithPassword({email,password});assert.equal(login.error,null)
   const headers={authorization:`Bearer ${login.data.session.access_token}`,'x-rameng-org':orgId,'content-type':'application/json'}
   people[role]={id,email,password,client,headers,call:async(path,method='GET',body)=>boundedFetch(origin+path,{method,headers,...(body?{body:JSON.stringify(body)}:{})})}
  }
  const qa=people.admin,viewer=people.viewer,key=`compose:qa-full:${runId}`,requestKey=randomUUID()
  await checked('live disposable account repeats unchanged-password login and recovers after one incorrect password',async()=>{
   const sessionClient=createClient(connection.url,connection.publishableKey,options);clients.push(sessionClient)
   for(let repeat=0;repeat<3;repeat++){
    const signed=await sessionClient.auth.signInWithPassword({email:qa.email,password:qa.password});assert.equal(signed.error,null);assert.equal(signed.data.user.id,qa.id)
    assert.equal((await sessionClient.auth.signOut()).error,null)
   }
   const wrong=await sessionClient.auth.signInWithPassword({email:qa.email,password:randomBytes(32).toString('base64url')});assert.equal(wrong.error?.status,400);assert.equal(wrong.data.session,null)
   const recovered=await sessionClient.auth.signInWithPassword({email:qa.email,password:qa.password});assert.equal(recovered.error,null);assert.equal(recovered.data.user.id,qa.id)
   assert.equal((await sessionClient.auth.getUser()).data.user.id,qa.id);assert.equal((await sessionClient.auth.signOut()).error,null)
   assert.equal((await qa.call('/api/google/gmail/drafts')).status,401,'global logout revokes the earlier QA session')
   const restored=await qa.client.auth.signInWithPassword({email:qa.email,password:qa.password});assert.equal(restored.error,null)
   qa.headers.authorization=`Bearer ${restored.data.session.access_token}`
  })
  await checked('live private mailbox tables and claim RPC deny authenticated client access',async()=>{
   assert.ok((await qa.client.from('mail_draft_records').select('*')).error)
   assert.ok((await qa.client.from('mail_send_operations').select('*')).error)
   assert.ok((await qa.client.from('mail_draft_provider_owners').select('*')).error)
   assert.ok((await qa.client.rpc('claim_mail_draft',{target_user:qa.id,target_key:'forbidden',target_context:'forbidden',expected_revision:0})).error)
  })
  await checked('live custom color persists, deduplicates and denies viewer creation',async()=>{
   const args={target_org:orgId,option_family:'task_color',option_value:'בדיקת צבע · #123abc'}
   assert.equal((await qa.client.rpc('create_business_option',args)).error,null)
   assert.equal((await qa.client.rpc('create_business_option',args)).error,null)
   const list=await qa.client.from('business_options').select('*').eq('org_id',orgId).eq('family','task_color');assert.equal(list.error,null);assert.equal(list.data.length,1)
   assert.ok((await viewer.client.rpc('create_business_option',{...args,option_value:'אסור · #abcdef'})).error)
  })
  await checked('live staff-only record persists without an identity or membership',async()=>{
   const beforeUsers=(await users()).length,beforeMembers=(await admin.from('memberships').select('user_id').eq('org_id',orgId)).data.length
   const next={...empty,team:[{id:`staff-${runId}`,name:'QA ללא גישה',role:'office',active:true,staffOnly:true}]}
   const saved=await qa.client.rpc('save_workspace_state',{target_org:orgId,next_data:next,expected_version:1});assert.equal(saved.error,null)
   const loaded=await qa.client.rpc('get_workspace_state',{target_org:orgId});assert.equal(loaded.error,null);assert.deepEqual(loaded.data[0].data.team,next.team)
   assert.equal((await users()).length,beforeUsers);assert.equal((await admin.from('memberships').select('user_id').eq('org_id',orgId)).data.length,beforeMembers)
  })
  const payload={key,revision:0,ownerId:qa.id,requestKey,to:'qa@example.invalid',subject:'QA full audit unsent',body:'Synthetic QA text',html:'<p>Synthetic QA text</p>',attachments:[]}
  let savedRevision
  await checked('live draft saves locally without Google, survives retrieval and appears in search',async()=>{
   const response=await qa.call('/api/google/gmail/draft-v2','PUT',payload);assert.equal(response.status,200);const result=await response.json();savedRevision=result.draft.revision;assert.equal(result.draft.synced,false);assert.equal(result.draft.requestKey,requestKey)
   const read=await qa.call('/api/google/gmail/draft-v2?key='+encodeURIComponent(key));assert.equal(read.status,200);const restored=await read.json();assert.equal(restored.draft.body,payload.body);assert.equal(restored.revision,savedRevision)
   const list=await qa.call('/api/google/gmail/drafts?q=QA%20full');assert.equal(list.status,200);assert.ok((await list.json()).messages.some(row=>row.draftKey===key))
  })
  await checked('live draft mailbox isolation and read-only mutation denial',async()=>{
   const read=await viewer.call('/api/google/gmail/draft-v2?key='+encodeURIComponent(key));assert.equal(read.status,200);assert.equal((await read.json()).draft,null)
   assert.equal((await viewer.call('/api/google/gmail/draft-v2','PUT',{...payload,ownerId:viewer.id})).status,403)
   assert.equal((await viewer.call('/api/google/gmail/draft-v2','DELETE',{key,revision:savedRevision})).status,403)
   assert.equal((await qa.call('/api/google/gmail/draft-v2','PUT',{...payload,ownerId:viewer.id})).status,409)
  })
  await checked('live discard leaves a durable tombstone and rejects stale recreation',async()=>{
   const removed=await qa.call('/api/google/gmail/draft-v2','DELETE',{key,revision:savedRevision});assert.equal(removed.status,200)
   const stale=await qa.call('/api/google/gmail/draft-v2','PUT',{...payload,revision:savedRevision});assert.equal(stale.status,409)
   const reloaded=await (await qa.call('/api/google/gmail/draft-v2?key='+encodeURIComponent(key))).json();assert.equal(reloaded.draft,null);assert.ok(reloaded.revision>savedRevision)
  })
  await checked('live retired provider identity survives deletion and blocks a stale list alias',async()=>{
   const canonical=`compose:qa-provider:${runId}`,provider=`qa-provider-${runId}`,storedKey=`mail-draft:${qa.id}:${createHash('sha256').update(canonical).digest('hex')}`
   assert.equal((await admin.from('mail_draft_records').insert({user_id:qa.id,key:storedKey,context:canonical,revision:1,data:{...payload,key:canonical,draftId:provider,synced:false}})).error,null)
   const address='/api/google/gmail/draft-v2?key='+encodeURIComponent('gmail:'+provider)+'&draftId='+encodeURIComponent(provider)
   const restored=await qa.call(address);assert.equal(restored.status,200);assert.equal((await restored.json()).draft.key,canonical)
   assert.equal((await admin.from('mail_draft_records').update({data:null,revision:2}).eq('user_id',qa.id).eq('key',storedKey)).error,null)
   const removed=await qa.call(address);assert.equal(removed.status,200);assert.equal((await removed.json()).draft,null)
   const stale=await qa.call('/api/google/gmail/draft-v2','PUT',{...payload,key:'gmail:'+provider,draftId:provider,revision:1});assert.equal(stale.status,409)
   const rows=await admin.from('mail_draft_records').select('key').eq('user_id',qa.id).eq('context','gmail:'+provider);assert.equal(rows.error,null);assert.equal(rows.data.length,0)
  })
  if(process.env.RAMENG_AUDIT_BROWSER==='true')await (await import('../tests/full-feature-live-ui.mjs')).liveFeatureBrowser({origin,qa,orgId,checked})
  if(process.env.RAMENG_AUDIT_OUTSTANDING==='true')await (await import('../tests/outstanding-live.mjs')).outstandingLive({origin,qa,admin,orgId,checked})
  if(process.env.RAMENG_AUDIT_REWRITE==='true'){
   const status=await qa.call('/api/integrations/status');const configuration=status.ok?await status.json():{}
   const response=await qa.call('/api/ai/rewrite','POST',{text:'שלום, אשמח לקבל את התכנית המעודכנת עד מחר. תודה.',mode:'mail-professional'})
   const result=await response.json();const available=response.status===200&&typeof result.text==='string'&&result.text.length>0
   observations.push({capability:'Existing approved Hebrew mail rewrite provider',available,status:response.status,existingOpenaiConfigured:configuration.openai?.configured===true,...(available?{generatedCharacters:result.text.length}:{reason:result.error})})
   console.log(`${available?'VERIFIED':'BLOCKED'} existing mail rewrite provider: HTTP ${response.status}`)
  }
 }finally{
  // Delete only the random QA identities just created, never a pre-existing user.
  for(const client of clients)await client.auth.signOut().catch(()=>{})
  for(const user of created){assert.ok(user.email.includes(runId));assert.equal((await admin.auth.admin.deleteUser(user.id)).error,null)}
  if(orgCreated)assert.equal((await admin.from('organizations').delete().eq('id',orgId)).error,null)
  assert.equal((await admin.from('organizations').select('id').eq('id',orgId)).data.length,0)
  results.push({name:'Disposable QA identities, mailbox records, workspace and organization removed',passed:true})
  const version=await (await fetch(origin+'/app-version.json')).json()
  await writeFile(`artifacts/audit/full-feature-live-${origin.includes('staging-')?'staging':'production'}.json`,JSON.stringify({origin,version,checkedAt:new Date().toISOString(),results,observations},null,2))
 }
 console.log(`${results.length}/${results.length} live full-feature checks passed`)
}else throw Error('Use backup, integrity or qa')
