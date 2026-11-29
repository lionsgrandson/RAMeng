// Disposable local Docker PostgreSQL only. Never accepts a hosted database URL.
import { createRequire } from 'node:module'
import { resolve,join } from 'node:path'
import { readFile,readdir } from 'node:fs/promises'
import { runConcurrencyChecks } from './rpc-concurrency.mjs'
const runtime=process.env.RAMENG_TEST_BROWSER_RUNTIME
if(!runtime)throw new Error('Set RAMENG_TEST_BROWSER_RUNTIME to the QA dependency installation')
const {Client}=createRequire(join(resolve(runtime),'package.json'))('pg')
const settings={host:'127.0.0.1',port:55439,user:'postgres',password:'disposable-local-test',database:'postgres'}
const bootstrap=new Client(settings);await bootstrap.connect();const database=`rameng_feedback_${Date.now()}`;await bootstrap.query(`create database ${database}`);await bootstrap.end();settings.database=database
const client=new Client(settings)
await client.connect()
try{
  for(const file of ['tests/db-bootstrap.sql','supabase/setup.sql',...(await readdir('supabase/migrations')).filter(name=>name.endsWith('.sql')).sort().map(name=>`supabase/migrations/${name}`),'tests/project-workflows.sql','tests/final-qa-workflows.sql','tests/document-layouts.sql','tests/business-options.sql','tests/feedback-workflows.sql']){
    const sql=(await readFile(file,'utf8')).replace(/^\\echo.*$/gm,'')
    try{await client.query(sql);console.log(`PASS ${file}`)}catch(error){console.error(`FAIL ${file}: ${error.message}`);throw error}
  }
  for(const file of ['tests/platform-rls-bootstrap.sql','supabase/migrations/20261020021737_restrict_rls_event_trigger_execution.sql','tests/platform-rls-assertions.sql']){await client.query(await readFile(file,'utf8'));console.log(`PASS ${file}`)}
  await runConcurrencyChecks({getPgClient:()=>new Client(settings)})
}finally{await client.end()}
