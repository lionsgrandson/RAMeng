import {readFile} from 'node:fs/promises'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {join,isAbsolute,resolve,sep} from 'node:path'
import {createClient} from '@supabase/supabase-js'

export async function recoveryRuntime(){
  const directory=process.env.RAMENG_RECOVERY_DIRECTORY
  if(!directory||!isAbsolute(directory)||resolve(directory).startsWith(resolve('.')+sep))throw new Error('Use a private recovery directory outside the checkout')
  const connection=JSON.parse(await readFile(join(directory,'connection.private.json'),'utf8'))
  const plan=JSON.parse(await readFile(join(directory,'recovery-plan.json'),'utf8'))
  if(connection.projectId!=='evnlggpetexwpnjxtxya'||plan.targetProject!==connection.projectId)throw new Error('Wrong recovery target')
  const admin=createClient(connection.url,connection.secretKey,{auth:{persistSession:false,autoRefreshToken:false}})
  return {directory,connection,plan,admin}
}

export async function recoveredKv(){
  const source=process.env.RAMENG_RECOVERY_KV
  if(!source||!isAbsolute(source)||!source.endsWith('.dpapi'))throw new Error('Set the encrypted RAM CONFIG snapshot path')
  const command="Add-Type -AssemblyName System.Security; $encrypted=[IO.File]::ReadAllBytes($env:RAMENG_RECOVERY_KV); $plain=[Security.Cryptography.ProtectedData]::Unprotect($encrypted,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser); [Console]::Out.Write([Convert]::ToBase64String($plain))"
  const {stdout}=await promisify(execFile)('powershell.exe',['-NoProfile','-NonInteractive','-Command',command],{env:{...process.env,RAMENG_RECOVERY_KV:source},windowsHide:true,maxBuffer:64*1024*1024})
  const snapshot=JSON.parse(Buffer.from(stdout,'base64').toString('utf8'))
  if(snapshot.namespace!=='7676674ec22a440d8d946a8fe393775b')throw new Error('Wrong Cloudflare namespace snapshot')
  const values=new Map(snapshot.records.map(row=>[row.name,Buffer.from(row.valueBase64,'base64').toString('utf8')]))
  const store={get:async(key,type)=>{const raw=values.get(key);if(raw===undefined)return null;if(type==='json')return JSON.parse(raw);return raw},put:async(key,value)=>values.set(key,value),delete:async key=>values.delete(key),list:async({prefix='',limit=1000,cursor=''})=>{const keys=[...values.keys()].filter(key=>key.startsWith(prefix)).sort();const offset=Number(cursor)||0;const page=keys.slice(offset,offset+limit);return {keys:page.map(name=>({name})),list_complete:offset+limit>=keys.length,cursor:String(offset+limit)}}}
  return {values,store,capturedAt:snapshot.capturedAt}
}

export async function recoverySession(admin,connection,email){
  const link=await admin.auth.admin.generateLink({type:'magiclink',email})
  if(link.error||!link.data.properties?.hashed_token)throw new Error('Recovery verification link unavailable')
  const client=createClient(connection.url,connection.publishableKey,{auth:{persistSession:false,autoRefreshToken:false}})
  const login=await client.auth.verifyOtp({type:'magiclink',token_hash:link.data.properties.hashed_token})
  if(login.error||!login.data.session)throw new Error('Recovered identity sign-in verification failed')
  return {client,session:login.data.session}
}
