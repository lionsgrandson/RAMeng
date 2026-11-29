// Read-only checks against the connected account; creates no mail or events.
import assert from 'node:assert/strict'
import {mkdir,writeFile} from 'node:fs/promises'
import {liveContext} from './import-original-contacts.mjs'
import {recoverySession} from './recovery-runtime.mjs'
import {projectContactEmails} from '../shared/projectContacts.js'
const origin=process.env.RAMENG_RELEASE_ORIGIN || 'https://rameng-crm.rameng-crm-worker.workers.dev'
assert.match(origin,/^https:\/\/(?:project-communications-)?rameng-crm\.rameng-crm-worker\.workers\.dev$/)
const {state,admin,connection}=await liveContext()
const {session}=await recoverySession(admin,connection,'udi@r-eng.co.il')
const project=[...state.data.projects].sort((a,b)=>projectContactEmails(state.data,b.id).length-projectContactEmails(state.data,a.id).length)[0]
assert.ok(projectContactEmails(state.data,project.id).length>20,'Exercise the real project with more than twenty linked addresses')
const headers={authorization:`Bearer ${session.access_token}`,'x-rameng-org':state.org_id}
const parameters=new URLSearchParams({orgId:state.org_id,projectId:project.id,from:new Date(Date.now()-30*86400000).toISOString(),to:new Date(Date.now()+90*86400000).toISOString()})
const results=[]
for(const [name,path] of [['project correspondence',`/api/google/gmail/contacts?${parameters}`],['project contact events',`/api/google/calendar/contacts?${parameters}`],['calendar project metadata',`/api/google/calendar/events?${parameters}`]]){
 const response=await fetch(origin+path,{headers,signal:AbortSignal.timeout(45000)})
 const body=await response.json()
 assert.equal(response.status,200,`${name}: ${body.error || response.status}`)
 results.push({name,status:response.status,items:(body.threads || body.items).length,hasMore:!!body.nextPageToken,workerVersion:response.headers.get('x-worker-version')})
}
const result={origin,verifiedAt:new Date().toISOString(),projectId:project.id,projectContactAddresses:projectContactEmails(state.data,project.id).length,results}
await mkdir('artifacts/audit',{recursive:true})
await writeFile('artifacts/audit/project-communication-live.json',JSON.stringify(result,null,2))
console.log(JSON.stringify(result,null,2))
