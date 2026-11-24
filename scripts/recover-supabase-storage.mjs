import {createHash} from 'node:crypto'
import {writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {recoveryRuntime,recoveredKv} from './recovery-runtime.mjs'
const {directory,plan,admin}=await recoveryRuntime()
const {values}=await recoveredKv()
const config=JSON.parse(values.get('rameng:admin-config:v1'))
const sources=new Map()
function walk(value){
  if(!value||typeof value!=='object')return
  if(typeof value.storagePath==='string')sources.set(value.storagePath,{path:value.storagePath,file:plan.workspace.files.find(file=>file.storagePath===value.storagePath)})
  for(const child of Object.values(value))if(typeof child==='object')Array.isArray(child)?child.forEach(walk):walk(child)
}
walk(plan.workspace)
const results=[]
async function googleRead(userId,url){
  if(!url.startsWith('https://www.googleapis.com/drive/v3/'))throw new Error('Unexpected recovery provider URL')
  const key=`rameng:google-tokens:v2:${userId}`;const raw=values.get(key);if(!raw)throw new Error('No personal Drive connection in snapshot')
  let token=JSON.parse(raw)
  if(!token.access_token||token.expires_at<Date.now()+60000){
    const response=await fetch('https://oauth2.googleapis.com/token',{method:'POST',signal:AbortSignal.timeout(15000),headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:config.googleClientId,client_secret:config.googleClientSecret,refresh_token:token.refresh_token,grant_type:'refresh_token'})})
    const refreshed=await response.json();if(!response.ok||!refreshed.access_token)throw new Error('Drive connection needs reconnection')
    token={...token,...refreshed,expires_at:Date.now()+refreshed.expires_in*1000};values.set(key,JSON.stringify(token))
  }
  return fetch(url,{signal:AbortSignal.timeout(30000),headers:{authorization:`Bearer ${token.access_token}`}})
}
for(const source of sources.values()){
  const outcome={storagePath:source.path,recovered:false};results.push(outcome)
  try{
    const already=await admin.storage.from('crm-files').download(source.path)
    if(!already.error){outcome.recovered=true;outcome.existing=true;continue}
    if(!source.file){outcome.reason='No independent source bytes available for this report image';continue}
    let copy
    for(const user of plan.users.filter(user=>user.role!=='external')){
      const uploadKey=`drive-upload:${user.id}:${source.file.projectId}:file:${source.file.id}`
      if(values.has(uploadKey)){const saved=JSON.parse(values.get(uploadKey));if(saved.id){copy={id:saved.id,userId:user.id};break}}
      if(!values.has(`rameng:google-tokens:v2:${user.id}`))continue
      const q=`trashed=false and appProperties has { key='ramengRecordId' and value='${source.file.id.replaceAll("'","\\'")}' } and appProperties has { key='ramengKind' and value='file' }`
      const response=await googleRead(user.id,`https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,appProperties)&supportsAllDrives=true&includeItemsFromAllDrives=true`)
      if(!response.ok)continue
      const found=(await response.json()).files || []
      if(found.length===1&&found[0].appProperties?.ramengProjectId===source.file.projectId){copy={id:found[0].id,userId:user.id};break}
    }
    if(!copy){outcome.reason='No uniquely identified Drive export found for the original file record';continue}
    const response=await googleRead(copy.userId,`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(copy.id)}?alt=media&supportsAllDrives=true`)
    if(!response.ok)throw new Error('Drive copy unavailable')
    const bytes=new Uint8Array(await response.arrayBuffer())
    if(!bytes.length||bytes.length>100*1024*1024)throw new Error('Source object size invalid')
    const uploaded=await admin.storage.from('crm-files').upload(source.path,bytes,{contentType:source.file.type || 'application/octet-stream',upsert:false})
    if(uploaded.error)throw new Error('Storage restoration failed')
    const verified=await admin.storage.from('crm-files').download(source.path)
    if(verified.error)throw new Error('Restored object verification failed')
    const hash=data=>createHash('sha256').update(data).digest('hex')
    if(hash(bytes)!==hash(new Uint8Array(await verified.data.arrayBuffer())))throw new Error('Restored bytes do not match source')
    outcome.recovered=true;outcome.bytes=bytes.length;outcome.sha256=hash(bytes);outcome.source='Google Drive exact record id'
  }catch(error){outcome.reason=error.message}
}
await writeFile(join(directory,'storage-recovery-results.json'),JSON.stringify({project:plan.targetProject,results},null,2),{mode:0o600})
console.log(JSON.stringify({references:sources.size,recovered:results.filter(result=>result.recovered).length,unavailable:results.filter(result=>!result.recovered).length,reasons:results.filter(result=>!result.recovered).map(result=>result.reason)}))
