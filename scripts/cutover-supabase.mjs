// Authorized RAMENG recovery cutover. Credentials stay in private files outside Git.
// Changes only the two public Supabase settings and the server Supabase secret.
import assert from 'node:assert/strict'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {readFile,writeFile,unlink} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {recoveryRuntime} from './recovery-runtime.mjs'
const {directory,connection,plan,admin}=await recoveryRuntime()
if(!process.argv.includes('--apply'))throw new Error('Use --apply only after release validation and recovery verification')
const workspace=await admin.from('workspace_state').select('data').eq('org_id',plan.orgId).single()
if(workspace.error)throw new Error('Target workspace unavailable')
assert.deepEqual(workspace.data.data,plan.workspace)
const run=promisify(execFile),wrangler=resolve('worker/node_modules/wrangler/bin/wrangler.js')
const common=['--config','worker/wrangler.toml','--profile','rameng']
const invoke=async args=>(await run(process.execPath,[wrangler,...args,...common],{windowsHide:true,maxBuffer:8*1024*1024})).stdout
const before=await invoke(['kv','key','get','rameng:admin-config:v1','--namespace-id','7676674ec22a440d8d946a8fe393775b','--remote'])
const config=JSON.parse(before)
if(!['https://qvunspguudkhwgbjvvuf.supabase.co',connection.url].includes(config.supabaseUrl))throw new Error('Unexpected current production database')
const versions=await invoke(['deployments','list','--json'])
await writeFile(join(directory,'deployments-before-cutover.json'),versions,{mode:0o600})
await writeFile(join(directory,'config-before-cutover.private.json'),JSON.stringify(config),{mode:0o600})
const configPath=join(directory,'config-cutover.private.json'),secretPath=join(directory,'worker-secret-cutover.private.json')
try{
  await writeFile(configPath,JSON.stringify({...config,supabaseUrl:connection.url,supabaseAnonKey:connection.publishableKey}),{mode:0o600})
  await writeFile(secretPath,JSON.stringify({SUPABASE_SECRET_KEY:connection.secretKey}),{mode:0o600})
  await invoke(['secret','bulk',secretPath])
  await invoke(['kv','key','put','rameng:admin-config:v1','--path',configPath,'--namespace-id','7676674ec22a440d8d946a8fe393775b','--remote'])
  const after=JSON.parse(await invoke(['kv','key','get','rameng:admin-config:v1','--namespace-id','7676674ec22a440d8d946a8fe393775b','--remote']))
  assert.deepEqual(after,{...config,supabaseUrl:connection.url,supabaseAnonKey:connection.publishableKey})
  const result={project:connection.projectId,orgId:plan.orgId,changedAt:new Date().toISOString(),otherConfigPreserved:true,serverSecretUpdated:true}
  await writeFile(join(directory,'cutover-result.json'),JSON.stringify(result,null,2),{mode:0o600})
  console.log(JSON.stringify(result))
}finally{await unlink(configPath).catch(()=>{});await unlink(secretPath).catch(()=>{})}
