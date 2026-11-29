// Explicit operator command for the supplied spreadsheet. Defaults to a read-only plan.
// Credentials and customer backups are DPAPI protected outside the checkout.
import assert from 'node:assert/strict'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { createServer } from 'vite'
import { recoverySession } from './recovery-runtime.mjs'

export async function dpapi(mode, bytes) {
  const expression = mode === 'decrypt' ? 'Unprotect' : 'Protect'
  return new Promise((accept,reject) => {
    const child = spawn('powershell.exe',['-NoProfile','-NonInteractive','-Command',`Add-Type -AssemblyName System.Security; $inputBytes=[Convert]::FromBase64String([Console]::In.ReadToEnd()); $result=[Security.Cryptography.ProtectedData]::${expression}($inputBytes,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser); [Console]::Out.Write([Convert]::ToBase64String($result))`],{windowsHide:true,stdio:['pipe','pipe','pipe']})
    const chunks=[]; child.stdout.on('data',chunk=>chunks.push(chunk)); child.stderr.resume()
    child.on('error',reject); child.on('close',code=>code ? reject(new Error('Private artifact protection failed')) : accept(Buffer.from(Buffer.concat(chunks).toString(),'base64')))
    child.stdin.end(Buffer.from(bytes).toString('base64'))
  })
}
export async function liveContext() {
  const root=join(process.env.USERPROFILE,'.codex-clean-test','backups')
  const connection=JSON.parse((await dpapi('decrypt',await readFile(join(root,'rameng-feedback-20261124','target-ramcrm','connection.private.json.dpapi')))).toString())
  assert.equal(connection.projectId,'evnlggpetexwpnjxtxya')
  const config=await (await fetch('https://rameng-crm.rameng-crm-worker.workers.dev/api/public-config')).json()
  assert.equal(config.supabaseUrl,connection.url)
  const admin=createClient(connection.url,connection.secretKey,{auth:{persistSession:false,autoRefreshToken:false}})
  const result=await admin.from('workspace_state').select('org_id,version,data')
  if(result.error) throw new Error(`Workspace read failed: ${result.error.code}`)
  assert.equal(result.data.length,1)
  return {root,connection,admin,state:result.data[0]}
}
async function main() {
  const {root,connection,admin,state}=await liveContext()
  const directory=join(root,'rameng-contacts-20261129');await mkdir(directory,{recursive:true})
  const file=process.env.RAMENG_CONTACT_SOURCE || join(process.env.USERPROFILE,'Downloads','רשימת אנשי קשר כללי.xlsx')
  const bytes=await readFile(file);const hash=createHash('sha256').update(bytes).digest('hex')
  const server=await createServer({configFile:false,optimizeDeps:{noDiscovery:true,include:[],entries:[]},server:{middlewareMode:true,hmr:false},appType:'custom'})
  try {
    const {readImportRows,mapContactImportRows,planProjectContactImport}=await server.ssrLoadModule('/src/lib/imports.ts')
    const rows=await readImportRows(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),false,'contacts')
    const incoming=mapContactImportRows(rows).map((row,index)=>({...row,id:`contact-original-${hash.slice(0,12)}-${index+1}`,createdAt:new Date().toISOString()}))
    const options={createMissingProjects:true,projectId:reference=>`project-original-${createHash('sha256').update(reference).digest('hex').slice(0,16)}`,projectAliases:{
      'דבורה הנביאה 26 תל אביב':'project-1791264916174-eedf5i',
      'דבורה הנביאה 26/יעקב חזן 19 תל אביב':'project-1791264916174-eedf5i',
    }}
    const plan=planProjectContactImport(state.data.contacts,state.data.projects,incoming,options)
    const summary={sourceRows:incoming.length,existingContacts:state.data.contacts.length,added:plan.added,matched:plan.matched,updated:plan.updated,newProjects:plan.createdProjects,newProjectNames:plan.projects.filter(p=>!state.data.projects.some(old=>old.id===p.id)).map(p=>p.name),associations:plan.associations,withoutProject:incoming.filter(c=>!c.projectReferences).map(c=>c.name),issues:plan.issues,version:state.version}
    await writeFile(join(directory,`import-plan-version-${state.version}.json.dpapi`),await dpapi('encrypt',Buffer.from(JSON.stringify({hash,summary,incoming,plan}))))
    console.log(JSON.stringify(summary,null,2))
    if(plan.issues.length) throw new Error('Resolve ambiguous matches before applying')
    const repeated=planProjectContactImport(plan.contacts,plan.projects,incoming,options)
    assert.equal(repeated.added,0);assert.equal(repeated.createdProjects,0);assert.equal(repeated.associations,0);assert.equal(repeated.updated,0)
    if(!process.argv.includes('--apply')) return
    const next={...state.data,contacts:plan.contacts,projects:plan.projects}
    await writeFile(join(directory,`before-version-${state.version}.json.dpapi`),await dpapi('encrypt',Buffer.from(JSON.stringify(state))))
    const {client}=await recoverySession(admin,connection,'udi@r-eng.co.il')
    const saved=await client.rpc('save_workspace_state',{target_org:state.org_id,next_data:next,expected_version:state.version})
    if(saved.error) throw new Error(`Import save rejected: ${saved.error.code} ${saved.error.message}`)
    assert.ok(Number(saved.data)>state.version)
    const check=await admin.from('workspace_state').select('data,version').eq('org_id',state.org_id).single()
    assert.equal(check.error,null);assert.deepEqual(check.data.data,next)
    await writeFile(join(directory,`import-result-version-${check.data.version}.json.dpapi`),await dpapi('encrypt',Buffer.from(JSON.stringify({summary,version:check.data.version,verifiedAt:new Date().toISOString()}))))
    console.log(`Verified import saved at version ${check.data.version}`)
  } finally {await server.close()}
}
if(process.argv[1] && resolve(process.argv[1])===resolve(new URL(import.meta.url).pathname.replace(/^\/(?=[A-Za-z]:)/,''))) await main()
