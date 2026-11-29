import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
const load = (path, imports={}, globals={}) => {
  const exports={}
  runInNewContext(ts.transpileModule(readFileSync(new URL(path,import.meta.url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText,{exports,require:name=>{assert.ok(name in imports,name);return imports[name]},...globals})
  return exports
}
const storage=load('../src/lib/storageErrors.ts')
const {planProjectContactImport}=load('../src/lib/imports.ts',{'./contactCategories':{normalizeContactCategories:c=>c}})
const contact=(id,name,email,extra={})=>({id,name,email,status:'פעיל',tags:[],createdAt:'2026-01-01',...extra})
test('original contact import reuses identities, fills only blanks, creates and reuses sites, and leaves unassigned contacts alone',()=>{
  const existing=[contact('c','אדם','person@example.test',{role:'תפקיד קיים',notes:'להשאיר'})]
  const projects=[{id:'p',name:'ויתקין 12',address:'ויתקין 12, תל־אביב–יפו',clientIds:[]}]
  const incoming=[contact('new','אדם','person@example.test',{role:'תפקיד מהקובץ',companyType:'יועץ',projectReferences:'ויתקין 12 תל אביב;אמסטרדם 7 ת"א'}),contact('other','שני','two@example.test',{projectReferences:'אמסטרדם 7 תל אביב'}),contact('unlinked','שלישי','three@example.test')]
  const options={createMissingProjects:true,projectId:()=> 'created',now:'2026-11-29'}
  const result=planProjectContactImport(existing,projects,incoming,options)
  assert.equal(result.added,2);assert.equal(result.createdProjects,1);assert.equal(result.associations,3)
  assert.equal(result.contacts[0].id,'c');assert.equal(result.contacts[0].role,'תפקיד קיים');assert.equal(result.contacts[0].notes,'להשאיר');assert.equal(result.contacts[0].companyType,'יועץ')
  assert.equal(result.projects[0].contactIds[0],'c');assert.equal(result.projects[1].contactIds.length,2)
  assert.equal(result.projects.some(p=>p.contactIds.includes('unlinked')),false)
  const repeated=planProjectContactImport(result.contacts,result.projects,incoming,options)
  for(const key of ['added','updated','createdProjects','associations'])assert.equal(repeated[key],0,key)
  assert.equal(existing[0].companyType,undefined);assert.equal(projects[0].contactIds,undefined)
})
test('shared office email does not collapse separate people; existing professional capacities remain distinct',()=>{
  const existing=[contact('a','אדם','office@example.test',{companyType:'חשמל'}),contact('b','אדם','office@example.test',{companyType:'מיזוג'})]
  const incoming=[contact('new-a','אדם','office@example.test',{companyType:'מיזוג',projectReferences:'אתר'}),contact('new-c','אחר','office@example.test',{projectReferences:'אתר'})]
  const result=planProjectContactImport(existing,[{id:'p',name:'אתר',clientIds:[]}],incoming)
  assert.equal(result.matched,1);assert.equal(result.added,1);assert.equal(result.contacts.length,3)
  assert.deepEqual([...result.projects[0].contactIds],['b','new-c'])
  const ambiguous=planProjectContactImport(existing,[],[contact('new','אדם','office@example.test',{projectReferences:'חדש'})],{createMissingProjects:true})
  assert.equal(ambiguous.issues.length,1);assert.equal(ambiguous.createdProjects,0)
})

class Reader {
  readAsDataURL(blob) {blob.arrayBuffer().then(buffer=>{this.result=`data:${blob.type};base64,${Buffer.from(buffer).toString('base64')}`;this.onload()}).catch(()=>this.onerror())}
}
const report={id:'r',title:'דוח',projectId:'p',sections:[{title:'סעיף',items:[{description:'ממצא',photos:[{storagePath:'missing',caption:'<חסרה>'},{url:'https://example.test/photo',caption:'קיימת'}]}]}]}
const workspace={projects:[{id:'p',name:'פרויקט'}],settings:{organizationName:'ארגון'}}
function attachment(sign,fetcher){return load('../src/lib/googleFiles.ts',{'./api':{integrationsApi:{}},'./backend':{refreshSignedUrl:sign},'./storageErrors':storage},{Blob,FileReader:Reader,fetch:fetcher}).reportAttachment}
test('automatic report sync preserves available photos and an escaped missing-photo note without mutating source records',async()=>{
  const source=JSON.stringify(report)
  const make=attachment(async()=>{throw new storage.MissingStorageFileError()},async()=>new Response(new Blob(['image'],{type:'image/png'})))
  const file=await make(report,workspace,{missingPhotos:'placeholder'})
  const html=Buffer.from(file.data,'base64').toString()
  assert.match(html,/תמונת המקור חסרה/);assert.match(html,/&lt;חסרה&gt;/);assert.match(html,/data:image\/png;base64/)
  assert.equal(JSON.stringify(report),source)
  await assert.rejects(make(report,workspace),error=>error instanceof storage.MissingStorageFileError)
})
test('missing-file fallback is limited to missing objects, never permission, expired auth or temporary storage failures',async()=>{
  for(const error of [new Error('Forbidden'),new Error('Expired JWT'),new Error('Failed to fetch'),{code:'InternalError',message:'unavailable'}]) {
    assert.equal(storage.isMissingStorageFile(error),false)
    await assert.rejects(attachment(async()=>{throw error},fetch)(report,workspace,{missingPhotos:'placeholder'}))
  }
  assert.equal(storage.isMissingStorageFile({code:'NoSuchKey',message:'Object not found'}),true)
  const missing=structuredClone(report);missing.sections[0].items[0].photos=[{url:'https://example.test/404'}]
  assert.match(Buffer.from((await attachment(async()=>'',async()=>new Response('',{status:404}))(missing,workspace,{missingPhotos:'placeholder'})).data,'base64').toString(),/תמונת המקור חסרה/)
  await assert.rejects(attachment(async()=>'',async()=>new Response('',{status:403}))(missing,workspace,{missingPhotos:'placeholder'}),/טעינת תמונות/)
})
