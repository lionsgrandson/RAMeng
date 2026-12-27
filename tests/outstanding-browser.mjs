import {revealDesignControls,revealTaskActions,selectDesignTab} from './design-disclosures.mjs'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {join,resolve} from 'node:path'
import {mkdir,writeFile} from 'node:fs/promises'
import {createServer} from 'vite'
const {chromium}=createRequire(join(resolve(process.env.RAMENG_TEST_BROWSER_RUNTIME || 'artifacts/qa-runtime'),'package.json'))('playwright')
const base='http://127.0.0.1:4191',results=[]
const server=await createServer({configFile:'tests/qa.config.mjs',server:{port:4191,strictPort:true}});await server.listen()
const browser=await chromium.launch({headless:true})
async function scenario(name,run,route='tasks',width=1440,initial={}){
 const context=await browser.newContext({viewport:{width,height:950}}),page=await context.newPage();page.setDefaultTimeout(15000);page.setDefaultNavigationTimeout(60000)
 await context.addInitScript(values=>{for(const [key,value] of Object.entries(values))localStorage.setItem(key,value)},initial)
 const errors=[];page.on('pageerror',error=>errors.push(error.message))
 await context.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():route.abort())
 try{await page.goto(base+'/#app?page='+route);await revealDesignControls(page);await page.locator('.topbar').waitFor();await run(page);assert.deepEqual(errors,[]);results.push({name,passed:true});console.log('PASS '+name)}catch(error){results.push({name,passed:false,error:String(error)});console.error('FAIL '+name+': '+error);await page.screenshot({path:`artifacts/audit/outstanding-failure-${results.length}.png`,fullPage:true})}finally{await context.close()}
}
const save=async page=>{await page.locator('.workspace-save-button').first().click();await page.locator('.save-indicator.saved').waitFor()}
try{
 await mkdir('artifacts/audit',{recursive:true})
 await scenario('cold startup prefetch shows loading, never false zero, and deduplicates entry and warm navigation',async page=>{
  await page.locator('.sidebar').getByRole('button',{name:/^תיבת דואר נכנס/}).click()
  assert.equal(await page.getByRole('heading',{name:'אין מיילים להצגה',exact:true}).count(),0)
  assert.equal(await page.getByText('0 הודעות מוצגות',{exact:true}).count(),0)
  assert.ok(await page.getByText('טוען הודעות...',{exact:true}).count()>0)
  await page.locator('.mailbox-row:visible').waitFor();assert.equal(await page.evaluate(()=>Number(localStorage.getItem('qa-inbox-requests'))),1)
  await page.locator('.sidebar').getByRole('button',{name:/^משימות/}).click();await page.locator('.sidebar').getByRole('button',{name:/^תיבת דואר נכנס/}).click()
  assert.equal(await page.locator('.mailbox-row:visible').count(),1);assert.equal(await page.evaluate(()=>Number(localStorage.getItem('qa-inbox-requests'))),1)
  await page.getByRole('button',{name:'רענון',exact:true}).click();assert.equal(await page.locator('.mailbox-row:visible').count(),1)
  await page.waitForFunction(()=>Number(localStorage.getItem('qa-inbox-requests'))===2);await page.getByRole('button',{name:'רענון',exact:true}).waitFor()
 },'overview',1440,{'qa-inbox-delay':'1800'})
 await scenario('genuine empty inbox appears only after a successful result',async page=>{
  assert.equal(await page.getByRole('heading',{name:'אין מיילים להצגה',exact:true}).count(),0)
  await page.getByRole('heading',{name:'אין מיילים להצגה',exact:true}).waitFor();await page.getByText('0 הודעות מוצגות',{exact:true}).waitFor()
 },'inbox',1440,{'qa-inbox-delay':'500','qa-inbox-empty':'1'})
 await scenario('first-load error has its own state and explicit retry loads messages',async page=>{
  await page.getByText('תקלה זמנית בדואר',{exact:true}).waitFor()
  assert.equal(await page.getByRole('heading',{name:'אין מיילים להצגה',exact:true}).count(),0);assert.equal(await page.getByText('0 הודעות מוצגות',{exact:true}).count(),0)
  await page.evaluate(()=>localStorage.removeItem('qa-inbox-error'));await page.getByRole('button',{name:'רענון',exact:true}).click();await page.locator('.mailbox-row:visible').waitFor()
 },'inbox',1440,{'qa-inbox-error':'1'})
 await scenario('mailbox change isolates pending reads and prevents old results from replacing the new mailbox',async page=>{
  await page.waitForFunction(()=>Number(localStorage.getItem('qa-inbox-requests'))===1)
  await page.evaluate(()=>{localStorage.setItem('qa-mailbox-email','new@example.test');localStorage.setItem('qa-inbox-subject','New mailbox only');localStorage.setItem('qa-inbox-delay','50');window.dispatchEvent(new CustomEvent('rameng-mailbox-status',{detail:{connected:true,email:'new@example.test'}}))})
  await page.locator('.mailbox-subject').filter({hasText:'New mailbox only'}).waitFor();await page.waitForTimeout(1700)
  assert.equal(await page.locator('.mailbox-subject').filter({hasText:'Old mailbox only'}).count(),0);assert.equal(await page.evaluate(()=>Number(localStorage.getItem('qa-inbox-requests'))),2)
 },'inbox',1440,{'qa-inbox-delay':'1500','qa-inbox-subject':'Old mailbox only'})
 await scenario('Drive stale-link recovery is explicit, keeps Google files, and permits a fresh creation intent',async page=>{
  await page.getByRole('button',{name:'ביטול הקישור הקודם',exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:'יצירת תיקייה חדשה',exact:true}).isEnabled(),false)
  assert.equal(await page.getByRole('button',{name:'חיבור הרשאת צפייה בתיקיות Drive',exact:true}).count(),0)
  await page.getByRole('button',{name:'ביטול הקישור הקודם',exact:true}).click();await page.getByRole('dialog',{name:'אישור מחיקה'}).getByRole('button',{name:'אישור מחיקה',exact:true}).click()
  await page.getByText('הקישור בוטל',{exact:true}).waitFor();await page.getByRole('button',{name:'יצירת תיקייה חדשה',exact:true}).click();await page.getByText('התיקייה חוברה',{exact:true}).waitFor()
  assert.ok(await page.getByRole('link',{name:'פתיחת התיקייה',exact:true}).getAttribute('href'))
 },'projects&project=qa-project&tab=drive',1440,{'qa-drive-folder-error':'1'})
 await scenario('mail navigation preserves rows, filters, pagination cache and request count; failed refresh keeps rows',async page=>{
  await page.locator('.mailbox-row').waitFor();await page.getByLabel('סינון לפי מצב קריאה').selectOption('unread')
  const count=await page.evaluate(()=>Number(localStorage.getItem('qa-inbox-requests')))
  await page.locator('.sidebar').getByRole('button',{name:/^משימות/}).click();await page.getByRole('button',{name:'משימה חדשה',exact:true}).waitFor()
  await page.locator('.sidebar').getByRole('button',{name:/^תיבת דואר נכנס/}).click();await page.locator('.mailbox-row').waitFor()
  assert.equal(await page.getByLabel('סינון לפי מצב קריאה').inputValue(),'unread');assert.equal(await page.evaluate(()=>Number(localStorage.getItem('qa-inbox-requests'))),count)
  await page.reload();await revealDesignControls(page);await page.locator('.mailbox-row').waitFor();assert.equal(await page.evaluate(()=>Number(localStorage.getItem('qa-inbox-requests'))),count)
  await page.evaluate(()=>localStorage.setItem('qa-inbox-error','1'));await page.getByRole('button',{name:'רענון',exact:true}).click();await page.getByText('תקלה זמנית בדואר',{exact:true}).waitFor();assert.equal(await page.locator('.mailbox-row').count(),1)
 },'inbox')
 await scenario('email task without project exposes both assignments and preserves original correspondence',async page=>{
  await page.locator('.mailbox-row').click();await page.getByRole('button',{name:'יצירת משימה מהמייל',exact:true}).click();const form=page.getByRole('dialog',{name:'בדיקה ואישור משימה מהמייל'})
  assert.equal(await form.getByLabel('פרויקט למשימה',{exact:true}).inputValue(),'');assert.equal(await form.getByLabel('אחראי פנימי',{exact:true}).isEnabled(),true)
  await form.getByLabel('איש קשר חיצוני',{exact:true}).selectOption('qa-client');await form.getByLabel('כותרת המשימה').fill('Email without project')
  assert.equal(await form.getByRole('checkbox',{name:'שליחת הודעה לאחראי החיצוני'}).isChecked(),false)
  await form.getByRole('button',{name:'אישור ויצירת משימה'}).click();await form.waitFor({state:'hidden'});await save(page)
  const state=await page.evaluate(()=>JSON.parse(localStorage.getItem('rameng-qa-developer'))),task=state.tasks.find(task=>task.title==='Email without project')
  assert.ok(!task.projectId);assert.equal(task.externalContactId,'qa-client');assert.equal(task.sourceEmail.messageId,'qa-mail');assert.equal(task.sourceEmail.subject,'מייל בדיקה');assert.equal(await page.evaluate(()=>localStorage.getItem('qa-deliveries')),null)
 },'inbox')

 await scenario('row assignment starts private and opens scheduling without queueing',async page=>{
  await page.getByRole('button',{name:'משימה חדשה',exact:true}).click();await revealDesignControls(page);await page.getByLabel('שם המשימה',{exact:true}).fill('Controlled row schedule');await page.getByRole('button',{name:'יצירת משימה',exact:true}).click();await save(page)
  const id=await page.evaluate(()=>JSON.parse(localStorage.getItem('rameng-qa-developer')).tasks.find(t=>t.title==='Controlled row schedule').id)
  await revealTaskActions(page.locator('[data-task-id="'+id+'"]'));await page.locator('[data-task-id="'+id+'"]').getByRole('button',{name:'הקצאה לאיש קשר',exact:true}).click()
  const row=page.getByRole('dialog',{name:/אחראי חיצוני.*Controlled row schedule/})
  await row.getByLabel('איש קשר להקצאת משימה',{exact:true}).selectOption('qa-client')
  const notify=row.getByRole('checkbox',{name:'שליחת הודעה לאחראי החיצוני',exact:true})
  assert.equal(await notify.isChecked(),false)
  assert.equal(await row.getByLabel('מועד שליחת הודעה',{exact:true}).count(),0)
  await notify.check();await row.getByLabel('מועד שליחת הודעה',{exact:true}).selectOption('scheduled')
  await row.getByRole('button',{name:'שמירה',exact:true}).click()
  const review=page.getByRole('dialog',{name:'Controlled row schedule',exact:true})
  await review.getByLabel('תאריך שליחה',{exact:true}).waitFor()
  assert.equal(await review.getByLabel('מועד שליחת הודעה',{exact:true}).inputValue(),'scheduled')
  assert.equal(await page.evaluate(()=>localStorage.getItem('qa-deliveries')),null)
 })
 await scenario('task retains a selectable original email after a separate delivery thread is linked',async page=>{
  await page.getByRole('button',{name:'משימה חדשה',exact:true}).click();await revealDesignControls(page);await page.getByLabel('שם המשימה',{exact:true}).fill('Controlled source task');await page.getByRole('button',{name:'יצירת משימה',exact:true}).click();await save(page)
  const id=await page.evaluate(()=>{const key='rameng-qa-developer',w=JSON.parse(localStorage.getItem(key)),task=w.tasks.find(t=>t.title==='Controlled source task');task.sourceEmail={provider:'gmail',messageId:'qa-original-message',threadId:'qa-original',mailboxUserId:'qa-user'};localStorage.setItem(key,JSON.stringify(w));localStorage.setItem('qa-task-mail-links',JSON.stringify({[task.id]:{threadId:'qa-followup',to:'controlled@example.test'}}));localStorage.setItem('qa-distinct-threads','1');return task.id})
  await page.reload();await revealDesignControls(page);await revealTaskActions(page.locator(`[data-task-id="${id}"]`));await page.locator(`[data-task-id="${id}"]`).getByRole('button',{name:'פרטי משימה ומייל',exact:true}).click();const dialog=page.getByRole('dialog',{name:'Controlled source task',exact:true});await dialog.getByRole('button',{name:'התכתבות במייל',exact:true}).click()
  await dialog.getByRole('heading',{name:'Controlled follow-up thread',exact:true}).waitFor();await dialog.getByRole('button',{name:'המייל המקורי',exact:true}).click();await dialog.getByRole('heading',{name:'Controlled original thread',exact:true}).waitFor()
  await dialog.getByRole('button',{name:'התכתבות המשימה',exact:true}).click();await dialog.getByRole('heading',{name:'Controlled follow-up thread',exact:true}).waitFor()
  assert.equal(await page.evaluate(id=>JSON.parse(localStorage.getItem('rameng-qa-developer')).tasks.find(t=>t.id===id).sourceEmail.threadId,id),'qa-original')
 })
 await scenario('external selectors restrict project contacts and require resolving a changed project',async page=>{
  await page.getByRole('button',{name:'משימה חדשה',exact:true}).click();await revealDesignControls(page);await page.getByLabel('שם המשימה',{exact:true}).fill('Seed');await page.getByRole('button',{name:'יצירת משימה',exact:true}).click();await save(page);await page.evaluate(()=>{const key='rameng-qa-developer',w=JSON.parse(localStorage.getItem(key));w.contacts.push({id:'unrelated',name:'Unrelated contact',email:'other@example.test',tags:[],status:'פעיל'});w.projects.push({id:'other-project',name:'Other project',clientIds:['unrelated'],status:'בתכנון',address:'QA'});localStorage.setItem(key,JSON.stringify(w))});await page.reload();await revealDesignControls(page);await page.getByRole('button',{name:'משימה חדשה',exact:true}).click();await revealDesignControls(page);const form=page.getByRole('dialog',{name:'משימה חדשה',exact:true})
  const external=form.getByLabel('איש קשר חיצוני',{exact:true});await external.selectOption('unrelated');await form.getByLabel('פרויקט',{exact:true}).selectOption('qa-project')
  await form.getByLabel('שם המשימה',{exact:true}).fill('Resolve assignment');await form.getByRole('button',{name:'יצירת משימה',exact:true}).click();await form.getByRole('alert').waitFor();assert.equal(await form.isVisible(),true)
  await external.selectOption('qa-client');assert.equal(await external.locator('option[value="unrelated"]').count(),0);await form.getByRole('button',{name:'יצירת משימה',exact:true}).click();await form.waitFor({state:'hidden'})
  await save(page);const state=await page.evaluate(()=>JSON.parse(localStorage.getItem('rameng-qa-developer')));assert.equal(state.tasks.find(task=>task.title==='Resolve assignment').externalContactId,'qa-client')
 })
 await scenario('task templates remain editable and instances preserve their own identity',async page=>{
  await page.getByRole('button',{name:'תבניות משימות',exact:true}).click();let form=page.getByRole('dialog',{name:'תבניות משימות',exact:true})
  await form.getByRole('button',{name:'תבנית חדשה',exact:true}).click();await form.getByLabel('שם תבנית',{exact:true}).fill('QA template')
  await form.getByRole('button',{name:'הוספת משימה לתבנית',exact:true}).click();await form.getByLabel('שם משימה',{exact:true}).fill('Controlled template task')
  await form.getByRole('button',{name:'סיום',exact:true}).click();await save(page)
  const state=await page.evaluate(()=>JSON.parse(localStorage.getItem('rameng-qa-developer'))),template=state.checklistTemplates.find(item=>item.name==='QA template')
  await page.goto(base+'/#app?page=projects&project=qa-project&tab=tasks');await revealDesignControls(page);await page.getByLabel('החלת צ׳ק ליסט',{exact:true}).selectOption(template.id);await save(page)
  let data=await page.evaluate(()=>JSON.parse(localStorage.getItem('rameng-qa-developer'))),task=data.tasks.find(item=>item.title==='Controlled template task');assert.ok(task);assert.notEqual(task.id,template.items[0].id)
  await page.locator(`[data-task-id="${task.id}"]`).getByLabel('שם משימה',{exact:true}).fill('Edited project instance');await save(page)
  data=await page.evaluate(()=>JSON.parse(localStorage.getItem('rameng-qa-developer')));assert.equal(data.checklistTemplates.find(item=>item.id===template.id).items[0].title,'Controlled template task')
 })
 await scenario('Drive share closes only after success and PDF version upload targets the existing file',async page=>{
  await page.getByRole('button',{name:'יצירת תיקייה חדשה',exact:true}).click();await page.getByText('התיקייה חוברה',{exact:true}).waitFor()
  await page.getByRole('button',{name:'שיתוף קובץ',exact:true}).first().click();const dialog=page.getByRole('dialog',{name:/שיתוף/});await dialog.getByLabel('מייל לשיתוף Drive').fill('qa@example.test')
  await page.evaluate(()=>localStorage.setItem('qa-share-error','1'));await dialog.getByRole('button',{name:'שיתוף ושליחת הודעה',exact:true}).click();await dialog.getByRole('alert').waitFor();assert.equal(await dialog.isVisible(),true)
  await page.evaluate(()=>localStorage.removeItem('qa-share-error'));await dialog.getByRole('button',{name:'שיתוף ושליחת הודעה',exact:true}).click();await dialog.waitFor({state:'hidden'});assert.equal(JSON.parse(await page.evaluate(()=>localStorage.getItem('qa-drive-permissions'))).length,1)
  await page.getByRole('button',{name:'העלאת גרסת PDF',exact:true}).click();await page.getByRole('dialog',{name:/העלאת גרסה/}).waitFor()
  await page.getByLabel('PDF מעודכן').setInputFiles({name:'edited.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4 edited QA')});await page.getByText('גרסת ה-PDF עודכנה',{exact:true}).waitFor()
  const payload=JSON.parse(await page.evaluate(()=>localStorage.getItem('qa-drive-version-upload')));assert.equal(payload.fileId,'qa-plan');assert.equal(payload.expectedVersion,'1')
 },'projects&project=qa-project&tab=drive')
 for(const width of [390,768,1440])await scenario(`task resizing persists and RTL fits at ${width}px`,async page=>{
  const handle=page.getByRole('separator',{name:/שינוי רוחב עמודה/}).first();await handle.focus();const before=await handle.getAttribute('aria-valuenow');await handle.press('ArrowLeft');assert.notEqual(await handle.getAttribute('aria-valuenow'),before);await save(page)
  const columns=await page.evaluate(()=>JSON.parse(localStorage.getItem('rameng-qa-developer')).taskColumns);await page.reload();await revealDesignControls(page);await page.getByRole('separator',{name:/שינוי רוחב עמודה/}).first().waitFor();assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem('rameng-qa-developer')).taskColumns),columns)
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false)
 },'tasks',width)
}finally{await browser.close();await server.close();await writeFile('artifacts/audit/outstanding-browser.json',JSON.stringify({at:new Date().toISOString(),results},null,2))}
if(results.some(row=>!row.passed))process.exitCode=1
