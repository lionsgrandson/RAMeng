// Read-only production smoke check, using the restored Udi identity. No mail or sharing.
import assert from 'node:assert/strict'
import {writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {recoveryRuntime,recoverySession} from './recovery-runtime.mjs'
const {directory,connection,plan,admin}=await recoveryRuntime()
const origin='https://rameng-crm.rameng-crm-worker.workers.dev'
const publicResponse=await fetch(`${origin}/api/public-config`)
assert.equal(publicResponse.status,200)
const config=await publicResponse.json()
assert.equal(config.supabaseUrl,connection.url)
assert.equal(config.supabaseAnonKey,connection.publishableKey)
const {client,session}=await recoverySession(admin,connection,'udi@r-eng.co.il')
await writeFile(join(directory,'udi-verification-session.private.json'),JSON.stringify(session),{mode:0o600})
const restored=await client.rpc('get_workspace_state',{target_org:plan.orgId})
assert.equal(restored.error,null)
assert.deepEqual(restored.data[0].data,plan.workspace)
const results=[]
for(const path of ['/api/integrations/status','/api/google/gmail/inbox?folder=inbox','/api/google/gmail/inbox?folder=sent',`/api/task-deliveries?orgId=${plan.orgId}`]){
  const response=await fetch(`${origin}${path}`,{headers:{authorization:`Bearer ${session.access_token}`,'x-rameng-org':plan.orgId}})
  const body=await response.json()
  results.push({endpoint:path.split('?orgId=')[0],status:response.status,...(body.messages?{messages:body.messages.length,historyCursor:!!body.historyId}:{}),...(body.deliveries?{deliveries:body.deliveries.length}:{})})
  assert.equal(response.status,200,`Production ${path.split('?')[0]} unavailable`)
}
const version=await (await fetch(`${origin}/app-version.json`)).json()
const result={verifiedAt:new Date().toISOString(),project:connection.projectId,publicConfigCorrect:true,workspaceExact:true,version,results}
await writeFile(join(directory,'production-verification.json'),JSON.stringify(result,null,2),{mode:0o600})
console.log(JSON.stringify(result))
