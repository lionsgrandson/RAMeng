import {revealDesignControls,revealTaskActions,selectDesignTab} from './design-disclosures.mjs'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {join,resolve} from 'node:path'
import {mkdir,writeFile} from 'node:fs/promises'
import {createServer} from 'vite'
const {chromium,webkit,devices}=createRequire(join(resolve(process.env.RAMENG_TEST_BROWSER_RUNTIME || 'artifacts/qa-runtime'),'package.json'))('playwright')
const port=Number(process.env.RAMENG_TEST_BROWSER_PORT || 4188)
const base='http://127.0.0.1:'+port,results=[]
const server=await createServer({configFile:'tests/qa.config.mjs',server:{host:'127.0.0.1',port,strictPort:true}});await server.listen()
const iphone=process.env.RAMENG_TEST_IPHONE==='1'
const browser=await (iphone?webkit:chromium).launch({headless:true,...(process.env.RAMENG_TEST_CHROMIUM?{executablePath:process.env.RAMENG_TEST_CHROMIUM}:{})})
const draft={key:'compose:full-audit:new',to:'qa@example.test',subject:'טיוטת בדיקה',body:'תוכן מקורי',html:'<p>תוכן מקורי</p>',attachments:[],draftId:'qa-draft',synced:true,revision:0}
async function scenario(name,run,{width=1440,drafts=false,query='',pages}={}){
 if (iphone && name.endsWith('at 1440px')) return
 if (iphone) name=name.replace('at 390px','on iPhone 13 WebKit')
 const context=await browser.newContext(iphone?devices['iPhone 13']:{viewport:{width,height:900}});const page=await context.newPage();page.setDefaultTimeout(15000);page.setDefaultNavigationTimeout(60000)
 await context.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():route.abort())
 if(drafts)await context.addInitScript(draft=>{if(!localStorage.getItem('qa-audit-seeded')){localStorage.setItem('qa-draft:'+draft.key,JSON.stringify(draft));localStorage.setItem('qa-audit-seeded','1')}},draft)
 if(pages)await context.addInitScript(pages=>localStorage.setItem('qa-draft-pages',JSON.stringify(pages)),pages)
 const errors=[];page.on('pageerror',error=>errors.push(error.message))
 try{await page.goto(`${base}/${query}#app?page=${drafts?'inbox':'tasks'}`);await revealDesignControls(page);await page.locator('.topbar').waitFor();if(drafts)await page.getByRole('button',{name:'טיוטות',exact:true}).click();await run(page,context);assert.deepEqual(errors,[]);results.push({name,passed:true});console.log('PASS '+name)}catch(error){results.push({name,passed:false,error:String(error),errors});console.error('FAIL '+name+': '+error);await page.screenshot({path:`artifacts/audit/full-feature-failure-${results.length}.png`,fullPage:true})}finally{await context.close()}
}
const saved=page=>page.evaluate(()=>JSON.parse(localStorage.getItem('rameng-qa-developer')))
async function save(page){await page.locator('.workspace-save-button').first().click();await page.locator('.save-indicator.saved').waitFor()}
try{
 await mkdir('artifacts/audit',{recursive:true})
 await scenario('task title survives an immediate reload before the server receives the edit',async page=>{
  await page.locator('tr[data-task-id="qa-task"] .task-title-input').waitFor()
  const field=page.locator('tr[data-task-id="qa-task"] .task-title-input')
  const title='QA fast reload title'
  await field.fill(title)
  await page.reload();await revealDesignControls(page)
  await page.locator('.topbar').waitFor()
  await page.waitForFunction(title=>JSON.parse(localStorage.getItem('rameng-qa-developer')||'{}').tasks?.some(task=>task.id==='qa-task'&&task.title===title),title,{timeout:3500})
  assert.equal(await field.inputValue(),title)
 })
 await scenario('rapid reload preserves an unrelated newer server field and does not leave a pending title',async page=>{
  const field=page.locator('tr[data-task-id="qa-task"] .task-title-input')
  await field.fill('QA persisted title')
  await save(page)
  await field.fill('QA second title after server change')
  await page.evaluate(()=>{
   const key='rameng-qa-developer', ws=JSON.parse(localStorage.getItem(key))
   ws.tasks.find(task=>task.id==='qa-task').description='Remote description'
   localStorage.setItem(key,JSON.stringify(ws))
   localStorage.setItem(key+'-version',String(Number(localStorage.getItem(key+'-version'))+1))
  })
  await page.reload();await revealDesignControls(page);await page.locator('.topbar').waitFor()
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('rameng-qa-developer')).tasks.find(t=>t.id==='qa-task').title==='QA second title after server change',null,{timeout:5000})
  const task=(await saved(page)).tasks.find(t=>t.id==='qa-task')
  assert.equal(task.description,'Remote description')
  await page.waitForFunction(()=>!sessionStorage.getItem('rameng-title-edit-v1:'+JSON.stringify(['qa-user','qa'])),null,{timeout:5000})
 })
 await scenario('rapid reload never overwrites a newer server title; the unsaved title can be copied',async page=>{
  const field=page.locator('tr[data-task-id="qa-task"] .task-title-input')
  await field.fill('QA original title')
  await save(page)
  await field.fill('QA unsaved local title')
  await page.evaluate(()=>{
   const key='rameng-qa-developer', ws=JSON.parse(localStorage.getItem(key))
   ws.tasks.find(task=>task.id==='qa-task').title='QA competing server title'
   localStorage.setItem(key,JSON.stringify(ws))
   localStorage.setItem(key+'-version',String(Number(localStorage.getItem(key+'-version'))+1))
  })
  await page.reload();await revealDesignControls(page);await page.locator('.topbar').waitFor()
  const conflict=page.locator('.save-recovery input[readonly]')
  assert.equal(await conflict.inputValue(),'QA unsaved local title')
  assert.equal(await field.inputValue(),'QA competing server title')
  assert.equal((await saved(page)).tasks.find(t=>t.id==='qa-task').title,'QA competing server title')
 })
 await scenario('rapid reload does not recreate a removed task',async page=>{
  const field=page.locator('tr[data-task-id="qa-task"] .task-title-input')
  await field.fill('QA original to delete')
  await save(page)
  await field.fill('QA pending removed task')
  await page.evaluate(()=>{
   const key='rameng-qa-developer', ws=JSON.parse(localStorage.getItem(key))
   ws.tasks=ws.tasks.filter(task=>task.id!=='qa-task')
   localStorage.setItem(key,JSON.stringify(ws))
   localStorage.setItem(key+'-version',String(Number(localStorage.getItem(key+'-version'))+1))
  })
  await page.reload();await revealDesignControls(page);await page.locator('.topbar').waitFor()
  assert.equal(await field.count(),0)
  assert.equal(await page.evaluate(()=>sessionStorage.getItem('rameng-title-edit-v1:'+JSON.stringify(['qa-user','qa']))),null)
 })
 await scenario('task create, read, edit reminder, reload, and delete persist',async page=>{
  await page.getByRole('button',{name:'משימה חדשה',exact:true}).click();await revealDesignControls(page)
  const form=page.getByRole('dialog',{name:'משימה חדשה',exact:true})
  await form.getByLabel('שם המשימה',{exact:true}).fill('QA reminder CRUD')
  await form.locator('[name=dueDate]').fill('2027-01-04')
  await form.getByRole('button',{name:'יצירת משימה',exact:true}).click()
  await form.waitFor({state:'hidden'});await save(page)
  let row=page.locator('.task-table tbody tr').filter({has:page.locator('input[value="QA reminder CRUD"]')})
  await revealTaskActions(row);await row.getByRole('button',{name:'פרטי משימה ומייל',exact:true}).click()
  let details=page.getByRole('dialog',{name:'QA reminder CRUD',exact:true})
  await details.locator('summary').filter({hasText:'תזכורות מועד'}).click()
  await details.getByLabel('הגדרות תזכורת').selectOption('custom')
  await details.getByLabel('תזכורת בתאריך ושעה').fill('2027-01-03T11:30')
  await page.keyboard.press('Escape')
  if(await details.isVisible())await details.getByRole('button',{name:'סגירה',exact:true}).click()
  await save(page);await page.reload();await revealDesignControls(page);await page.locator('.topbar').waitFor()
  assert.equal((await saved(page)).tasks.find(t=>t.title==='QA reminder CRUD').deadlineReminders.customAt,'2027-01-03T11:30')
  row=page.locator('.task-table tbody tr').filter({has:page.locator('input[value="QA reminder CRUD"]')})
  await revealTaskActions(row);await row.getByRole('button',{name:'מחיקה',exact:true}).click()
  await page.getByRole('dialog',{name:'אישור מחיקה'}).locator('button.primary.danger').click()
  await save(page);await page.reload();await revealDesignControls(page);await page.locator('.topbar').waitFor()
  assert.equal((await saved(page)).tasks.some(t=>t.title==='QA reminder CRUD'),false)
 })

 await scenario('inline internal staff persists after parent cancellation and user-management refresh without creating access',async page=>{
  await page.getByRole('button',{name:'משימה חדשה',exact:true}).click();await revealDesignControls(page)
  let form=page.getByRole('dialog',{name:'משימה חדשה',exact:true})
  await form.getByLabel('אחראי פנימי',{exact:true}).selectOption({label:'+ הוספת פריט חדש'})
  const add=page.getByRole('dialog',{name:'הוספת אחראי פנימי',exact:true})
  await add.getByLabel('שם אחראי פנימי',{exact:true}).fill('אחראי ללא גישה')
  await add.locator('[name=email]').fill('staff@example.test')
  await add.getByRole('button',{name:'הוספה ובחירה',exact:true}).click();await add.waitFor({state:'hidden'})
  const id=await form.getByLabel('אחראי פנימי',{exact:true}).inputValue()
  assert.ok(id.startsWith('staff-'))
  await form.getByRole('button',{name:'ביטול',exact:true}).click();await page.reload();await revealDesignControls(page);await page.locator('.topbar').waitFor()
  await page.goto(base+'/#app?page=team');await revealDesignControls(page);await page.getByText('אחראים פנימיים ללא חשבון משתמש',{exact:true}).waitFor()
  const state=await saved(page);const staff=state.team.find(member=>member.id===id)
  assert.equal(staff.staffOnly,true);assert.equal(staff.active,true);assert.equal(await page.evaluate(()=>localStorage.getItem('qa-members')),null)
 })
 await scenario('named custom colors persist without tasks, are reused and filter tasks; inline deadline time updates its instant',async page=>{
  await page.getByRole('button',{name:'משימה חדשה',exact:true}).click();await revealDesignControls(page);let form=page.getByRole('dialog',{name:'משימה חדשה',exact:true})
  await form.getByLabel('צבע',{exact:true}).selectOption({label:'+ הוספת פריט חדש'})
  const add=page.getByRole('dialog',{name:'הוספת צבע',exact:true});await add.getByLabel('שם צבע',{exact:true}).fill('כחול מיוחד');await add.locator('input[type=color]').fill('#123abc');await add.getByRole('button',{name:'הוספה ובחירה',exact:true}).click();await add.waitFor({state:'hidden'})
  await form.getByRole('button',{name:'ביטול',exact:true}).click();await page.reload();await revealDesignControls(page);await page.locator('.topbar').waitFor()
  await page.getByRole('button',{name:'משימה חדשה',exact:true}).click();await revealDesignControls(page);form=page.getByRole('dialog',{name:'משימה חדשה',exact:true})
  await form.getByLabel('שם המשימה',{exact:true}).fill('QA full task');await form.getByLabel('צבע',{exact:true}).selectOption('color:#123abc');await form.locator('[name=dueDate]').fill('2026-12-10');await form.locator('[name=dueTime]').fill('15:30');await form.getByRole('button',{name:'יצירת משימה',exact:true}).click();await form.waitFor({state:'hidden'});await save(page)
  const task=(await saved(page)).tasks.find(task=>task.title==='QA full task');assert.equal(task.colorTag,'color:#123abc');assert.equal(task.dueAt,'2026-12-10T13:30:00.000Z')
  await page.getByLabel('שעת יעד עבור QA full task',{exact:true}).fill('16:45');await save(page)
  assert.equal((await saved(page)).tasks.find(row=>row.id===task.id).dueAt,'2026-12-10T14:45:00.000Z')
  await page.getByLabel('סינון לפי צבע',{exact:true}).selectOption('color:#123abc');assert.equal(await page.locator('tr[data-task-id]').count(),1)
 })
 for(const width of [390,1440])await scenario(`draft folder opens saved contents and discards without sending at ${width}px`,async page=>{
  await page.locator('.draft-row .mailbox-row').click();await page.getByLabel('נושא',{exact:true}).waitFor();assert.equal(await page.getByLabel('נושא',{exact:true}).inputValue(),'טיוטת בדיקה')
  await page.locator('.tiptap[contenteditable=true]').fill('נוסח מעודכן שלא נשלח')
  await page.waitForFunction(key=>JSON.parse(localStorage.getItem('qa-draft:'+key)).body.includes('נוסח מעודכן'),draft.key)
  page.once('dialog',dialog=>dialog.accept());await page.getByRole('button',{name:'מחיקת טיוטה',exact:true}).click();await page.getByRole('heading',{name:/^דואר נכנס/}).waitFor();await page.getByRole('button',{name:'טיוטות',exact:true}).click();await page.getByText('אין טיוטות להצגה.',{exact:true}).waitFor()
  assert.equal(await page.evaluate(()=>localStorage.getItem('qa-last-sent-mail')),null)
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false)
 },{drafts:true,width})
 await scenario('draft folder deletion requires confirmation and a stale second tab cannot recreate it',async(page,context)=>{
  const second=await context.newPage();await second.goto(base+'/#app?page=inbox');await second.locator('.topbar').waitFor();await second.getByRole('button',{name:'טיוטות',exact:true}).click();await second.locator('.draft-row .mailbox-row').click();await second.getByLabel('נושא',{exact:true}).waitFor()
  await page.getByRole('button',{name:'מחיקת טיוטה טיוטת בדיקה',exact:true}).click();let confirm=page.getByRole('dialog',{name:'אישור מחיקה',exact:true});await confirm.getByRole('button',{name:'ביטול',exact:true}).click();assert.equal(await page.locator('.draft-row').count(),1)
  await page.getByRole('button',{name:'מחיקת טיוטה טיוטת בדיקה',exact:true}).click();confirm=page.getByRole('dialog',{name:'אישור מחיקה',exact:true});await confirm.getByRole('button',{name:'אישור מחיקה',exact:true}).click();await page.getByRole('heading',{name:/^דואר נכנס/}).waitFor();await page.getByRole('button',{name:'טיוטות',exact:true}).click();await page.getByText('אין טיוטות להצגה.',{exact:true}).waitFor()
  await second.locator('.tiptap[contenteditable=true]').fill('תוכן ישן מכרטיסייה אחרת');await second.getByRole('button',{name:'טעינת הטיוטה המעודכנת',exact:true}).waitFor()
  assert.equal(await second.evaluate(key=>localStorage.getItem('qa-draft:'+key),draft.key),null)
  assert.equal(await second.getByRole('button',{name:'שליחת מייל',exact:false}).isDisabled(),true)
 },{drafts:true})
 await scenario('failed durable draft save blocks sending and retains the editable contents',async page=>{
  await page.locator('.draft-row .mailbox-row').click();await page.getByLabel('נושא',{exact:true}).waitFor()
  await page.locator('.tiptap[contenteditable=true]').fill('תוכן לשמירה לפני שליחה')
  await page.getByRole('button',{name:'שליחת מייל',exact:true}).click()
  await page.getByText('הטיוטה טרם נשמרה בבטחה. לא בוצעה שליחה; נסו שוב לאחר חזרת השמירה.',{exact:true}).waitFor()
  assert.equal(await page.evaluate(()=>localStorage.getItem('qa-last-sent-mail')),null)
  assert.match(await page.locator('.tiptap[contenteditable=true]').innerText(),/תוכן לשמירה/)
 },{drafts:true,query:'?qaDraft=save-error'})
 await scenario('read-only users cannot create internal staff or colors',async page=>{
  assert.equal(await page.getByRole('button',{name:'משימה חדשה',exact:true}).count(),0)
  assert.equal(await page.locator('select option').filter({hasText:'+ הוספת פריט חדש'}).count(),0)
 },{query:'?qaRole=viewer'})
 const draftRow=(id,draftKey='gmail:'+id,subject=id)=>({id,threadId:id,draftId:id,draftKey,revision:0,subject,to:'qa@example.test',from:'qa@example.test',date:'2026-12-01T10:00:00Z',snippet:'',unread:false})
 await scenario('draft pagination survives legacy continuation and replaces a migrated provider alias',async page=>{
  await page.getByText('one',{exact:true}).waitFor();await page.getByRole('button',{name:'טיוטות נוספות',exact:true}).click();await page.getByText('two',{exact:true}).waitFor()
  await page.getByRole('button',{name:'טעינת טיוטות ישנות נוספות',exact:true}).click();await page.getByText('Canonical one',{exact:true}).waitFor();assert.equal(await page.locator('.draft-row').count(),2)
  await page.getByRole('button',{name:'טיוטות נוספות',exact:true}).click();await page.getByText('three',{exact:true}).waitFor();assert.equal(await page.locator('.draft-row').count(),3)
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('qa-draft-request')).pageToken),'third')
 },{drafts:true,pages:{first:{messages:[draftRow('one')],nextPageToken:'next',legacyCursor:'old'},'gmail:next':{messages:[draftRow('two')],nextPageToken:'third',legacyCursor:''},'legacy:old':{messages:[draftRow('one','canonical:one','Canonical one')],nextPageToken:'next',legacyCursor:''},'gmail:third':{messages:[draftRow('three')],nextPageToken:''}}})
 await scenario('table width visibility and compact density can be adjusted directly from the task page',async page=>{
  await page.getByRole('button',{name:'התאמת טבלת משימות',exact:true}).click()
  const dialog=page.getByRole('dialog',{name:'התאמת טבלת משימות',exact:true})
  await dialog.getByLabel('צפיפות טבלת משימות',{exact:true}).selectOption('compact')
  await dialog.getByLabel('רוחב עמודה משימה / תת משימה',{exact:true}).fill('25')
  await dialog.getByLabel('הצגת עמודה שעה',{exact:true}).uncheck()
  await dialog.locator('.workspace-save-button').click();await page.locator('.save-indicator.saved').waitFor();await dialog.getByRole('button',{name:'סגירה',exact:true}).click();await page.reload();await revealDesignControls(page);await page.locator('.table-density-compact').waitFor()
  assert.equal(await page.locator('thead th[data-column-key="scheduledTime"]').count(),0)
  assert.equal((await saved(page)).taskColumns.find(column=>column.key==='title').widthPercent,25)
 })
}finally{await browser.close();await server.close();await writeFile('artifacts/audit/full-feature-browser-results.json',JSON.stringify(results,null,2))}
const failed=results.filter(result=>!result.passed);console.log(`${results.length-failed.length}/${results.length} full feature browser scenarios passed`);if(failed.length)process.exitCode=1
