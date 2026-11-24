// Restore drill against the disposable local Docker instance, never a hosted URL.
import {createRequire} from 'node:module'
import {join,resolve} from 'node:path'
import {readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
const directory=process.env.RAMENG_RECOVERY_DIRECTORY
const runtime=process.env.RAMENG_TEST_BROWSER_RUNTIME
if(!directory||!runtime)throw new Error('Set private recovery directory and local test runtime')
const {Client}=createRequire(join(resolve(runtime),'package.json'))('pg')
const settings={host:'127.0.0.1',port:55439,user:'postgres',password:'disposable-local-test',database:'postgres'}
const bootstrap=new Client(settings);await bootstrap.connect();const database=`rameng_recovery_${Date.now()}`;await bootstrap.query(`create database ${database}`);await bootstrap.end()
const client=new Client({...settings,database});await client.connect()
try{
  const plan=JSON.parse(await readFile(join(directory,'recovery-plan.json'),'utf8'))
  await client.query(await readFile('tests/db-bootstrap.sql','utf8'))
  await client.query(await readFile(join(directory,'schema-all.sql'),'utf8'))
  for(const user of plan.users)await client.query('insert into auth.users(id,email) values($1,$2)',[user.id,user.email])
  await client.query(await readFile(join(directory,'restore-workspace.sql'),'utf8'))
  const result=(await client.query('select data from public.workspace_state where org_id=$1',[plan.orgId])).rows[0].data
  assert.deepEqual(result,plan.workspace)
  await client.query('set role authenticated')
  for(const member of plan.memberships){
    await client.query("select set_config('request.jwt.claim.sub',$1,false)",[member.user_id])
    const view=(await client.query('select * from public.get_workspace_state($1)',[plan.orgId])).rows[0]
    assert.ok(view)
    if(member.role==='external')assert.equal(view.data.contacts,undefined)
  }
  console.log('PASS atomic schema bundle and newest cached workspace restore with exact JSON equality')
  console.log(`PASS ${plan.users.length} recovered identity projections; external access remains restricted`)
}finally{await client.end()}
