// Authenticated release verification. No contact/task/option creation or mail.
// --upload-qa replaces only the pre-existing synthetic QA report, if still present.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { mkdir, writeFile } from 'node:fs/promises'
import { createServer } from 'vite'
import { liveContext } from './import-original-contacts.mjs'
import { recoverySession } from './recovery-runtime.mjs'
const origin=process.env.RAMENG_RELEASE_ORIGIN || 'https://rameng-crm.rameng-crm-worker.workers.dev'
assert.match(origin,/^https:\/\/(?:contact-drive-)?rameng-crm\.rameng-crm-worker\.workers\.dev$/)
const {state,admin,connection}=await liveContext()
const {client,session}=await recoverySession(admin,connection,'udi@r-eng.co.il')
const headers={authorization:`Bearer ${session.access_token}`,'x-rameng-org':state.org_id,'content-type':'application/json'}
const results=[]
for(const path of ['/api/integrations/status','/api/google/gmail/inbox?folder=inbox','/api/google/gmail/inbox?folder=sent',`/api/task-deliveries?orgId=${state.org_id}`]){
  const response=await fetch(origin+path,{headers});const body=await response.json()
  assert.equal(response.status,200,path.split('?')[0])
  results.push({endpoint:path.split('?')[0],status:response.status,...(body.messages?{messages:body.messages.length}:{}),...(body.google?{googleConnected:body.google.connected}: {})})
}
const server=await createServer({configFile:false,optimizeDeps:{noDiscovery:true,include:[],entries:[]},server:{middlewareMode:true,hmr:false},appType:'custom'})
try{
  const backend=await server.ssrLoadModule('/src/lib/backend.ts')
  backend.configureBackend({configured:true,apiBase:origin,supabaseUrl:connection.url,supabaseAnonKey:connection.publishableKey})
  await backend.getBackend().auth.setSession(session)
  globalThis.FileReader=class {readAsDataURL(blob){blob.arrayBuffer().then(buffer=>{this.result=`data:${blob.type};base64,${Buffer.from(buffer).toString('base64')}`;this.onload()}).catch(()=>this.onerror())}}
  const {reportAttachment}=await server.ssrLoadModule('/src/lib/googleFiles.ts')
  const qaReport=state.data.reports.find(report=>report.id==='report-f988e2e7-c135-41ed-b1bf-11a33823f6f3')
  const report=qaReport || state.data.reports.find(report=>report.sections.some(section=>section.items.some(item=>item.photos.some(photo=>photo.storagePath))))
  assert.ok(report,'A current report with source photo references is required')
  const file=await reportAttachment(report,state.data,{missingPhotos:'placeholder'})
  assert.match(Buffer.from(file.data,'base64').toString(),/תמונת המקור חסרה/)
  results.push({liveMissingPhotoReportGenerated:true,photoReferencePreserved:!!report.sections.flatMap(s=>s.items).flatMap(i=>i.photos)[0].storagePath,legacyQaReportPresent:!!qaReport})
  if(process.argv.includes('--upload-qa') && qaReport){
    assert.ok(qaReport.title.startsWith('QA —'))
    const response=await fetch(origin+'/api/google/drive/upload',{method:'POST',headers,body:JSON.stringify({orgId:state.org_id,projectId:report.projectId,recordId:report.id,kind:'report',automatic:false,file})})
    const result=await response.json();assert.equal(response.status,200);assert.ok(result.id);assert.ok(!result.skipped && !result.queued)
    results.push({syntheticQaReportUploaded:true,driveFileId:result.id})
  }
}finally{await server.close()}
if(process.env.RAMENG_TEST_BROWSER_RUNTIME){
  const {chromium}=createRequire(join(process.env.RAMENG_TEST_BROWSER_RUNTIME,'package.json'))('playwright')
  const browser=await chromium.launch({headless:true})
  try{
    const context=await browser.newContext({viewport:{width:1440,height:1000}})
    await context.addInitScript(({key,value})=>localStorage.setItem(key,JSON.stringify(value)),{key:`sb-${connection.projectId}-auth-token`,value:session})
    const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message))
    // Read-only UI inspection; provider integration is checked separately above.
    await page.route('**/api/**',route=>['GET','HEAD','OPTIONS'].includes(route.request().method()) ? route.continue() : route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({ok:true,skipped:true,reason:'read-only-release-inspection'})}))
    await page.goto(origin+'/#app?page=tasks');await page.locator('.topbar').waitFor({timeout:30000})
    for(const name of ['סינון לפי סטטוס','סינון לפי עדיפות']){
      const select=page.getByRole('combobox',{name,exact:true})
      assert.equal(await select.locator('option').filter({hasText:'+ הוספת פריט חדש'}).count(),1)
    }
    await page.getByRole('combobox',{name:'סינון לפי עדיפות',exact:true}).selectOption({label:'+ הוספת פריט חדש'})
    const dialog=page.getByRole('dialog',{name:'הוספת עדיפות',exact:true});await dialog.waitFor();await dialog.getByRole('button',{name:'ביטול',exact:true}).click()
    await page.waitForTimeout(5000)
    assert.equal(await page.getByRole('alert').filter({hasText:'סנכרון Drive'}).count(),0)
    assert.deepEqual(errors,[])
    await mkdir('artifacts/audit',{recursive:true});await page.screenshot({path:'artifacts/audit/contacts-drive-production-20261129.png',fullPage:false})
    results.push({authenticatedDropdowns:true,priorityCreationDialog:true,driveRefreshBannerAbsent:true,pageErrors:0})
    await context.close()
  }finally{await browser.close()}
}
const current=await client.rpc('get_workspace_state',{target_org:state.org_id});assert.equal(current.error,null)
assert.ok(current.data[0].data.contacts.length>=259);assert.ok(current.data[0].data.projects.length>=15)
await mkdir('artifacts/audit',{recursive:true})
await writeFile('artifacts/audit/contact-drive-production-20261129.json',JSON.stringify({origin,verifiedAt:new Date().toISOString(),results},null,2))
console.log(JSON.stringify(results,null,2))
