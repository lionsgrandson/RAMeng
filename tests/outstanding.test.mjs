import {test,after} from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'vite'
import {eligibleAssignment,externalTaskProjection,taskAccess,accessHash} from '../worker/src/taskAccess.js'
import {assertDriveFolder,driveFolderProviderError} from '../worker/src/driveFolders.js'
import {driveShareRecipient} from '../worker/src/driveShares.js'
const runtime=await createServer({configFile:false,optimizeDeps:{noDiscovery:true,entries:[]},server:{middlewareMode:true},appType:'custom'})
after(()=>runtime.close())
const cache=await runtime.ssrLoadModule('/src/lib/mailCache.ts')
const assignment=await runtime.ssrLoadModule('/src/lib/taskAssignment.ts')
const workspace={contacts:[{id:'a',email:'qa@example.test'},{id:'b'}],projects:[{id:'p',clientIds:['a']}]}

test('Drive recipient matching resolves Gmail aliases only',()=>{
 assert.equal(driveShareRecipient('Q.A+controlled@googlemail.com'),'qa@gmail.com')
 assert.equal(driveShareRecipient('q.a+controlled@example.test'),'q.a+controlled@example.test')
})

test('mail summary reads coalesce, release failures, and isolate mailbox and invalidation generations',async()=>{
 let calls=0,finish
 const key=cache.mailboxKey('o','u','one@example.test','','inbox','')
 const read=()=>{calls++;return new Promise(resolve=>{finish=resolve})}
 const first=cache.coalesceMailboxRead(key,read),second=cache.coalesceMailboxRead(key,read)
 assert.equal(calls,1);finish('first');assert.deepEqual(await Promise.all([first,second]),['first','first'])
 const epoch=cache.mailboxEpoch(),old=cache.coalesceMailboxRead(key,read),finishOld=finish
 cache.clearMailboxes();assert.notEqual(cache.mailboxEpoch(),epoch)
 const fresh=cache.coalesceMailboxRead(key,read);finishOld('old');await old
 assert.equal(cache.coalesceMailboxRead(key,read),fresh,'late cleanup must not remove a new generation request')
 finish('fresh');assert.equal(await fresh,'fresh')
 await assert.rejects(cache.coalesceMailboxRead(key,async()=>{throw Error('network')}))
 assert.equal(await cache.coalesceMailboxRead(key,async()=>42),42)
 const other=cache.mailboxKey('o','u','two@example.test','','inbox','')
 assert.equal(await cache.coalesceMailboxRead(other,async()=>99),99)
})

for(const [status,category] of [[401,'reconnect_required'],[403,'drive_folder_forbidden'],[404,'drive_folder_unavailable'],[429,'provider_rate_limit'],[503,'provider_unavailable']])test(`Drive distinguishes HTTP ${status} without implying a trashed folder`,()=>{
 const error=driveFolderProviderError(status)
 assert.equal(error.category,category);assert.doesNotMatch(error.message,/באשפה/)
})
test('Drive distinguishes trashed folders, non-folders, invalid parents and valid folders',()=>{
 const folder={id:'controlled',mimeType:'application/vnd.google-apps.folder'}
 assert.equal(assertDriveFolder(folder),folder)
 assert.throws(()=>assertDriveFolder({...folder,trashed:true}),e=>e.category==='drive_folder_trashed')
 assert.throws(()=>assertDriveFolder({...folder,mimeType:'application/pdf'}),e=>e.category==='drive_not_folder')
 assert.throws(()=>assertDriveFolder({...folder,mimeType:'application/pdf'},'parent'),/יעד היצירה אינו תיקייה/)
 assert.equal(driveFolderProviderError(403,{error:{errors:[{reason:'userRateLimitExceeded'}]}}).category,'provider_rate_limit')
})
test('all assignment layers accept general contacts and reject unrelated project contacts',()=>{
 for(const [project,contact,valid] of [[undefined,'b',true],['p','a',true],['p','b',false],['missing','a',false],[undefined,'missing',false]]){
  assert.equal(assignment.eligibleExternalContact(workspace,project,contact),valid)
  assert.equal(eligibleAssignment(workspace,{projectId:project,externalContactId:contact},workspace.contacts.find(row=>row.id===contact)),valid)
 }
})
test('mailbox snapshots isolate user/mailbox/query and omit message bodies and attachments',()=>{
 const key=cache.mailboxKey('o','u','one@example.test','','inbox','')
 cache.writeMailbox(key,{inbox:[{id:'m',body:'PRIVATE',htmlBody:'PRIVATE HTML',attachments:[{data:'PRIVATE'}]}],links:[],projectThreads:[],pageToken:'next',historyId:'123',unreadCount:2,lastSynced:new Date().toISOString()})
 const value=cache.readMailbox(key)
 assert.equal(value.pageToken,'next');assert.equal(value.inbox[0].body,undefined);assert.equal(value.inbox[0].htmlBody,undefined);assert.equal(value.inbox[0].attachments[0].data,undefined)
 assert.equal(cache.readMailbox(cache.mailboxKey('o','other','one@example.test','','inbox','')),null)
 assert.equal(cache.readMailbox(cache.mailboxKey('o','u','two@example.test','','inbox','')),null)
 assert.equal(cache.readMailbox(cache.mailboxKey('o','u','one@example.test','','inbox','q')),null)
 cache.clearMailboxes();assert.equal(cache.readMailbox(key),null)
})
test('external projection exposes only the intended shared task fields',()=>{
 const projected=externalTaskProjection({title:'Shared',description:'PRIVATE EMAIL',externalDescription:'Allowed',sourceEmail:{messageId:'PRIVATE'},projectId:'secret',externalContactId:'secret',custom:{secret:true},status:'בטיפול'},['בטיפול','בוצע','פנימי'])
 assert.deepEqual(Object.keys(projected).sort(),['title','description','dueDate','dueTime','status','statuses'].sort())
 assert.equal(projected.description,'Allowed');assert.deepEqual(projected.statuses,['בטיפול','בוצע'])
})
test('moving a parent task validates descendant assignments and keeps the original workspace intact',()=>{
 const state={...workspace,tasks:[{id:'parent',projectId:'p'},{id:'child',parentId:'parent',projectId:'p',externalContactId:'a'}],projects:[...workspace.projects,{id:'other',clientIds:['b']}]}
 assert.throws(()=>assignment.moveTaskProject(state,'parent','other'),/האחראי החיצוני/)
 assert.equal(state.tasks[0].projectId,'p')
 assert.ok(assignment.moveTaskProject(state,'parent',undefined).tasks.every(task=>!task.projectId))
})
for(const state of ['sent','pending','revoked','expired','reassigned','wrong-project','no-authority','wrong-email'])test(`task capability enforces ${state}`,async()=>{
 const token='a'.repeat(64),hash=await accessHash(token)
 const task={id:'t',title:'Shared',externalDescription:'Allowed',description:'PRIVATE',externalContactId:state==='reassigned'?'b':'a',projectId:state==='wrong-project'?'missing':'p'}
 const grant={id:'d',access_hash:hash,state:state==='pending'?'pending':'sent',access_revoked_at:state==='revoked'?new Date().toISOString():null,access_expires_at:new Date(Date.now()+(state==='expired'?-60000:60000)).toISOString(),org_id:'o',task_id:'t',contact_id:'a',recipient:state==='wrong-email'?'other@example.test':'qa@example.test'}
 const admin={from(table){return {select(){return this},eq(){return this},maybeSingle:async()=>({data:grant}),single:async()=>({data:{data:{...workspace,tasks:[task],taskStatuses:['בוצע']}}})}}}
 const call=()=>taskAccess(new Request('https://crm.test/api/task-access',{headers:{authorization:'Bearer '+token}}),admin,async()=>state!=='no-authority')
 if(state==='sent'){const result=await call();assert.equal(result.task.title,'Shared');assert.ok(!JSON.stringify(result).includes('PRIVATE'))}
 else await assert.rejects(call,error=>error.status===403)
})
