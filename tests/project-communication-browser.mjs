import {revealDesignControls,revealTaskActions,selectDesignTab} from './design-disclosures.mjs'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {join,resolve} from 'node:path'
import {mkdir,writeFile} from 'node:fs/promises'
import {createServer} from 'vite'
const runtime=process.env.RAMENG_TEST_BROWSER_RUNTIME
if(!runtime)throw Error('Set RAMENG_TEST_BROWSER_RUNTIME')
const {chromium}=createRequire(join(resolve(runtime),'package.json'))('playwright')
const server=await createServer({configFile:'tests/qa.config.mjs',server:{port:4184,strictPort:true}});await server.listen()
const {cloneWorkspace}=await server.ssrLoadModule('/src/seed.ts')
const browser=await chromium.launch({headless:true});const results=[]
const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jerusalem',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
const start=today+'T10:00:00Z'
const workspace=()=>({...cloneWorkspace(),contacts:[{id:'client',name:'לקוח',email:'client@example.test',status:'פעיל',tags:[],createdAt:start},{id:'consultant',name:'יועץ',email:'consultant@example.test',status:'פעיל',tags:[],createdAt:start}],projects:[{id:'qa-project',name:'פרויקט בדיקה',address:'כתובת בדיקה',clientIds:['client'],contactIds:['consultant'],status:'בתכנון',progress:0,createdAt:start},{id:'second-project',name:'פרויקט נוסף',address:'כתובת נוספת',clientIds:[],contactIds:[],status:'בתכנון',progress:0,createdAt:start}],events:[],tasks:[],reports:[],files:[]})
async function scenario(name,run,{route='projects&project=qa-project&tab=calendar',items={},width=1440,query='',setup}={}){
 if(process.env.RAMENG_PROJECT_COMM_FILTER && !name.includes(process.env.RAMENG_PROJECT_COMM_FILTER))return
 const context=await browser.newContext({viewport:{width,height:900}});const page=await context.newPage();page.setDefaultTimeout(12000);page.setDefaultNavigationTimeout(60000)
 const initial=workspace();setup?.(initial)
 await context.addInitScript(({workspace,items})=>{if(!localStorage.getItem('rameng-qa-developer'))localStorage.setItem('rameng-qa-developer',JSON.stringify(workspace));if(!localStorage.getItem('rameng-qa-viewer'))localStorage.setItem('rameng-qa-viewer',JSON.stringify(workspace));for(const [key,value] of Object.entries(items))if(localStorage.getItem(key)===null)localStorage.setItem(key,JSON.stringify(value))},{workspace:initial,items})
 const errors=[];page.on('pageerror',error=>errors.push(error.message))
 await page.route('**/*',route=>new URL(route.request().url()).origin==='http://127.0.0.1:4184'?route.continue():route.abort())
 try{await page.goto(`http://127.0.0.1:4184/${query}#app?page=${route}`);await revealDesignControls(page);await page.locator('.topbar').waitFor();await run(page);assert.deepEqual(errors,[]);results.push({name,passed:true});console.log('PASS '+name)}catch(error){results.push({name,passed:false,error:String(error),pageErrors:errors});console.error('FAIL '+name+': '+error);await page.screenshot({path:`artifacts/audit/project-communication-failure-${results.length}.png`,fullPage:true})}finally{await context.close()}
}
const saved=page=>page.evaluate(()=>JSON.parse(localStorage.getItem('rameng-qa-developer')))
async function save(page){await page.locator('.workspace-save-button').first().click();await page.locator('.save-indicator.saved').waitFor()}
const thread=(id,subject,from)=>({id,threadId:id,subject,from,to:'owner@example.test',date:start,snippet:'התכתבות',unread:true})
await mkdir('artifacts/audit',{recursive:true})
try{
 await scenario('project mail automatically includes client and consultant correspondence, deduplicates manual links and follows pages',async page=>{
  await page.getByText(/שיחת לקוח$/).waitFor();await page.getByText(/שיחת יועץ$/).waitFor()
  assert.equal(await page.locator('.mailbox-row').count(),3)
  assert.equal(await page.getByText(/התכתבות משויכת$/).count(),1)
  await page.getByRole('button',{name:'הודעות נוספות',exact:true}).click();await page.getByText(/שיחה נוספת$/).waitFor()
  assert.equal(await page.locator('.mailbox-row').count(),4)
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('qa-project-mail-query')).token),'next')
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('qa-project-mail-links')).length),1)
  assert.equal(await page.evaluate(()=>localStorage.getItem('qa-last-sent-mail')),null)
 },{route:'projects&project=qa-project&tab=mail',items:{'qa-project-mail-pages':{first:{threads:[thread('client-thread','שיחת לקוח','client@example.test'),thread('consultant-thread','שיחת יועץ','consultant@example.test'),thread('manual-thread','התכתבות משויכת','client@example.test')],nextPageToken:'next'},next:{threads:[thread('client-thread','שיחת לקוח','client@example.test'),thread('next-thread','שיחה נוספת','consultant@example.test')],nextPageToken:''}},'qa-project-mail-links':[{...thread('manual-thread','התכתבות משויכת','client@example.test'),projectId:'qa-project',orgId:'qa'}]}})
 await scenario('project Google calendar includes clients, consultants and explicit links and refreshes when the date range changes',async page=>{
  const panel=page.locator('.contact-calendar');await panel.getByText('פגישת יועץ',{exact:true}).waitFor();await panel.getByText('פגישת לקוח',{exact:true}).waitFor();await panel.getByText('אירוע משויך',{exact:true}).waitFor()
  assert.equal(await panel.getByText('אירוע לא קשור',{exact:true}).count(),0)
  const future=String(Number(today.slice(0,4))+2)+today.slice(4)
  await page.getByLabel('אירועי הלקוח עד תאריך',{exact:true}).fill(future)
  await page.getByLabel('אירועי הלקוח מתאריך',{exact:true}).fill(future)
  await panel.getByText('אין אירועים קשורים בטווח התאריכים שנבחר.',{exact:true}).waitFor()
 },{items:{'qa-project-contact-events':[{id:'c',summary:'פגישת לקוח',start,participants:['client@example.test']},{id:'consultant',summary:'פגישת יועץ',start,participants:['consultant@example.test']},{id:'unrelated',summary:'אירוע לא קשור',start,participants:['other@example.test']}],'qa-calendar-provider':[{id:'linked',summary:'אירוע משויך',start,sourceOrgId:'qa',sourceProjectId:'qa-project'}]}})
 for(const width of [1440,390])await scenario(`event created inside a project keeps its project and Google identity after reload at ${width}px`,async page=>{
  await page.getByRole('button',{name:'אירוע חדש בפרויקט',exact:true}).click();const form=page.getByRole('dialog',{name:'אירוע חדש בפרויקט',exact:true})
  await form.locator('[name=title]').fill('פגישה חדשה בפרויקט');await form.locator('[name=start]').fill(today+'T14:00');await form.getByRole('button',{name:'שמירת אירוע',exact:true}).click();await form.waitFor({state:'hidden'});await save(page)
  const state=await saved(page);assert.equal(state.events.length,1);assert.equal(state.events[0].projectId,'qa-project')
  const provider=await page.evaluate(()=>JSON.parse(localStorage.getItem('qa-calendar-provider')));assert.equal(provider.length,1);assert.equal(provider[0].sourceProjectId,'qa-project');assert.equal(provider[0].localEventId,state.events[0].id)
  await page.reload();await revealDesignControls(page);await page.locator('.contact-calendar').getByText('פגישה חדשה בפרויקט',{exact:true}).waitFor()
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
 },{width})
 await scenario('an existing private Google event can be linked and unlinked without sharing its contents or editing attendees',async page=>{
  const row=page.locator('.selected-day-item').filter({has:page.getByText('אירוע פרטי',{exact:true})})
  await row.getByRole('button',{name:'שיוך לפרויקט',exact:true}).click();let form=page.getByRole('dialog',{name:'שיוך אירוע לפרויקט',exact:true})
  await form.getByRole('combobox',{name:'פרויקט לאירוע',exact:true}).selectOption('qa-project');await form.getByRole('button',{name:'שמירת שיוך',exact:true}).click();await form.waitFor({state:'hidden'})
  assert.equal((await saved(page)).events.length,0)
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('qa-calendar-project-link')).projectId),'qa-project')
  await page.reload();await revealDesignControls(page);await row.getByRole('button',{name:'שיוך לפרויקט',exact:true}).click();form=page.getByRole('dialog',{name:'שיוך אירוע לפרויקט',exact:true});assert.equal(await form.getByRole('combobox',{name:'פרויקט לאירוע',exact:true}).inputValue(),'qa-project')
  await form.getByRole('combobox',{name:'פרויקט לאירוע',exact:true}).selectOption('');await form.getByRole('button',{name:'שמירת שיוך',exact:true}).click();await form.waitFor({state:'hidden'})
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('qa-calendar-project-link')).projectId),'')
 },{route:'calendar',items:{'qa-calendar-provider':[{id:'private',summary:'אירוע פרטי',start,editable:false,etag:'etag',participants:['other@example.test']}]}})
 await scenario('an existing CRM event can change projects and the project calendar follows the saved link',async page=>{
  const row=page.locator('.selected-day-item').filter({has:page.getByText('אירוע מקומי',{exact:true})});await row.getByRole('button',{name:'שיוך לפרויקט',exact:true}).click();const form=page.getByRole('dialog',{name:'שיוך אירוע לפרויקט',exact:true})
  await form.getByRole('combobox',{name:'פרויקט לאירוע',exact:true}).selectOption('second-project');await form.getByRole('button',{name:'שמירת שיוך',exact:true}).click();await form.waitFor({state:'hidden'})
  assert.equal((await saved(page)).events[0].projectId,'second-project')
  assert.equal(await page.evaluate(()=>localStorage.getItem('qa-calendar-project-link')),null)
  await page.goto('http://127.0.0.1:4184/#app?page=projects&project=second-project&tab=calendar');await revealDesignControls(page);await page.locator('.contact-calendar').getByText('אירוע מקומי',{exact:true}).waitFor()
 },{route:'calendar',setup:workspace=>{workspace.events=[{id:'local',projectId:'qa-project',title:'אירוע מקומי',start}]},items:{'qa-calendar-provider':[{id:'google-local',localEventId:'local',sourceOrgId:'qa',sourceProjectId:'qa-project',summary:'אירוע מקומי',start,editable:true,etag:'etag'}]}})
 await scenario('linking a Google event preserves an unrelated CRM event with the same title and time',async page=>{
  const rows=page.locator('.selected-day-item').filter({has:page.getByText('פגישה באותה שעה',{exact:true})})
  await rows.getByRole('button',{name:'שיוך לפרויקט',exact:true}).click();const form=page.getByRole('dialog',{name:'שיוך אירוע לפרויקט',exact:true})
  await form.getByRole('combobox',{name:'פרויקט לאירוע',exact:true}).selectOption('second-project');await form.getByRole('button',{name:'שמירת שיוך',exact:true}).click();await form.waitFor({state:'hidden'})
  await page.waitForFunction(()=>document.querySelectorAll('.selected-day-item').length===2)
  assert.equal((await saved(page)).events[0].projectId,'qa-project')
  await page.reload();await revealDesignControls(page);await page.locator('.topbar').waitFor();await page.waitForFunction(()=>document.querySelectorAll('.selected-day-item').length===2)
  assert.equal(await rows.count(),2);assert.equal((await saved(page)).events[0].id,'local')
 },{route:'calendar',setup:workspace=>{workspace.events=[{id:'local',projectId:'qa-project',title:'פגישה באותה שעה',start}]},items:{'qa-calendar-provider':[{id:'private-coincident',summary:'פגישה באותה שעה',start,editable:false}]}})
 await scenario('a Google creation failure preserves the new project event and explains which save failed',async page=>{
  await page.getByRole('button',{name:'אירוע חדש בפרויקט',exact:true}).click();const form=page.getByRole('dialog',{name:'אירוע חדש בפרויקט',exact:true});await form.locator('[name=title]').fill('אירוע שנשמר מקומית');await form.locator('[name=start]').fill(today+'T14:00');await form.getByRole('button',{name:'שמירת אירוע',exact:true}).click();await form.waitFor({state:'hidden'});await save(page)
  assert.equal((await saved(page)).events[0].projectId,'qa-project');await page.getByText(/האירוע נשמר בפרויקט. Google Calendar לא עודכן/).waitFor()
 },{query:'?qaEventCreate=error'})
 await scenario('viewers can read Google events but cannot create events or change project links',async page=>{
  assert.equal(await page.getByRole('button',{name:'שיוך לפרויקט',exact:true}).count(),0);assert.equal(await page.getByRole('button',{name:'אירוע חדש',exact:true}).count(),0)
 },{query:'?qaRole=viewer',route:'calendar',items:{'qa-calendar-provider':[{id:'private',summary:'אירוע פרטי',start,editable:false}]}})
}finally{await browser.close();await server.close();await writeFile('artifacts/audit/project-communication-browser.json',JSON.stringify(results,null,2))}
console.log(`${results.filter(result=>result.passed).length}/${results.length} project communication browser scenarios passed`)
if(results.some(result=>!result.passed))process.exitCode=1
