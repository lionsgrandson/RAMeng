import {createRequire} from 'node:module'
import {join,resolve} from 'node:path'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
const require=createRequire(join(resolve(process.env.RAMENG_TEST_BROWSER_RUNTIME),'package.json'))
const {chromium}=require('playwright')
const source=await readFile('artifacts/design-a11y/node_modules/axe-core/axe.min.js','utf8')
const browser=await chromium.launch({headless:true});const results=[]
try {
 for(const width of [390,1440]) {
  const context=await browser.newContext({viewport:{width,height:1000}})
  await context.route('**/*',route=>new URL(route.request().url()).origin==='http://127.0.0.1:4225'?route.continue():route.abort())
  const page=await context.newPage()
  for(const route of ['overview','projects','project-detail','tasks']) {
   await page.goto(`http://127.0.0.1:4225/?qaDesign=1#app?page=${route==='project-detail'?'projects':route}`)
   await page.locator('.topbar').waitFor()
   if(route==='project-detail') { await page.locator('.project-card').first().click(); await page.locator('.project-title h1').waitFor() }
   await page.addScriptTag({content:source})
   const result=await page.evaluate(async()=>window.axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa']}}))
   results.push({route,width,violations:result.violations})
   console.log(JSON.stringify({route,width,violations:result.violations.map(v=>({id:v.id,impact:v.impact,count:v.nodes.length,example:v.nodes[0].target}))}))
  }
  await context.close()
 }
 await mkdir('artifacts/design-review',{recursive:true})
 await writeFile('artifacts/design-review/axe-results.json',JSON.stringify(results,null,2))
} finally {await browser.close()}
