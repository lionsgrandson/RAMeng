import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {resolve,join} from 'node:path'
import {createServer} from 'vite'
const {chromium}=createRequire(join(resolve(process.env.RAMENG_TEST_BROWSER_RUNTIME || 'artifacts/qa-runtime'),'package.json'))('playwright')
const server=await createServer({configFile:'vite.config.ts',server:{host:'127.0.0.1',port:4189,strictPort:true}});await server.listen()
const browser=await chromium.launch({headless:true,...(process.env.RAMENG_TEST_CHROMIUM?{executablePath:process.env.RAMENG_TEST_CHROMIUM}:{})})
try{
 const context=await browser.newContext();let syncs=0,mailReads=0
 await context.route('**/*',route=>{
  const url=new URL(route.request().url())
  if(url.pathname==='/api/integrations/status')return route.fulfill({json:{google:{connected:true}}})
  if(url.pathname==='/api/google/calendar/tasks/sync'){syncs++;return route.fulfill({json:{synced:true,updated:1,created:0,deleted:0,failed:0}})}
  if(url.pathname.includes('/gmail/')){mailReads++;return route.fulfill({json:url.pathname.endsWith('/changes')?{historyId:'123',changed:true}:{unreadCount:8}})}
  return url.origin==='http://127.0.0.1:4189'?route.continue():route.abort()
 })
 const page=await context.newPage();await page.clock.install();await page.goto('http://127.0.0.1:4189/tests/fixtures/mail-refresh.html?mode=calendar')
 await page.locator('output').filter({hasText:'8:false'}).waitFor();const initialReads=mailReads
 const first=page.waitForResponse(response=>response.url().endsWith('/api/google/calendar/tasks/sync'));await page.clock.runFor(1100);await first;assert.equal(syncs,1)
 const second=page.waitForResponse(response=>response.url().endsWith('/api/google/calendar/tasks/sync'));await page.getByRole('button',{name:'Change deadline time'}).click();await page.clock.runFor(1100);await second;assert.equal(syncs,2)
 const third=page.waitForResponse(response=>response.url().endsWith('/api/google/calendar/tasks/sync'));await page.getByRole('button',{name:'Change timezone'}).click();await page.clock.runFor(1100);await third;assert.equal(syncs,3)
 assert.equal(mailReads,initialReads,'calendar changes must not force email refreshes')
 console.log('PASS time-only and organization-timezone changes sync to Calendar without forcing Gmail reads')
 await page.getByRole('button',{name:'Refresh calendar',exact:true}).click();assert.equal(mailReads,initialReads)
 await page.clock.fastForward(24*60*60*1000-60000)
 const explicitRefresh=page.waitForRequest(request=>request.url().includes('/gmail/unread'))
 await page.getByRole('button',{name:'Refresh Gmail',exact:true}).click();await explicitRefresh
 await page.locator('output').filter({hasText:'8:false'}).waitFor();const beforeDaily=mailReads
 await page.clock.runFor(61000);assert.equal(mailReads,beforeDaily,'daily Drive/Calendar updates must not bypass the Gmail due time')
 console.log('PASS calendar actions and daily Drive notifications preserve the two-hour/manual Gmail cadence')
 await context.close()
}finally{await browser.close();await server.close()}
