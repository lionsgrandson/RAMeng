// Called only with process-memory credentials for newly created disposable QA users.
// Real deployed frontend, authentication, Worker and database. No API interception.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {resolve,join} from 'node:path'
export async function liveFeatureBrowser({origin,qa,orgId,checked}){
 const {chromium}=createRequire(join(resolve(process.env.RAMENG_TEST_BROWSER_RUNTIME || 'artifacts/qa-runtime'),'package.json'))('playwright')
 const browser=await chromium.launch({headless:true})
 const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage()
 page.setDefaultTimeout(30000);page.setDefaultNavigationTimeout(60000)
 page.on('response',async response=>{if(response.url().endsWith('/rpc/save_workspace_state')&&response.status()>=400){const failure=await response.json().catch(()=>({}));console.log('QA workspace save rejection: '+JSON.stringify({status:response.status(),code:failure.code,message:failure.message}))}})
 const load=async()=>{const result=await qa.client.rpc('get_workspace_state',{target_org:orgId});assert.equal(result.error,null);return result.data[0].data}
 try{
  await page.goto(origin+'/#app?page=tasks');await page.locator('input[name=email]').fill(qa.email);await page.locator('input[name=password]').fill(qa.password);await page.getByRole('button',{name:'כניסה',exact:true}).click();await page.locator('.topbar').waitFor()
  await checked('deployed browser creates durable staff/color choices even after parent cancellation',async()=>{
   await page.getByRole('button',{name:'משימה חדשה',exact:true}).click();let form=page.getByRole('dialog',{name:'משימה חדשה',exact:true})
   await form.getByLabel('אחראי פנימי',{exact:true}).selectOption({label:'+ הוספת פריט חדש'})
   const staff=page.getByRole('dialog',{name:'הוספת אחראי פנימי',exact:true});await staff.getByLabel('שם אחראי פנימי',{exact:true}).fill('QA UI אחראי ללא גישה');await staff.locator('[name=email]').fill('staff-qa@example.invalid');await staff.getByRole('button',{name:'הוספה ובחירה',exact:true}).click();await staff.waitFor({state:'hidden'})
   await form.getByLabel('צבע',{exact:true}).selectOption({label:'+ הוספת פריט חדש'})
   const color=page.getByRole('dialog',{name:'הוספת צבע',exact:true});await color.getByLabel('שם צבע',{exact:true}).fill('QA צבע ממשק');await color.locator('input[type=color]').fill('#246ace');await color.getByRole('button',{name:'הוספה ובחירה',exact:true}).click();await color.waitFor({state:'hidden'})
   await form.getByRole('button',{name:'ביטול',exact:true}).click();await page.reload();await page.locator('.topbar').waitFor()
   const data=await load();assert.ok(data.team.some(member=>member.staffOnly&&member.name==='QA UI אחראי ללא גישה'))
   await page.getByRole('button',{name:'משימה חדשה',exact:true}).click();form=page.getByRole('dialog',{name:'משימה חדשה',exact:true});await form.getByLabel('צבע',{exact:true}).selectOption('color:#246ace');await form.getByRole('button',{name:'ביטול',exact:true}).click()
  })
  await checked('deployed browser creates a task with staff/color/time and persists an inline deadline edit',async()=>{
   const staff=(await load()).team.find(member=>member.name==='QA UI אחראי ללא גישה')
   await page.getByRole('button',{name:'משימה חדשה',exact:true}).click();const form=page.getByRole('dialog',{name:'משימה חדשה',exact:true})
   await form.getByLabel('שם המשימה',{exact:true}).fill('QA live UI task');await form.getByLabel('אחראי פנימי',{exact:true}).selectOption(staff.id);await form.getByLabel('צבע',{exact:true}).selectOption('color:#246ace');await form.locator('[name=dueDate]').fill('2026-12-10');await form.locator('[name=dueTime]').fill('15:30');await form.getByRole('button',{name:'יצירת משימה',exact:true}).click();await form.waitFor({state:'hidden'})
   await page.locator('.workspace-save-button').first().click();await page.locator('.save-indicator.saved').waitFor();await page.reload();await page.locator('.topbar').waitFor()
   let task=(await load()).tasks.find(task=>task.title==='QA live UI task');assert.equal(task.colorTag,'color:#246ace');assert.equal(task.assigneeId,staff.id);assert.equal(task.dueAt,'2026-12-10T13:30:00.000Z')
   await page.getByLabel('שעת יעד עבור QA live UI task',{exact:true}).fill('16:45');await page.locator('.workspace-save-button').first().click();await page.locator('.save-indicator.saved').waitFor();task=(await load()).tasks.find(task=>task.title==='QA live UI task');assert.equal(task.dueAt,'2026-12-10T14:45:00.000Z')
  })
  await checked('deployed browser recovers an inline title after immediate reload and persists it on the server',async()=>{
   const task=(await load()).tasks.find(item=>item.title==='QA live UI task');assert.ok(task)
   const field=page.locator('tr[data-task-id="'+task.id+'"] .task-title-input')
   const title='QA live rapid reload title'
   await field.fill(title)
   await page.reload();await page.locator('.topbar').waitFor()
   await field.waitFor();assert.equal(await field.inputValue(),title)
   const until=Date.now()+15000;let serverTask
   while(Date.now()<until){
    serverTask=(await load()).tasks.find(item=>item.id===task.id);if(serverTask?.title===title)break
    await new Promise(resolve=>setTimeout(resolve,300))
   }
   assert.equal(serverTask?.title,title);assert.equal(serverTask?.dueAt,task.dueAt)
  })
  await checked('deployed browser restores and discards its local draft without sending mail',async()=>{
   const key='compose:qa-ui-local',response=await qa.call('/api/google/gmail/draft-v2','PUT',{key,revision:0,ownerId:qa.id,requestKey:crypto.randomUUID(),to:'qa@example.invalid',subject:'QA UI unsent draft',body:'Harmless unsent QA text',html:'<p>Harmless unsent QA text</p>',attachments:[]});assert.equal(response.status,200)
   await page.goto(origin+'/#app?page=inbox');await page.getByRole('button',{name:'טיוטות',exact:true}).click();await page.locator('.draft-row .mailbox-row').filter({hasText:'QA UI unsent draft'}).click();await page.locator('.tiptap[contenteditable=true]').waitFor();assert.equal(await page.getByLabel('נושא',{exact:true}).inputValue(),'QA UI unsent draft')
   page.once('dialog',dialog=>dialog.accept());await page.getByRole('button',{name:'מחיקת טיוטה',exact:true}).click();await page.getByRole('heading',{name:/^דואר נכנס/}).waitFor();await page.locator('.mail-compose').waitFor({state:'hidden'})
   const restored=await (await qa.call('/api/google/gmail/draft-v2?key='+encodeURIComponent(key))).json();assert.equal(restored.draft,null)
  })
 }catch(error){
  await page.screenshot({path:`artifacts/audit/full-feature-live-ui-${origin.includes('staging-')?'staging':'production'}-failure.png`,fullPage:true}).catch(()=>{})
  console.log('QA browser alerts: '+JSON.stringify(await page.locator('.error-banner').allTextContents().catch(()=>[])))
  throw error
 }finally{await context.close();await browser.close()}
}
