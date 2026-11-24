import assert from 'node:assert/strict'
import {writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import worker from '../worker/src/index.js'
import {recoveryRuntime,recoveredKv,recoverySession} from './recovery-runtime.mjs'
const {directory,connection,plan,admin}=await recoveryRuntime()
const state=await admin.from('workspace_state').select('data,version').eq('org_id',plan.orgId).single()
if(state.error)throw new Error('Restored workspace unavailable')
assert.deepEqual(state.data.data,plan.workspace)
const identities=await admin.auth.admin.listUsers({perPage:1000})
if(identities.error)throw new Error('Recovered user inventory unavailable')
for(const user of plan.users)assert.ok(identities.data.users.some(restored=>restored.id===user.id&&restored.email.toLowerCase()===user.email.toLowerCase()))
const actor=plan.users.find(user=>user.email.toLowerCase()==='udi@r-eng.co.il')
if(!actor)throw new Error('Udi identity missing from recovery source')
const {client,session}=await recoverySession(admin,connection,actor.email)
await writeFile(join(directory,'udi-verification-session.private.json'),JSON.stringify(session),{mode:0o600})
const filtered=await client.rpc('get_workspace_state',{target_org:plan.orgId})
if(filtered.error)throw new Error('Udi cannot read the restored workspace')
assert.equal(filtered.data[0].data.contacts.length,plan.workspace.contacts.length)
const kv=await recoveredKv()
const config=JSON.parse(kv.values.get('rameng:admin-config:v1'))
kv.values.set('rameng:admin-config:v1',JSON.stringify({...config,supabaseUrl:connection.url,supabaseAnonKey:connection.publishableKey}))
const env={CONFIG:kv.store,SUPABASE_SECRET_KEY:connection.secretKey}
const results=[]
const originalLog=console.log;console.log=()=>{};const originalError=console.error;console.error=()=>{}
try{
  for(const path of ['/api/integrations/status','/api/google/gmail/inbox?folder=inbox','/api/google/gmail/inbox?folder=sent']){
    const response=await worker.fetch(new Request(`https://rameng-crm.rameng-crm-worker.workers.dev${path}`,{headers:{authorization:`Bearer ${session.access_token}`,'x-rameng-org':plan.orgId}}),env)
    const body=await response.json()
    results.push({endpoint:path,status:response.status,...(body.messages?{messages:body.messages.length,hasHistoryCursor:!!body.historyId}:{}),...(body.google?{googleState:body.google.state}:{})})
    if(!response.ok)results.at(-1).error=body.error
  }
  for(const project of plan.workspace.projects){
    const saved=kv.values.get(`drive-project-folder:${actor.id}:${project.id}`)
    if(!saved)continue
    const path=`/api/google/drive/project-folder?projectId=${encodeURIComponent(project.id)}`
    const response=await worker.fetch(new Request(`https://rameng-crm.rameng-crm-worker.workers.dev${path}`,{headers:{authorization:`Bearer ${session.access_token}`,'x-rameng-org':plan.orgId}}),env)
    const body=await response.json();results.push({endpoint:'/api/google/drive/project-folder',status:response.status,folderPreserved:!!body.folder?.id,...(!response.ok?{error:body.error}:{})})
  }
}finally{console.log=originalLog;console.error=originalError}
await writeFile(join(directory,'live-verification.json'),JSON.stringify({project:connection.projectId,verifiedAt:new Date().toISOString(),workspaceExact:true,usersRetainIds:true,results},null,2),{mode:0o600})
console.log(JSON.stringify({project:connection.projectId,workspaceExact:true,usersRetainIds:true,results}))
