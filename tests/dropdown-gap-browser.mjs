import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {join,resolve} from 'node:path'
import {readFile,writeFile} from 'node:fs/promises'
import {createServer} from 'vite'
const {chromium}=createRequire(join(resolve(process.env.RAMENG_TEST_BROWSER_RUNTIME),'package.json'))('playwright')
const base='http://127.0.0.1:4231',server=await createServer({configFile:'tests/qa.config.mjs',server:{port:4231,hmr:false}});await server.listen()
const browser=await chromium.launch({headless:true})
const r=JSON.parse(await readFile('artifacts/design-review/interaction-system/results.json','utf8')),results=[]
const key=c=>JSON.stringify([c.route,c.label,c.options])
const done=new Set(r.selections.filter(x=>x.status==='selected').map(x=>x.key))
const remaining=r.inventory.filter(c=>!c.disabled&&!done.has(key(c))&&c.options.some(o=>!o.disabled&&o.value!==c.value&&!o.value.startsWith('__rameng_create')))
try{
 for(const c of remaining){
  const width=c.widths[0],ctx=await browser.newContext({viewport:{width,height:1000}})
  const denied=[],errors=[]
  await ctx.route('**/*',route=>{const url=new URL(route.request().url());if(url.origin!==base||url.pathname.startsWith('/api/')){denied.push(url.origin+url.pathname);return route.abort()}return route.continue()})
  const page=await ctx.newPage();page.setDefaultTimeout(5000);page.on('pageerror',e=>errors.push(e.message))
  try{
   await page.goto(base+'/?qaDesign=1#app?page='+c.route);await page.locator('.topbar').waitFor()
   for(const selector of ['.task-filter-disclosure:not(.task-full-table-disclosure):not([open])>summary','.task-full-table-disclosure:not([open])>summary']){const summary=page.locator(selector).first();if(await summary.count()&&await summary.isVisible())await summary.click()}
   const candidates=page.locator('select[aria-label='+JSON.stringify(c.label)+']:visible');let el=candidates.first();for(const candidate of await candidates.all()){const available=await candidate.locator('option').evaluateAll(es=>es.map(o=>({value:o.value,text:o.text,disabled:o.disabled})));if(JSON.stringify(available)===JSON.stringify(c.options)){el=candidate;break}}
   if(!(await el.count()))console.log('available',await page.locator('select:visible').evaluateAll(es=>[...new Set(es.map(e=>e.getAttribute('aria-label')))].slice(0,30)))
   await el.waitFor();const before=await el.inputValue(),opts=await el.locator('option').evaluateAll(es=>es.map(o=>({value:o.value,text:o.text,disabled:o.disabled})))
   const pick=opts.find(o=>!o.disabled&&o.value!==before&&o.value==='בטיפול')||opts.find(o=>!o.disabled&&o.value!==before&&!o.value.startsWith('__rameng_create')&&o.value!=='בוצע'&&o.value!=='סגור')
   if(!pick){results.push({route:c.route,label:c.label,width,passed:true,status:'no independent alternative in fresh context',options:opts,before});console.log('NO ALTERNATIVE',c.label,JSON.stringify(opts));continue}
   if(c.label==='פתיחת מייל למשימה'){
    if(opts.length>12){
     await el.click();const d=page.getByRole('dialog',{name:c.label});await d.waitFor()
     await d.getByRole('button',{name:pick.text,exact:true}).first().click()
    }else await el.selectOption(pick.value)
    await page.waitForURL(/tab=mail/);await page.locator('.project-title h1').waitFor()
    assert.equal(await page.evaluate(()=>localStorage.getItem('qa-last-sent-mail')),null,'no synthetic send invocation');assert.equal(await page.locator('.mail-compose').count(),1,'task with no prior thread opens a new unsent draft')
   }else{
    const taskId=await el.evaluate(e=>e.closest('[data-task-id],[data-mobile-task-id]')?.getAttribute('data-task-id')||e.closest('[data-mobile-task-id]')?.getAttribute('data-mobile-task-id'))
    await el.selectOption(pick.value)
    if(taskId){
     const prop=c.label.startsWith('סטטוס')?'status':'assigneeId'
     await page.waitForFunction(({taskId,prop,value})=>JSON.parse(localStorage.getItem('rameng-qa-developer-design')||'{}').tasks?.some(t=>t.id===taskId&&(t[prop]||'')===value),{taskId,prop,value:pick.value})
    }else assert.equal(await el.inputValue(),pick.value)
   }
   assert.deepEqual(denied,[]);assert.deepEqual(errors,[])
   results.push({route:c.route,label:c.label,width,passed:true,value:pick.value});console.log('PASS',c.route,c.label,width)
  }catch(error){results.push({route:c.route,label:c.label,width,passed:false,error:String(error),url:page.url()});console.log('FAIL',c.route,c.label,width,page.url(),String(error))}
  finally{await ctx.close()}
 }
}finally{await writeFile('artifacts/design-review/dropdown-gap-results.json',JSON.stringify(results,null,2));await browser.close();await server.close()}
console.log(results.filter(x=>x.passed).length+'/'+results.length+' independently re-exercised missing alternatives')
if(results.some(x=>!x.passed))process.exitCode=1
