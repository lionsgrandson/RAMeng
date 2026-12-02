// Security override compatibility: exercise the archive API Capacitor uses.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdir,writeFile,readFile,mkdtemp} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {execFileSync} from 'node:child_process'
const require=createRequire(resolve('node_modules/@capacitor/cli/package.json'))
const tar=require('tar')
const root=await mkdtemp(resolve('artifacts/tooling-compat-'))
await mkdir(join(root,'source'));await mkdir(join(root,'extracted'))
await writeFile(join(root,'source','שלום.txt'),'RAMENG archive compatibility בדיקה')
await tar.create({cwd:join(root,'source'),file:join(root,'qa.tgz'),gzip:true},['שלום.txt'])
await tar.extract({cwd:join(root,'extracted'),file:join(root,'qa.tgz')})
assert.equal(await readFile(join(root,'extracted','שלום.txt'),'utf8'),'RAMENG archive compatibility בדיקה')
const listing=[];await tar.list({file:join(root,'qa.tgz'),onentry:entry=>listing.push(entry.path)})
assert.deepEqual(listing,['שלום.txt'])
execFileSync(process.execPath,[resolve('node_modules/@capacitor/cli/bin/capacitor'),'--version'],{stdio:'pipe',windowsHide:true})
console.log('PASS patched tar create/extract/list roundtrip with Hebrew filename and Capacitor CLI startup')
