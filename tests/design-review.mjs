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
      await page.goto(`http://127.0.0.1:4220/?qaDesign=1#app?page=${route}`)
      await page.locator('.topbar').waitFor()
      await page.screenshot({path:`artifacts/design-review/${route}-${width}.png`,fullPage:true})
      const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1)
      assert.equal(overflow,false,`${route} ${width}: document overflow`)
      if(route==='projects') {
        const advanced = page.locator('.project-advanced-filters')
        assert.equal(await advanced.getAttribute('open'),null)
        await advanced.locator('summary').focus()
        await page.keyboard.press('Enter')
        await page.getByLabel('חיפוש פרויקטים לפי שם לקוח').fill('לקוח')
        await advanced.locator('summary').click()
        assert.equal(await page.getByLabel('חיפוש פרויקטים לפי שם לקוח').inputValue(),'לקוח')
        await page.getByRole('button',{name:'ניקוי סינון',exact:true}).click()
        assert.equal(await page.getByLabel('חיפוש פרויקטים לפי שם לקוח').inputValue(),'')
        const first=page.locator('.project-card').first()
        if(await first.count()) {
          await first.click()
          await page.locator('.project-title h1').waitFor()
          if(width<601) {
            const next=page.locator('.project-next-work>button').first()
            assert.ok((await next.boundingBox()).y<850,'next task visible near top on mobile')
            assert.equal(await page.locator('.project-secondary-actions').getAttribute('open'),null)
            await page.locator('.project-secondary-actions>summary').click()
            await page.getByRole('button',{name:'מחיקת פרויקט',exact:true}).waitFor()
            await page.locator('.project-secondary-actions>summary').click()
            await page.getByLabel('מעבר בפרויקט',{exact:true}).selectOption('files')
            await page.getByLabel('מעבר בפרויקט',{exact:true}).selectOption('summary')
          }
          await page.screenshot({path:`artifacts/design-review/project-detail-${width}.png`,fullPage:true})
          assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,`project detail ${width}`)
          if(width<601) {
            await page.locator('.project-next-work>button').first().click()
            await page.getByRole('region',{name:'המשימה שנבחרה'}).waitFor()
            const status=page.getByLabel('סטטוס המשימה שנבחרה',{exact:true})
            await status.selectOption('בטיפול')
            assert.equal(await status.inputValue(),'בטיפול')
            await page.locator('.task-mobile-focus').scrollIntoViewIfNeeded()
            await page.screenshot({path:`artifacts/design-review/task-action-${width}.png`,fullPage:false})
          }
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
