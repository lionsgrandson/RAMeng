// Reconstruct recovered identities using the official admin endpoint. Preserving
// UUIDs preserves task owners and personal Google connection ownership. No mail
// is sent and no password is extracted, printed or reused.
import {readFile,writeFile} from 'node:fs/promises'
import {join,isAbsolute,resolve,sep} from 'node:path'
import {createClient} from '@supabase/supabase-js'
const directory=process.env.RAMENG_RECOVERY_DIRECTORY
if(!directory||!isAbsolute(directory)||resolve(directory).startsWith(resolve('.')+sep))throw new Error('Use a private directory outside the repository')
const connection=JSON.parse(await readFile(join(directory,'connection.private.json'),'utf8'))
const plan=JSON.parse(await readFile(join(directory,'recovery-plan.json'),'utf8'))
if(connection.projectId!=='evnlggpetexwpnjxtxya'||connection.projectId!==plan.targetProject||connection.url!==`https://${plan.targetProject}.supabase.co`)throw new Error('Recovery target mismatch')
const admin=createClient(connection.url,connection.secretKey,{auth:{persistSession:false,autoRefreshToken:false}})
const probe=await admin.from('workspace_state').select('org_id').limit(1)
if(probe.error)throw new Error('Target schema is unavailable')
if(probe.data.length)throw new Error('Refusing identity recovery into a populated project')
const outcomes=[]
for(const user of plan.users){
  const existing=await admin.auth.admin.getUserById(user.id)
  if(existing.data?.user){if(existing.data.user.email?.toLowerCase()!==user.email.toLowerCase())throw new Error('Existing identity does not match recovery source');outcomes.push({id:user.id,existing:true});continue}
  if(existing.error&&existing.error.status!==404)throw new Error('Identity preflight failed')
  const created=await admin.auth.admin.createUser({id:user.id,email:user.email,email_confirm:true,user_metadata:{full_name:user.name}})
  if(created.error||created.data.user?.id!==user.id)throw new Error('Identity recreation failed; no workspace switch performed')
  outcomes.push({id:user.id,created:true})
}
await writeFile(join(directory,'identity-recovery-results.json'),JSON.stringify({project:plan.targetProject,createdAt:new Date().toISOString(),outcomes},null,2),{mode:0o600})
console.log(`PASS ${outcomes.length} recovered Auth identities retain their original UUIDs; no invitations sent`)
