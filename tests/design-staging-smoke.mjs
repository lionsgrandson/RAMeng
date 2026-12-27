import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {join,resolve} from 'node:path'
const production='https://rameng-crm.rameng-crm-worker.workers.dev'
const base='https://rameng-crm-audit-preview.rameng-crm-worker.workers.dev'
await mkdir('artifacts/design-staging',{recursive:true})
const fingerprint=async()=>{const response=await fetch(production,{headers:{'cache-control':'no-cache'}});assert.equal(response.status,200);return createHash('sha256').update(await response.text()).digest('hex')}
if(process.argv.includes('--before')) {
 await writeFile('artifacts/design-staging/production-before.json',JSON.stringify({sha256:await fingerprint()}));console.log('Production baseline recorded; no mutation');process.exit(0)
}
const require=createRequire(join(resolve(process.env.RAMENG_TEST_BROWSER_RUNTIME),'package.json'))
const {chromium}=require('playwright')
const browser=await chromium.launch({headless:true});const checks=[]
try {
 const html=await (await fetch(base)).text()
 assert.equal(html,await readFile('artifacts/audit/preview/index.html','utf8'))
 for(const [,asset] of html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)) {
  const bytes=Buffer.from(await (await fetch(base+asset)).arrayBuffer())
  assert.deepEqual(bytes,await readFile('artifacts/audit/preview'+asset))
 }
 checks.push('External HTTPS HTML and initial assets match synthetic review build')
 for(const width of [390,1440]) {
  const context=await browser.newContext({viewport:{width,height:1000}})
  const forbidden=[],errors=[]
  await context.route('**/*',route=>{const url=new URL(route.request().url());if(url.origin!==base || url.pathname.startsWith('/api/')) {forbidden.push(url.origin+url.pathname);return route.abort()}return route.continue()})
  const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message))
  for(const route of ['overview','projects','tasks','inbox','calendar','files','reports']) {
   await page.goto(`${base}/?qaDesign=1#app?page=${route}`)
   await page.locator('.topbar').waitFor()
   assert.match(await page.locator('.preview-notice').innerText(),/סינתטיים/)
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,`${route} ${width} overflow`)
   if(route==='projects')assert.equal(await page.locator('.project-card').count(),30)
   await page.screenshot({path:`artifacts/design-staging/${route}-${width}.png`,fullPage:true})
  }
  if(width===390) {
   await page.locator('.mobile-menu').click()
   await page.waitForFunction(()=>{const box=document.querySelector('.sidebar').getBoundingClientRect();return box.x>=0 && box.right<=innerWidth+1})
  }
  const logo=page.locator('.sidebar .ram-logo-shell')
  await logo.waitFor({state:'visible'})
  const logoBox=await logo.boundingBox();assert.ok(logoBox.x>=0 && logoBox.x+logoBox.width<=width+1,'Logo entirely inside viewport')
  assert.equal(await logo.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(23, 50, 77)')
  assert.ok(await logo.locator('img').evaluate(img=>img.complete && img.naturalWidth>0))
  await page.screenshot({path:`artifacts/design-staging/logo-${width}.png`,fullPage:false})
  if(width===390)await page.locator('.sidebar-close').click()
  await page.goto(`${base}/?qaDesign=1#app?page=projects`)
  await page.locator('.project-card').first().click()
  await page.locator('.project-title h1').waitFor()
  await page.locator('.project-next-work>button').first().click()
  if(width===390) {
   const status=page.getByLabel('סטטוס המשימה שנבחרה',{exact:true})
   await status.waitFor();await status.selectOption('בטיפול');assert.equal(await status.inputValue(),'בטיפול')
   await page.locator('.task-mobile-focus').scrollIntoViewIfNeeded()
  } else await page.locator('.focused-task-row').waitFor()
  await page.screenshot({path:`artifacts/design-staging/task-action-${width}.png`,fullPage:false})
  assert.deepEqual(forbidden,[],'No attempted external/provider/API requests')
  assert.deepEqual(errors,[],'No runtime errors')
  checks.push(`HTTPS routes, QA banner, 30 projects, logo, task action, no overflow/provider calls at ${width}px`)
  await context.close()
 }
 const before=JSON.parse(await readFile('artifacts/design-staging/production-before.json','utf8'))
 assert.equal(await fingerprint(),before.sha256,'Production HTML unchanged')
 checks.push('Production HTML fingerprint unchanged')
 await writeFile('artifacts/design-staging/results.json',JSON.stringify({url:base,checks},null,2))
 console.log(checks.join('\n'))
} finally {await browser.close()}
