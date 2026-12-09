import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {resolve,join} from 'node:path'
import {createServer} from 'vite'
const {chromium} = createRequire(join(resolve(process.env.RAMENG_TEST_BROWSER_RUNTIME || 'artifacts/qa-runtime'),'package.json'))('playwright')
const server = await createServer({configFile:'vite.config.ts',server:{host:'127.0.0.1',port:4187,strictPort:true}})
await server.listen()
const browser = await chromium.launch({headless:true,...(process.env.RAMENG_TEST_CHROMIUM?{executablePath:process.env.RAMENG_TEST_CHROMIUM}:{})})
const interval = 2*60*60*1000
try {
  for (const mode of ['mailbox','task','unread','prefetch']) {
    const context = await browser.newContext()
    let reads = 0, reconnect = false
    await context.route('**/*', async route => {
      const url = new URL(route.request().url())
      if (url.pathname.startsWith('/api/')) {
        if (url.pathname.includes('/gmail/')) reads++
        if (reconnect && url.pathname.includes('/gmail/')) return route.fulfill({status:409,json:{error:'Reconnect Google',category:'reconnect_required'}})
        const body = url.pathname.endsWith('/status') ? {google:{connected:true,email:'qa@example.test'}} : url.pathname.endsWith('/changes') ? {historyId:'123',changed:true,reset:false}
          : url.pathname.endsWith('/unread') ? {unreadCount:8}
          : url.pathname.endsWith('/inbox') ? {messages:[],historyId:'123',unreadCount:8,nextPageToken:''}
          : url.pathname.includes('/thread') ? {messages:[]}
          : {links:{}}
        return route.fulfill({json:body})
      }
      if (url.origin !== 'http://127.0.0.1:4187') return route.abort()
      return route.continue()
    })
    const page = await context.newPage()
    await page.clock.install()
    await page.goto(`http://127.0.0.1:4187/tests/fixtures/mail-refresh.html?mode=${mode}`)
    const refresh = page.getByRole('button',{name:mode === 'task'?'רענון התכתבות':'רענון',exact:true})
    if (mode === 'unread') await page.locator('output').filter({hasText:'8:false'}).waitFor()
    else await refresh.waitFor({state:'visible'})
    await page.waitForFunction(() => !document.querySelector('button.secondary')?.disabled)
    if(mode==='mailbox' || mode==='prefetch')await page.getByText(/סנכרון אחרון:/).waitFor()
    const initial = reads
    assert.ok(initial > 0,`${mode}: initial load`)
    if(mode==='prefetch'){
      await page.clock.runFor(interval*2+1000)
      assert.equal(reads,initial,'prefetched hidden mailbox does not poll Gmail')
      await page.getByRole('button',{name:'Show inbox'}).click()
      await assertEventually(()=>reads>initial,'entering an overdue mailbox revalidates')
      await page.waitForFunction(()=>!document.querySelector('button.secondary')?.disabled)
      console.log('PASS prefetch: one startup read, no hidden polling, overdue entry revalidates')
      await context.close();continue
    }
    await page.clock.runFor(interval-1000)
    await page.evaluate(() => {window.dispatchEvent(new Event('focus'));window.dispatchEvent(new Event('online'));document.dispatchEvent(new Event('visibilitychange'))})
    assert.equal(reads,initial,`${mode}: no automatic reads before two hours, including focus/online/visibility`)
    await page.clock.runFor(2000)
    await page.waitForFunction(() => !document.querySelector('button.secondary')?.disabled)
    // Wait for the asynchronous API chain after the virtual timer fires.
    if (mode === 'unread') await page.locator('output').filter({hasText:'8:false'}).waitFor()
    await assertEventually(() => reads > initial,`${mode}: automatic two-hour refresh`)
    if (mode !== 'unread') {
      await page.clock.runFor(interval/2)
      const beforeManual = reads
      await refresh.click()
      await assertEventually(() => reads > beforeManual,`${mode}: manual refresh bypasses cadence`)
      await page.waitForFunction(() => !document.querySelector('button.secondary')?.disabled)
      const afterManual = reads
      await page.clock.runFor(interval/2+1000)
      assert.equal(reads,afterManual,`${mode}: manual refresh resets the automatic deadline`)
    } else {
      reconnect = true
      await page.clock.runFor(interval+1000)
      await page.locator('output').filter({hasText:'8:true'}).waitFor()
      const stopped = reads
      await page.clock.runFor(interval*2)
      assert.equal(reads,stopped,'reconnection required stops automatic polling')
      reconnect = false
      await page.evaluate(() => window.dispatchEvent(new Event('rameng-google-synced')))
      await page.locator('output').filter({hasText:'8:false'}).waitFor()
    }
    await page.getByRole('button',{name:'Toggle view'}).click()
    const unmounted = reads
    await page.clock.runFor(interval*2)
    await page.evaluate(() => window.dispatchEvent(new Event('rameng-google-synced')))
    assert.equal(reads,unmounted,`${mode}: timers and listeners removed on unmount`)
    console.log(`PASS ${mode}: initial load, two-hour cadence, explicit refresh/reconnect, cleanup`)
    await context.close()
  }
} finally {await browser.close();await server.close()}

async function assertEventually(check,message) {
  for (let attempt=0;attempt<50;attempt++) {
    if (check()) return
    await new Promise(resolve => setTimeout(resolve,20))
  }
  assert.ok(check(),message)
}
