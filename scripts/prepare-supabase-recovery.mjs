// Operator-only preparation. Sources and output stay outside the Git checkout.
// This command performs no network writes and never exports Auth secrets.
import { readFile,readdir,mkdir,writeFile } from 'node:fs/promises'
import { isAbsolute,resolve,join,sep } from 'node:path'
import { createHash } from 'node:crypto'
import { createServer } from 'vite'
import * as XLSX from '@e965/xlsx'
const directory=process.env.RAMENG_RECOVERY_DIRECTORY
const snapshot=process.env.RAMENG_RECOVERY_DATABASE_SNAPSHOT
const cache=process.env.RAMENG_RECOVERY_CACHE
for(const path of [directory,snapshot,cache])if(!path||!isAbsolute(path)||resolve(path).startsWith(resolve('.')+sep))throw new Error('Use explicit private absolute paths outside the repository')
const workbook=XLSX.read(await readFile(snapshot),{type:'buffer',raw:true})
const records=XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]]).map(row=>({...row,payload:JSON.parse(row.payload)}))
const archived=records.find(row=>row.kind==='workspace')?.payload
if(!archived?.org_id)throw new Error('Snapshot contains no organization workspace')
const cached=JSON.parse(await readFile(cache,'utf8'))
if(cached.origin!=='https://rameng-crm.rameng-crm-worker.workers.dev'||!cached.workspace?.contacts?.length)throw new Error('Wrong CRM cache source')
const server=await createServer({configFile:false,server:{middlewareMode:true},appType:'custom',optimizeDeps:{noDiscovery:true,include:[],entries:[]}})
let workspace,contactPreview
try{
  const {importProfessions}=await server.ssrLoadModule('/src/lib/professions.ts')
  const {planProjectContactImport}=await server.ssrLoadModule('/src/lib/imports.ts')
  workspace=importProfessions(cached.workspace)
  contactPreview=planProjectContactImport(workspace.contacts,workspace.projects,workspace.contacts)
}finally{await server.close()}
// Preserve the newest cache exactly apart from importing the supplied taxonomy.
// Contact relationship corrections remain a separately reviewable preview.
const memberships=workspace.team.map(member=>{
  const known=records.find(row=>row.kind==='membership'&&row.payload.user_id===member.id)?.payload
  if(known)return known
  // The UI's role mapping is lossy. Restore newly observed users with least
  // privilege; never infer administrator or project access from cached labels.
  return {org_id:archived.org_id,user_id:member.id,role:member.external?'external':'viewer',permissions:null}
})
const users=workspace.team.map(member=>({id:member.id,email:member.email,name:member.name,role:memberships.find(row=>row.user_id===member.id)?.role}))
if(users.some(user=>!/^[-0-9a-f]{36}$/i.test(user.id)||!user.email||!user.role))throw new Error('Recovery identities need review')
const plan={targetProject:'evnlggpetexwpnjxtxya',orgId:archived.org_id,source:{databaseSnapshot:snapshot,databaseUpdatedAt:archived.updated_at,databaseVersion:archived.version,cache,latestCacheAuditAt:workspace.audit?.[0]?.at,capturedAt:cached.capturedAt},workspace,users,memberships,grants:[],warnings:['Auth password hashes and active sessions are not present in the recovery sources.','External project grants are not restored from the older snapshot; an administrator must review them.','Two newly observed accounts have least-privilege roles until reviewed.','Storage objects require independent recovery.'],contactAssociationPreview:{associations:contactPreview.associations,issues:contactPreview.issues}}
const literal=value=>"'"+JSON.stringify(value).replaceAll("'","''")+"'::jsonb"
const sql=`begin;
do $$ begin if exists(select 1 from public.workspace_state) then raise exception 'Target already contains workspace data; refusing replacement'; end if; end $$;
insert into public.organizations(id,name) values('${plan.orgId}',${"'"+workspace.settings.organizationName.replaceAll("'","''")+"'"});
insert into public.memberships(org_id,user_id,role,permissions) select org_id,user_id,role,permissions from jsonb_to_recordset(${literal(memberships)}) as m(org_id uuid,user_id uuid,role text,permissions jsonb);
insert into public.workspace_state(org_id,data,version,updated_by) values('${plan.orgId}',${literal(workspace)},1,'${memberships.find(row=>row.role==='developer')?.user_id || memberships[0].user_id}');
update public.workspace_state set data=data where org_id='${plan.orgId}';
commit;
select org_id,version,jsonb_array_length(data->'contacts') as contacts,jsonb_array_length(data->'projects') as projects,jsonb_array_length(data->'tasks') as tasks,jsonb_array_length(data->'reports') as reports,jsonb_array_length(data->'categories') as professions from public.workspace_state;
`
await mkdir(directory,{recursive:true})
await writeFile(join(directory,'recovery-plan.json'),JSON.stringify(plan,null,2),{mode:0o600})
await writeFile(join(directory,'restore-workspace.sql'),sql,{mode:0o600})
const files=['supabase/setup.sql',...(await readdir('supabase/migrations')).filter(file=>file.endsWith('.sql')).sort().map(file=>`supabase/migrations/${file}`)]
const parts=[]
for(const file of files)parts.push(`-- ${file}\n`+(await readFile(file,'utf8')).replace(/^\s*(?:begin|commit);\s*$/gmi,''))
const names=files.slice(1).map(file=>file.split('/').at(-1).slice(0,-4))
const history=names.map(name=>`('${name.slice(0,14)}','${name.slice(15)}')`).join(',')
const schema=`begin;\n${parts.join('\n\n')}\ncreate schema if not exists supabase_migrations;\ncreate table if not exists supabase_migrations.schema_migrations(version text primary key,statements text[],name text);\nalter table supabase_migrations.schema_migrations enable row level security;\nrevoke all on supabase_migrations.schema_migrations from public,anon,authenticated;\ninsert into supabase_migrations.schema_migrations(version,name) values ${history} on conflict(version) do nothing;\ncommit;\nselect count(*) as applied_migrations from supabase_migrations.schema_migrations;`
await writeFile(join(directory,'schema-all.sql'),schema,{mode:0o600})
console.log(JSON.stringify({target:plan.targetProject,orgId:plan.orgId,cacheAudit:plan.source.latestCacheAuditAt,users:users.length,counts:Object.fromEntries(['contacts','projects','tasks','reports','files','categories'].map(key=>[key,workspace[key].length])),previewAssociations:contactPreview.associations,unmatchedReferences:contactPreview.issues.length,migrationFiles:files.length,schemaSha256:createHash('sha256').update(schema).digest('hex')}))
