import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFile,writeFile,readdir,mkdir} from 'node:fs/promises'
import {join,relative} from 'node:path'
const production='https://rameng-crm.rameng-crm-worker.workers.dev'
const staging='https://staging-rameng-crm.rameng-crm-worker.workers.dev'
const preview='https://rameng-crm-audit-preview.rameng-crm-worker.workers.dev'
const out='artifacts/design-review',built='artifacts/audit/preview'
await mkdir(out,{recursive:true})
const hash=b=>createHash('sha256').update(b).digest('hex')
const bytes=async url=>{const r=await fetch(url,{cache:'no-store',headers:{'cache-control':'no-cache'}});assert.equal(r.status,200,url);return Buffer.from(await r.arrayBuffer())}
async function fingerprint(){return Object.fromEntries(await Promise.all([['production',production],['staging',staging]].map(async([name,base])=>{let html=await bytes(base+'/'),version=await bytes(base+'/app-version.json');return [name,{html:hash(html),versionHash:hash(version),version:JSON.parse(version.toString()).version}]})))}
if(process.argv.includes('--before')){const before=await fingerprint();await writeFile(out+'/shared-fingerprint-before.json',JSON.stringify(before,null,2));console.log(JSON.stringify(before));process.exit(0)}
const before=JSON.parse(await readFile(out+'/shared-fingerprint-before.json','utf8')),after=await fingerprint()
assert.deepEqual(after,before,'Production or real staging fingerprint changed')
async function walk(dir){const entries=await readdir(dir,{withFileTypes:true}),results=[];for(const e of entries){const file=join(dir,e.name);if(e.isDirectory())results.push(...await walk(file));else results.push(file)}return results}
const verified=[]
for(const file of await walk(built)){const path=relative(built,file).replaceAll('\\','/');if(path==='_headers')continue;const local=await readFile(file),remote=await bytes(preview+'/'+path);assert.deepEqual(remote,local,path+' exact deployed bytes differ');verified.push({path,sha256:hash(local)})}
await writeFile(out+'/synthetic-release-verification.json',JSON.stringify({preview,before,after,assets:verified},null,2))
console.log('Production and real staging fingerprints unchanged; '+verified.length+' deployed assets byte-for-byte identical')
