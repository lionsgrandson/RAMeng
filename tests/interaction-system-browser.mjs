import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {join,resolve} from 'node:path'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {createServer} from 'vite'
const require=createRequire(join(resolve(process.env.RAMENG_TEST_BROWSER_RUNTIME),'package.json'))
const {chromium}=require('playwright')
const allowed='https://rameng-crm-audit-preview.rameng-crm-worker.workers.dev'
const base=process.env.RAMENG_QA_BASE_URL||'http://127.0.0.1:4230'
assert.ok([allowed,'http://127.0.0.1:4230'].includes(base),'synthetic only')
const server=base===allowed?null:await createServer({configFile:'tests/qa.config.mjs',server:{port:4230,hmr:false}})
await server?.listen()
const browser=await chromium.launch({headless:true})
const axe=await readFile('artifacts/design-a11y/node_modules/axe-core/axe.min.js','utf8')
const widths=process.env.QA_WIDTHS?process.env.QA_WIDTHS.split(',').map(Number):[320,360,390,430,768,1440],output='artifacts/design-review/interaction-system'
await mkdir(output,{recursive:true})
const checks=[], inventory=new Map(), selections=[]
const run=async(name,width,fn,height=850)=>{
 if(process.env.QA_CHECK && !name.includes(process.env.QA_CHECK))return
 if(process.env.QA_SKIP_INVENTORY==='true' && name==='dropdown-inventory')return
 const ctx=await browser.newContext({viewport:{width,height}})
 const unexpected=[],errors=[]
 await ctx.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin!==base||u.pathname.startsWith('/api/')){unexpected.push(u.origin+u.pathname);return r.abort()}return r.continue()})
 const page=await ctx.newPage();page.setDefaultTimeout(7500);page.on('pageerror',e=>errors.push(e.message))
 const go=async route=>{await page.goto(base+'/?qaDesign=1#app?page='+route);await page.locator('.topbar').waitFor();assert.equal(await page.locator('html').getAttribute('dir'),'rtl')}
 try{await fn(page,go);assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);checks.push({name,width,height,passed:true});console.log('PASS',name,width,height)}
 catch(error){checks.push({name,width,height,passed:false,error:String(error)});console.log('FAIL',name,width,height,String(error));await page.screenshot({path:output+'/'+name+'-'+width+'-FAIL.png'}).catch(()=>{})}
 finally{await ctx.close()}
}
const visibleButtons=async dialog=>{
 const x=await dialog.evaluate(e=>{const r=e.getBoundingClientRect();return {r:r.toJSON(),w:innerWidth,h:innerHeight}})
 assert.ok(x.r.top>=-1&&x.r.bottom<=x.h+1&&x.r.left>=-1&&x.r.right<=x.w+1,JSON.stringify(x))
 for(const b of await dialog.locator('button:not([disabled])').all()){
   if(!(await b.isVisible()))continue
   await b.scrollIntoViewIfNeeded()
   assert.ok(await b.evaluate(e=>{const r=e.getBoundingClientRect();return r.height>=32&&e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))}),'button clipped or obstructed: '+await b.innerText())
 }
}
const auditAxe=async (page,route,width)=>{
 await page.addScriptTag({content:axe})
 const result=await page.evaluate(()=>window.axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa']}}))
 assert.deepEqual(result.violations.map(v=>({id:v.id,targets:v.nodes.map(n=>n.target)})),[],route+' axe '+width)
}
try{
 for(const width of widths){
  if(width<=600)await run('task-menu',width,async(page,go)=>{
   await go('tasks');const button=page.locator('.mobile-task-card .action-menu-trigger').first();await button.scrollIntoViewIfNeeded();const r=await button.boundingBox();await page.evaluate(delta=>window.scrollBy(0,delta),r.y-190);await button.click()
   const dialog=page.getByRole('dialog');await dialog.waitFor();await visibleButtons(dialog)
   assert.ok(await dialog.getByRole('button',{name:'פרטי משימה ומייל'}).isVisible())
   await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});assert.equal(await button.getAttribute('aria-expanded'),'false')
   assert.ok(await button.evaluate(e=>e===document.activeElement),'focus not restored')
   assert.ok((await page.locator('.task-card-title').first().boundingBox()).height>=44)
   for(const e of await page.locator('.task-view-tabs button').all())assert.ok((await e.boundingBox()).height>=44)
  })
  if(width<=600)await run('advanced-task-table',width,async(page,go)=>{
   await go('tasks');const tableDisclosure=page.locator('.task-full-table-disclosure');await tableDisclosure.locator(':scope>summary').click()
   const full=page.getByRole('button',{name:'כל העמודות בטבלה',exact:true});if(await full.count()&&await full.isVisible())await full.click()
   const row=page.locator('tr[data-task-id]').first();await row.locator('.action-menu-trigger').click();const menu=page.getByRole('dialog',{name:'פעולות במשימה',exact:true});await menu.waitFor();await visibleButtons(menu)
   const child=menu.getByRole('button',{name:'תת-משימה',exact:true});await child.scrollIntoViewIfNeeded()
   assert.ok(await child.evaluate(el=>{const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))}),'sticky title covered table action')
   await child.click();const d=page.getByRole('dialog',{name:'תת-משימה חדשה'});await d.waitFor()
   await page.keyboard.press('Escape');await d.waitFor({state:'hidden'})
  })
  await run('dashboard-menu',width,async(page,go)=>{
   await go('overview');const b=page.getByRole('button',{name:'פעולות נוספות'});await b.click();const d=page.getByRole('dialog');await d.waitFor();await visibleButtons(d);await page.keyboard.press('Escape');await d.waitFor({state:'hidden'})
  },500)
  await run('project-menu',width,async(page,go)=>{
   await go('projects&project=qa-project');const b=page.getByRole('button',{name:'פעולות פרויקט'});await b.scrollIntoViewIfNeeded();const r=await b.boundingBox();await page.evaluate(delta=>window.scrollBy(0,delta),r.y-350);await b.click()
   const d=page.getByRole('dialog');await d.waitFor();await visibleButtons(d);await auditAxe(page,'project menu',width)
   const labels=await d.locator('.action-sheet-options button').allTextContents();assert.ok(labels.some(x=>x.includes('עריכת פרויקט')));assert.ok(labels.indexOf('מחיקת פרויקט')>0)
   await page.keyboard.press('Escape');await d.waitFor({state:'hidden'})
   await b.click();await d.getByRole('button',{name:'עריכת פרויקט'}).click();await page.getByRole('heading',{name:'פרטי הפרויקט'}).waitFor()
  },500)
  await run('contact-control',width,async(page,go)=>{
   await go('projects&project=qa-project&tab=contacts')
   const b=page.getByRole('button',{name:'פתיחת כרטיס לקוח בדיקה',exact:true}).first();await b.scrollIntoViewIfNeeded()
   const data=await b.evaluate(e=>{const r=e.getBoundingClientRect(),t=document.createRange();t.selectNodeContents(e);return {w:r.width,h:r.height,scroll:e.scrollWidth,client:e.clientWidth,text:t.getBoundingClientRect().width,hit:e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))}})
   assert.ok(data.w>=44&&data.h>=44&&data.scroll<=data.client+1&&data.hit,JSON.stringify(data));await b.click();await page.locator('.topbar').waitFor()
  })
  await run('bounded-heading',width,async(page,go)=>{
   await go('projects');await page.getByRole('button',{name:'פרויקט חדש',exact:true}).click()
   const d=page.getByRole('dialog'),title='בדיקתפרויקט'.repeat(24);await d.locator('[name=name]').fill(title);await d.locator('[name=address]').fill('רחוב בדיקה 10, חיפה');await d.getByRole('button',{name:'יצירת פרויקט',exact:true}).click()
   const h=page.locator('.bounded-heading-text');await h.waitFor();assert.equal(await h.innerText(),title)
   const short=await h.boundingBox();assert.ok(short.height<100,JSON.stringify(short));const reveal=page.locator('.bounded-heading button');await reveal.click();assert.equal(await reveal.getAttribute('aria-expanded'),'true');assert.ok((await h.boundingBox()).height>short.height);assert.equal(await h.innerText(),title);await reveal.click()
  })
  await run('bounded-calendar',width,async(page,go)=>{
   await go('calendar');const sel=page.locator('.calendar-filter-panel').getByLabel('פרויקט',{exact:true});await sel.focus();await page.keyboard.press('ArrowDown');const d=page.getByRole('dialog');await d.waitFor()
   const opt=d.locator('.bounded-choice-options button:not([disabled])').filter({hasText:'מגדלי הכרמל'}).first();await opt.scrollIntoViewIfNeeded();const label=await opt.innerText();assert.ok(await opt.evaluate(e=>e.scrollWidth<=e.clientWidth+1),'clipped option')
   await opt.click();await d.waitFor({state:'hidden'});assert.equal(await sel.locator('option:checked').innerText(),label);assert.ok(await sel.evaluate(e=>e===document.activeElement),'picker focus not restored');await sel.click();await d.waitFor();await auditAxe(page,'picker',width);await page.keyboard.press('Escape');await d.waitFor({state:'hidden'})
  })
  await run('report-filters',width,async(page,go)=>{
   await go('reports');const disclosure=page.locator('.ui-list-filters');assert.equal(await disclosure.getAttribute('open'),width>600?'':null)
   if(width<601){const report=page.locator('.linked-report-row').first();assert.ok((await report.boundingBox()).y<800,'first report too far below fold');await disclosure.locator('summary').click()}
   if(width>=768){const layout=await disclosure.evaluate(e=>{const parent=e.parentElement.getBoundingClientRect(),r=e.getBoundingClientRect();const controls=[...e.querySelectorAll('.ui-filter-grid>label')].map(x=>x.getBoundingClientRect());return {width:r.width,parent:parent.width,columns:new Set(controls.map(x=>Math.round(x.x))).size}});assert.ok(layout.width>=layout.parent*.8&&layout.columns>=3,'report filters crunched into one grid cell '+JSON.stringify(layout))}
   await disclosure.getByLabel('מצב',{exact:true}).selectOption('פתוחים');assert.equal(await disclosure.getByLabel('מצב',{exact:true}).inputValue(),'פתוחים')
   await disclosure.locator('summary').click();await disclosure.locator('summary').click();assert.equal(await disclosure.getByLabel('מצב',{exact:true}).inputValue(),'פתוחים')
  },1000)
  await run('customer-keyboard',width,async(page,go)=>{
   await go('clients');await page.getByRole('button',{name:'לקוח חדש',exact:true}).click();const d=page.getByRole('dialog');await d.waitFor()
   const button=d.getByRole('button',{name:'שמירה',exact:true});await button.focus();await button.scrollIntoViewIfNeeded()
   const b=await button.boundingBox();assert.ok(b.y>=0&&b.y+b.height<=400,JSON.stringify(b))
   const opt=d.locator('.ui-form-section');assert.equal(await opt.getAttribute('open'),null);await opt.locator('summary').click();await d.locator('[name=notes]').fill('synthetic note');await opt.locator('summary').click();await opt.locator('summary').click();assert.equal(await d.locator('[name=notes]').inputValue(),'synthetic note');await page.keyboard.press('Escape');await d.waitFor({state:'hidden'})
  },400)
  await run('a11y',width,async(page,go)=>{
   for(const route of ['overview','projects','tasks','calendar','files','reports','clients','projects&project=qa-project&tab=contacts']){
    await go(route);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'document overflow '+route);try{await auditAxe(page,route,width)}catch(error){checks.push({name:'axe-'+route,width,height:1000,passed:false,error:String(error)});console.log('FAIL axe',route,width,String(error).slice(0,1000))}
   }
  },1000)
  await run('dropdown-inventory',width,async(page,go)=>{
   const routes=['overview','projects','tasks','clients','calendar','files','reports','team','imports','settings','projects&project=qa-project&tab=summary','projects&project=qa-project&tab=tasks','projects&project=qa-project&tab=contacts','projects&project=qa-project&tab=calendar','projects&project=qa-project&tab=files','projects&project=qa-project&tab=reports']
   for(const route of routes){
    await go(route)
    for(const selector of ['.ui-list-filters:not([open])>summary','.project-advanced-filters:not([open])>summary','.task-filter-disclosure:not(.task-full-table-disclosure):not([open])>summary','.task-full-table-disclosure:not([open])>summary']){const summary=page.locator(selector).first();if(await summary.count()&&await summary.isVisible())await summary.click({timeout:1500})}
    const controls=await page.locator('select:visible').evaluateAll(es=>es.map(e=>({label:e.getAttribute('aria-label')||e.name||e.closest('label')?.innerText?.split('\n')[0]||'',disabled:e.disabled,options:[...e.options].map(o=>({value:o.value,text:o.text,disabled:o.disabled})),value:e.value})))
    for(const c of controls){const key=JSON.stringify([route,c.label,c.options]);if(!inventory.has(key))inventory.set(key,{...c,route,widths:[]});inventory.get(key).widths.push(width)}
    // Use only existing options, never call create or provider actions. One independent representative per unique control signature per width.
    const seen=new Set()
    for(const [index,c] of controls.entries()){
     const key=JSON.stringify([route,c.label,c.options]);if(seen.has(key)||c.disabled)continue;seen.add(key);if(selections.some(row=>row.key===key&&row.status==='selected'))continue
     const option=c.options.find(o=>!o.disabled&&o.value!==c.value&&!o.value.startsWith('__rameng_create'))
     if(!option){selections.push({key,width,route,label:c.label,status:'no alternative'});continue}
     const matches=page.locator('select:visible')
     const el=matches.nth(index)
     try{if(!(await el.count())||!(await el.isEnabled({timeout:300}))||!(await el.locator('option').evaluateAll((es,value)=>es.some(e=>e.value===value),option.value))){selections.push({key,width,route,label:c.label,status:'changed state; not exercised'});continue}
      await el.selectOption(option.value,{timeout:800})
      const selected=await el.inputValue({timeout:800}).catch(()=>null)
      selections.push({key,width,route,label:c.label,status:selected===option.value?'selected':'changed state; value not readable',value:option.value})
     }catch(error){selections.push({key,width,route,label:c.label,status:'not exercised',error:String(error).slice(0,180)})}
    }
    console.log('inventory route',width,route,controls.length)
   }
  },1000)
 }
}finally{
 await writeFile(output+'/results.json',JSON.stringify({checks,inventory:[...inventory.values()],selections},null,2))
 await browser.close();await server?.close()
}
const failed=checks.filter(x=>!x.passed);console.log(checks.length-failed.length+'/'+checks.length+' checks; '+inventory.size+' unique runtime control signatures; '+selections.filter(x=>x.status==='selected').length+'/'+selections.length+' selection observations')
if(failed.length)process.exitCode=1
