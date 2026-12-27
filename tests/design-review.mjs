// Screen-only design acceptance against isolated fixtures; no provider writes.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdir, writeFile } from 'node:fs/promises'
import { createServer } from 'vite'
import { resolve, join } from 'node:path'
const runtime = process.env.RAMENG_TEST_BROWSER_RUNTIME
if (!runtime) throw new Error('Set RAMENG_TEST_BROWSER_RUNTIME to a local Playwright installation')
const require = createRequire(join(resolve(runtime), 'package.json'))
const { chromium } = require('playwright')
const server = await createServer({ configFile:'tests/qa.config.mjs', server:{port:4220} })
await server.listen()
const browser = await chromium.launch({headless:true})
await mkdir('artifacts/design-review',{recursive:true})
const results=[]
try {
  for (const width of [360,390,430,768,1440]) {
    const context=await browser.newContext({viewport:{width,height:1000}})
    await context.route('**/*',route=>new URL(route.request().url()).origin==='http://127.0.0.1:4220'?route.continue():route.abort())
    const page=await context.newPage()
    const errors=[]; page.on('pageerror',error=>errors.push(error.message))
    for (const route of ['overview','projects','tasks','mail','calendar','files','reports']) {
      await page.goto(`http://127.0.0.1:4220/?qaTasks=12#app?page=${route}`)
      await page.locator('.topbar').waitFor()
      await page.screenshot({path:`artifacts/design-review/${route}-${width}.png`,fullPage:true})
      const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1)
      assert.equal(overflow,false,`${route} ${width}: document overflow`)
      if(route==='projects') {
        const first=page.locator('.project-card').first()
        if(await first.count()) {
          await first.click()
          await page.screenshot({path:`artifacts/design-review/project-detail-${width}.png`,fullPage:true})
          assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,`project detail ${width}`)
        }
      }
      results.push({route,width,passed:true})
    }
    assert.deepEqual(errors,[],`runtime errors at ${width}`)
    await context.close()
  }
  await writeFile('artifacts/design-review/results.json',JSON.stringify(results,null,2))
  console.log(`${results.length} responsive screen checks passed`)
} finally { await browser.close(); await server.close() }
