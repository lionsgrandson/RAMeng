import {revealDesignControls,revealTaskActions,selectDesignTab} from './design-disclosures.mjs'
import assert from 'node:assert/strict'
import {createServer} from 'vite'
import { createRequire } from 'node:module'
import { join,resolve } from 'node:path'
import { mkdir,writeFile } from 'node:fs/promises'
const runtime=process.env.RAMENG_TEST_BROWSER_RUNTIME
if(!runtime)throw new Error('Set RAMENG_TEST_BROWSER_RUNTIME')
const {chromium}=createRequire(join(resolve(runtime),'package.json'))('playwright')
const base='http://127.0.0.1:4182'
const server=await createServer({configFile:'tests/qa.config.mjs',server:{port:4182,strictPort:true}});await server.listen()
const browser=await chromium.launch({headless:true,executablePath:process.env.RAMENG_TEST_CHROMIUM})
await mkdir('artifacts/feedback',{recursive:true})
const results=[]
async function scenario(name,run,route='inbox',viewport={width:1440,height:900}){
  if(process.env.RAMENG_FEEDBACK_FILTER&&!name.includes(process.env.RAMENG_FEEDBACK_FILTER))return
  const context=await browser.newContext({viewport});const page=await context.newPage();page.setDefaultTimeout(12000);page.setDefaultNavigationTimeout(60000);const errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  await page.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():route.abort())
  try{await page.goto(`${base}/#app?page=${route}`);await revealDesignControls(page);await page.locator('.topbar').waitFor();await run(page);assert.deepEqual(errors,[]);results.push({name,passed:true});console.log(`PASS ${name}`)}catch(error){results.push({name,passed:false,error:String(error),pageErrors:errors});console.error(`FAIL ${name}: ${error}`);await page.screenshot({path:`artifacts/feedback/failure-${results.length}.png`,fullPage:true})}finally{await context.close()}
}
const savedWorkspace=page=>page.evaluate(()=>JSON.parse(localStorage.getItem('rameng-qa-developer')||'{}'))
async function save(page){await page.locator('.workspace-save-button').first().click();await page.locator('.save-indicator.saved').waitFor();await page.waitForFunction(()=>!!localStorage.getItem('rameng-qa-developer'))}
try{
  await scenario('multiple To CC BCC chips preserve draft, require rewrite approval, and appear in sent mail',async page=>{
    await page.getByRole('button',{name:'מייל חדש',exact:true}).click()
    const composer=page.locator('.mail-compose');const to=composer.getByLabel('נמען',{exact:true});await to.waitFor();await to.fill('one@example.test,two@example.test');await to.press('Enter')
    assert.equal(await composer.locator('.recipient-chip').count(),2)
    await composer.getByRole('button',{name:'עותק / עותק מוסתר',exact:true}).click()
    await composer.getByLabel('עותק (CC)',{exact:true}).fill('copy@example.test');await composer.getByLabel('עותק (CC)',{exact:true}).press('Enter')
    await composer.getByLabel('עותק מוסתר (BCC)',{exact:true}).fill('blind@example.test');await composer.getByLabel('עותק מוסתר (BCC)',{exact:true}).press('Enter')
    await composer.locator('[name=subject]').fill('מייל מרובה נמענים');const editor=composer.getByRole('textbox',{name:'תוכן ההודעה',exact:true});await editor.fill('שלום נא לעדכן את התוכנית')
    await composer.locator('.mail-rewrite summary').click();await composer.getByRole('button',{name:'שיפור ניסוח',exact:true}).click();await composer.getByRole('button',{name:'אישור והחלפת הטקסט',exact:true}).waitFor()
    assert.equal(await editor.innerText(),'שלום נא לעדכן את התוכנית');assert.equal(await page.evaluate(()=>localStorage.getItem('qa-last-sent-mail')),null)
    await composer.getByRole('button',{name:'אישור והחלפת הטקסט',exact:true}).click();assert.match(await editor.innerText(),/נוסח משופר/)
    await page.screenshot({path:'artifacts/feedback/recipients-rewrite.png',fullPage:false})
    await composer.getByRole('button',{name:'שליחת מייל',exact:true}).click();await page.getByText('המייל החדש נשלח בהצלחה',{exact:true}).waitFor()
    const sent=await page.evaluate(()=>JSON.parse(localStorage.getItem('qa-last-sent-mail')));assert.equal(sent.to,'one@example.test, two@example.test');assert.equal(sent.cc,'copy@example.test');assert.equal(sent.bcc,'blind@example.test')
    await page.getByRole('button',{name:'חזרה לרשימת המיילים',exact:true}).click();await page.getByRole('button',{name:'דואר יוצא',exact:true}).click();await page.getByRole('heading',{name:'דואר יוצא — נשלח',exact:true}).waitFor();await page.locator('.mailbox-row').waitFor()
  })
  await scenario('invalid or repeated chip cannot silently add a recipient',async page=>{
    await page.getByRole('button',{name:'מייל חדש',exact:true}).click();const composer=page.locator('.mail-compose');const to=composer.getByLabel('נמען',{exact:true});await to.fill('one@example.test');await to.press('Enter');await to.fill('one@example.test');await to.press('Enter');assert.equal(await composer.locator('.recipient-chip').count(),1)
    await to.fill('invalid-address');await to.press('Enter');await composer.getByRole('alert').waitFor();assert.equal(await composer.locator('input[name=to]').inputValue(),'one@example.test')
    assert.equal(await to.evaluate(element=>element.checkValidity()),false)
  })
  await scenario('email creates one task with inline discipline, external contact and Jerusalem due time; task embeds original thread',async page=>{
    await page.locator('.mailbox-row').click();await page.getByRole('button',{name:'יצירת משימה מהמייל',exact:true}).click();const dialog=page.getByRole('dialog')
    await dialog.getByLabel('פרויקט למשימה',{exact:true}).selectOption('qa-project');await dialog.getByLabel('כותרת המשימה',{exact:true}).fill('בדיקת תכנון מהמייל')
    await dialog.getByLabel('מקצוע',{exact:true}).selectOption({label:'+ הוספת פריט חדש'});await page.getByRole('dialog',{name:'הוספת מקצוע',exact:true}).locator('input').first().fill('אקוסטיקה');await page.getByRole('dialog',{name:'הוספת מקצוע',exact:true}).getByRole('button',{name:'הוספה ובחירה',exact:true}).click()
    await dialog.getByLabel('איש קשר חיצוני',{exact:true}).selectOption('qa-client');await dialog.getByLabel('תאריך יעד',{exact:true}).fill('2026-12-01');await dialog.getByLabel('שעת יעד',{exact:true}).fill('14:30');await dialog.getByRole('button',{name:'אישור ויצירת משימה',exact:true}).click();await save(page)
    const workspace=await savedWorkspace(page);const task=workspace.tasks.find(task=>task.sourceEmail);assert.equal(task.externalContactId,'qa-client');assert.equal(task.dueAt,'2026-12-01T12:30:00.000Z');assert.equal(task.sourceEmail.messageId,'qa-mail');assert.equal(task.sourceEmail.threadId,'qa-incoming-thread');assert.ok(task.professionId);assert.equal(await page.evaluate(()=>localStorage.getItem('qa-last-sent-mail')),null)
    await page.goto(`${base}/#app?page=tasks`);await revealDesignControls(page);const row=page.locator(`[data-task-id="${task.id}"]`);await revealTaskActions(row);await row.getByRole('button',{name:'פרטי משימה ומייל',exact:true}).click();await page.getByRole('button',{name:'התכתבות במייל',exact:true}).click();await page.locator('.task-conversation .email-message').waitFor();await page.getByRole('button',{name:'השב לכולם',exact:true}).click();await page.locator('.task-conversation .mail-compose').waitFor()
    await page.screenshot({path:'artifacts/feedback/task-conversation.png',fullPage:false})
  })
  await scenario('scheduled task mail can be reviewed, persisted, rescheduled and cancelled separately from association',async page=>{
    await revealTaskActions(page.locator('[data-task-id="qa-task"]'));await page.locator('[data-task-id="qa-task"]').getByRole('button',{name:'פרטי משימה ומייל',exact:true}).click();const dialog=page.getByRole('dialog');await dialog.getByLabel('איש קשר חיצוני',{exact:true}).selectOption('qa-client')
    // Close and save in the normal toolbar, then reopen the details.
    await dialog.getByRole('button',{name:'סגירה',exact:true}).click();await save(page);await revealTaskActions(page.locator('[data-task-id="qa-task"]'));await page.locator('[data-task-id="qa-task"]').getByRole('button',{name:'פרטי משימה ומייל',exact:true}).click()
    await dialog.getByRole('checkbox',{name:'שליחת הודעה לאחראי החיצוני',exact:true}).check();await dialog.getByLabel('מועד שליחת הודעה',{exact:true}).selectOption('scheduled');await dialog.getByLabel('תאריך שליחה',{exact:true}).fill('2027-01-02');await dialog.getByLabel('שעת שליחה',{exact:true}).fill('10:00');assert.equal(await page.evaluate(()=>localStorage.getItem('qa-deliveries')),null)
    await dialog.getByRole('button',{name:'אישור תזמון שליחה',exact:true}).click();await dialog.locator('.delivery-row').waitFor();assert.equal((await page.evaluate(()=>JSON.parse(localStorage.getItem('qa-deliveries'))))[0].scheduled_at,'2027-01-02T08:00:00.000Z')
    await dialog.getByLabel('תאריך חדש',{exact:true}).fill('2027-01-03');await dialog.getByRole('button',{name:'עדכון מועד שליחה',exact:true}).click();await page.waitForFunction(()=>JSON.parse(localStorage.getItem('qa-deliveries'))[0].scheduled_at.startsWith('2027-01-03'))
    await dialog.getByRole('button',{name:'ביטול שליחה מתוזמנת',exact:true}).click();await page.waitForFunction(()=>JSON.parse(localStorage.getItem('qa-deliveries'))[0].state==='cancelled');assert.equal(await page.evaluate(()=>localStorage.getItem('qa-last-sent-mail')),null)
  },'tasks')
  await scenario('inline project creation preserves outgoing draft and contact task creation stays internal',async page=>{
    await page.getByRole('button',{name:'מייל חדש',exact:true}).click();const editor=page.getByRole('textbox',{name:'תוכן ההודעה',exact:true});await editor.fill('טיוטה שצריך לשמור')
    await page.getByLabel('פרויקט לשיוך מייל',{exact:true}).selectOption({label:'+ הוספת פריט חדש'});await page.getByRole('dialog',{name:'הוספת פרויקט',exact:true}).locator('input').first().fill('פרויקט מתוך המייל');await page.getByRole('dialog',{name:'הוספת פרויקט',exact:true}).locator('[name=address]').fill('כתובת בדיקה');await page.getByRole('button',{name:'הוספה ובחירה',exact:true}).click();await page.getByRole('dialog',{name:'הוספת פרויקט',exact:true}).waitFor({state:'hidden'})
    assert.equal(await editor.innerText(),'טיוטה שצריך לשמור');const selected=await page.getByLabel('פרויקט לשיוך מייל',{exact:true}).inputValue();assert.ok(selected);await save(page);assert.ok((await savedWorkspace(page)).projects.some(project=>project.id===selected))
    await page.goto(`${base}/#app?page=clients&client=qa-client`);await revealDesignControls(page);await selectDesignTab(page,'משימות');await page.getByRole('button',{name:'משימה חדשה',exact:true}).click();await revealDesignControls(page);const dialog=page.getByRole('dialog');await dialog.locator('[name=projectId]').selectOption('qa-project');await dialog.locator('[name=title]').fill('משימה מתוך לקוח');await dialog.getByLabel('איש קשר חיצוני — שיוך פנימי',{exact:true}).selectOption({label:'+ הוספת פריט חדש'});await page.getByRole('dialog',{name:'הוספת איש קשר',exact:true}).locator('input').first().fill('יועץ מתוך משימה');await page.getByRole('dialog',{name:'הוספת איש קשר',exact:true}).locator('[name=email]').fill('consultant@example.test');await page.getByRole('dialog',{name:'הוספת איש קשר',exact:true}).getByRole('button',{name:'הוספה ובחירה',exact:true}).click();await page.getByRole('dialog',{name:'הוספת איש קשר',exact:true}).waitFor({state:'hidden'});await dialog.locator('[name=dueDate]').fill('2026-12-02');await dialog.locator('[name=dueTime]').fill('13:15');await dialog.getByRole('button',{name:'שמירה',exact:true}).click();await save(page)
    const workspace=await savedWorkspace(page),task=workspace.tasks.find(task=>task.title==='משימה מתוך לקוח');assert.ok(workspace.contacts.some(contact=>contact.id===task.externalContactId&&contact.email==='consultant@example.test'));assert.equal(task.dueAt,'2026-12-02T11:15:00.000Z');assert.equal(await page.evaluate(()=>localStorage.getItem('qa-last-sent-mail')),null)
    // Supply an active internal member in this disposable fixture before assigning.
    await page.evaluate(()=>{const workspace=JSON.parse(localStorage.getItem('rameng-qa-developer'));workspace.team=[{id:'qa-user',name:'בודק QA',email:'qa@example.test',role:'developer',active:true}];localStorage.setItem('rameng-qa-developer',JSON.stringify(workspace))});await page.goto(`${base}/#app?page=tasks`);await revealDesignControls(page);await page.reload();await revealDesignControls(page);await revealTaskActions(page.locator(`[data-task-id="${task.id}"]`));await page.locator(`[data-task-id="${task.id}"]`).getByRole('button',{name:'פרטי משימה ומייל',exact:true}).click();await page.getByRole('dialog').getByRole('combobox',{name:/^אחראי פנימי/}).selectOption('qa-user');await page.getByRole('dialog').getByRole('button',{name:'סגירה',exact:true}).click();await save(page);assert.equal(await page.evaluate(()=>localStorage.getItem('qa-legacy-notification-called')),null)
  })
  await scenario('direct task route opens the task details and survives reload',async page=>{
    await page.getByRole('dialog').waitFor()
    await page.getByRole('dialog').getByRole('button',{name:'פרטים ושליחה',exact:true}).waitFor()
    await page.reload();await revealDesignControls(page)
    await page.getByRole('dialog').getByRole('button',{name:'פרטים ושליחה',exact:true}).waitFor()
    await page.getByRole('dialog').getByRole('button',{name:'סגירה',exact:true}).click()
    await page.getByRole('dialog').waitFor({state:'hidden'})
  },'tasks&task=qa-task')
  await scenario('task email fields append to manual content without duplicates',async page=>{
    await revealTaskActions(page.locator('[data-task-id="qa-task"]'));await page.locator('[data-task-id="qa-task"]').getByRole('button',{name:'פרטי משימה ומייל',exact:true}).click()
    const dialog=page.getByRole('dialog')
    await dialog.getByLabel('איש קשר חיצוני',{exact:true}).selectOption('qa-client')
    await dialog.getByRole('checkbox',{name:'שליחת הודעה לאחראי החיצוני',exact:true}).check()
    const body=dialog.getByLabel('תוכן לשליחה',{exact:true})
    await body.fill('הודעה אישית')
    await dialog.locator('.task-mail-fields summary').click()
    const preview=dialog.getByLabel('תצוגה מקדימה של פרטי המשימה');await preview.waitFor();assert.match(await preview.innerText(),/שם המשימה:/)
    assert.equal(await dialog.getByRole('checkbox',{name:'שם המשימה',exact:true}).isChecked(),true)
    await dialog.getByRole('checkbox',{name:'שם המשימה',exact:true}).uncheck();assert.doesNotMatch(await preview.innerText(),/שם המשימה:/)
    await dialog.getByRole('checkbox',{name:'שם המשימה',exact:true}).check()
    const insert=dialog.getByRole('button',{name:'הוספת הפרטים שנבחרו',exact:true})
    await insert.click()
    assert.match(await body.inputValue(),/הודעה אישית/)
    assert.match(await body.inputValue(),/שם המשימה:/)
    assert.equal(await insert.isDisabled(),true)
    await dialog.getByRole('button',{name:'אישור ושליחה עכשיו',exact:true}).click()
    await dialog.locator('.delivery-row').waitFor()
    const saved=await savedWorkspace(page)
    assert.equal(saved.tasks.find(task=>task.id==='qa-task').externalContactId,'qa-client')
    assert.equal((await page.evaluate(()=>JSON.parse(localStorage.getItem('qa-deliveries')))).length,1)
  },'tasks')
  await scenario('task-email defaults persist and prefill only a fresh editable draft',async page=>{
    const openCompose=async()=>{
      await revealTaskActions(page.locator('[data-task-id="qa-task"]'));await page.locator('[data-task-id="qa-task"]').getByRole('button',{name:'פרטי משימה ומייל',exact:true}).click()
      const d=page.getByRole('dialog')
      await d.getByRole('button',{name:'התכתבות במייל',exact:true}).click()
      await d.getByRole('button',{name:'מייל המשך חדש',exact:true}).click()
      const form=d.locator('.mail-compose')
      const editor=form.locator('.tiptap[contenteditable=true]')
      await editor.waitFor()
      return {form, editor}
    }
    let {form,editor}=await openCompose()
    await editor.fill('Manual text stays here')
    await form.locator('.task-mail-fields summary').click()
    const title=form.getByRole('checkbox',{name:'שם המשימה',exact:true})
    await title.check()
    await form.getByRole('button',{name:'שמירת שדות בסיסיים כברירת מחדל',exact:true}).click()
    await form.getByText('ברירת המחדל נשמרה',{exact:true}).waitFor()
    assert.equal(await editor.innerText(),'Manual text stays here')
    await page.waitForFunction(()=>Object.keys(localStorage).some(key=>key.startsWith('qa-draft:') && localStorage.getItem(key)?.includes('Manual text stays here')))
    await page.reload();await revealDesignControls(page)
    ;({form,editor}=await openCompose())
    assert.equal(await editor.innerText(),'Manual text stays here')
    page.once('dialog',dialog=>dialog.accept())
    await form.getByRole('button',{name:'מחיקת טיוטה',exact:true}).click()
    await form.waitFor({state:'hidden'})
    await page.reload();await revealDesignControls(page)
    ;({form,editor}=await openCompose())
    assert.match(await editor.innerText(),/שם המשימה:/)
    assert.doesNotMatch(await editor.innerText(),/Manual text stays here/)
    assert.equal(await page.evaluate(()=>localStorage.getItem('qa-last-sent-mail')),null)
  },'tasks')
  for(const width of [360,768,1366])await scenario(`email task form remains RTL and within ${width}px`,async page=>{
    await page.locator('.mailbox-row').click();await page.getByRole('button',{name:'יצירת משימה מהמייל',exact:true}).click();await page.getByRole('dialog').waitFor();assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await page.screenshot({path:`artifacts/feedback/email-task-${width}.png`,fullPage:false})
  },'inbox',{width,height:800})
}finally{await browser.close();await server.close();await writeFile('artifacts/feedback/browser-results.json',JSON.stringify(results,null,2))}
if(results.some(result=>!result.passed))process.exitCode=1
