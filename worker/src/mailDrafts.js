import {readDraftRecord,seedDraftRecord,claimDraft,finishDraft,removeUncommittedDraft,recentDrafts,providerDraftRecords,providerDraftOwners,resolveDraftIdentity,rememberProviderDraft,staleDraft} from './mailStore.js'

async function providerDraft(id,user,env,config,deps,full=true) {
 const response=await deps.googleFetch(env,config,user.id,`https://gmail.googleapis.com/gmail/v1/users/me/drafts/${encodeURIComponent(id)}?format=full`)
 if(response.status===404){await response.body?.cancel().catch(()=>{});throw Object.assign(new Error('הטיוטה אינה קיימת עוד ב-Gmail. רעננו את רשימת הטיוטות.'),{status:404})}
 if(!response.ok){await response.body?.cancel().catch(()=>{});throw Object.assign(new Error('טעינת טיוטת Gmail נכשלה'),{status:response.status})}
 const result=await response.json(), message=deps.normalize(result.message)
 if(!full)return {...message,draftId:result.id,body:'',htmlBody:'',unread:false}
 const header=name=>result.message.payload?.headers?.find(row=>row.name.toLowerCase()===name)?.value || ''
 const attachments=[]
 if((message.attachments || []).length>10 || (message.attachments || []).reduce((sum,file)=>sum+(file.size || 0),0)>18*1024*1024)throw Object.assign(new Error('הטיוטה מכילה קבצים מעל מגבלת העריכה. אפשר לערוך אותה ישירות ב-Gmail.'),{status:413})
 for(const file of message.attachments || []) {
  const response=await deps.googleFetch(env,config,user.id,`https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(message.id)}/attachments/${encodeURIComponent(file.id)}`)
  if(!response.ok)throw Object.assign(new Error('טעינת קובץ מצורף נכשלה; הטיוטה נשארה ללא שינוי'),{status:502})
  const body=await response.json()
  attachments.push({name:file.name,type:file.type,data:body.data.replaceAll('-','+').replaceAll('_','/')})
 }
 return {to:header('to'),cc:header('cc'),bcc:header('bcc'),subject:message.subject,body:message.body,html:deps.cleanHtml(message.htmlBody || ''),threadId:message.threadId,attachments:deps.attachments(attachments),draftId:result.id,synced:true}
}

export async function handleDraftV2(request,env,config,deps) {
 const user=await deps.requireUser(request,env,config,'communication',request.method==='GET'?'view':'create')
 const admin=deps.admin(env,config), url=new URL(request.url)
 const body=request.method==='GET'?{}:await request.json().catch(()=>{throw Object.assign(new Error('בקשת טיוטה אינה תקינה'),{status:400})})
 if(!body || typeof body!=='object' || Array.isArray(body))throw Object.assign(new Error('בקשת טיוטה אינה תקינה'),{status:400})
 if(body.ownerId && body.ownerId!==user.id)throw staleDraft()
 let context=request.method==='GET'?url.searchParams.get('key'):body.key
 let key=await deps.key(user.id,context)
 const providerId=request.method==='GET'?url.searchParams.get('draftId'):body.draftId
 let row;({key,context,row}=await resolveDraftIdentity(admin,user.id,key,context,providerId));let loadedProvider=false
 if(!row) {
  const legacy=await deps.legacy(env,key)
  const data=legacy || (providerId && request.method==='GET'?await providerDraft(providerId,user,env,config,deps):null)
  loadedProvider=!!data && !legacy && !!providerId
  if(data){await seedDraftRecord(admin,user.id,key,context,data);row=await readDraftRecord(admin,user.id,key)}
 }
 if(request.method==='GET'){
  let warning=''
  if(row?.data?.draftId && row.data.synced && !loadedProvider){
   let fresh
   try{fresh=await providerDraft(row.data.draftId,user,env,config,deps)}catch(error){if(error.status===404)fresh=null;else warning='Gmail אינו זמין כרגע. מוצג העותק השמור במערכת.'}
   if(fresh!==undefined){const claimed=await claimDraft(admin,user.id,key,context,row.revision);const data=fresh?{...row.data,...fresh}:null;await finishDraft(admin,claimed,data);row={...claimed,data}}
  }
  return deps.json(request,{draft:row?.data?{...row.data,key:context,ownerId:user.id,revision:row.revision}:null,revision:row?.revision || 0,warning})
 }
 const claimed=await claimDraft(admin,user.id,key,context,body.revision)
 // Legacy tabs must reload before touching a draft now managed by this protocol.
 try {if(claimed.revision===1)await env.CONFIG.put(`${key}:retired`,'1')}catch(error){await finishDraft(admin,claimed,claimed.data);throw error}
 const previous=claimed.data
 if(request.method==='DELETE') {
  try {
   const id=previous?.draftId || (context===`gmail:${body.draftId}`?body.draftId:'')
   if(id && !previous?.draftId)await rememberProviderDraft(admin,user.id,id,key)
   if(id){const response=await deps.googleFetch(env,config,user.id,`https://gmail.googleapis.com/gmail/v1/users/me/drafts/${encodeURIComponent(id)}`,{method:'DELETE'});if(!response.ok && response.status!==404)throw Object.assign(new Error('מחיקת הטיוטה ב-Gmail נכשלה. הטיוטה נשמרה.'),{status:response.status})}
   await finishDraft(admin,claimed,null)
   return deps.json(request,{ok:true,revision:claimed.revision})
  }catch(error){if(!row && !previous)await removeUncommittedDraft(admin,claimed);else await finishDraft(admin,claimed,previous);throw error}
 }
 let saved
 try {
  saved={key:context,to:body.to || '',cc:body.cc || '',bcc:body.bcc || '',subject:body.subject || '',body:body.body || '',html:deps.cleanHtml(body.html || ''),threadId:body.threadId,attachments:deps.attachments(body.attachments),draftId:previous?.draftId || '',requestKey:body.requestKey,projectContext:body.projectContext,updatedAt:new Date().toISOString(),synced:false,ownerId:user.id}
  if(new TextEncoder().encode(JSON.stringify(saved)).length>24*1024*1024)throw Object.assign(new Error('הטיוטה גדולה מדי'),{status:413})
  const payload=await deps.build(saved,env,config,user.id,true)
  try {
   const response=await deps.googleFetch(env,config,user.id,`https://gmail.googleapis.com/gmail/v1/users/me/drafts${saved.draftId?'/'+encodeURIComponent(saved.draftId):''}`,{method:saved.draftId?'PUT':'POST',headers:{'content-type':'application/json'},body:JSON.stringify({message:payload})})
   // Never recreate a disappeared Gmail draft from a stale editor.
   if(response.status===404 && saved.draftId){await finishDraft(admin,claimed,null);throw staleDraft()}
   const result=await response.json()
   if(!response.ok || !result.id)throw Error('Draft provider failure')
   saved.draftId=result.id;saved.synced=true
  }catch(error){if(error.category==='stale_draft')throw error; /* Keep a local draft while Google is unavailable. */}
  await finishDraft(admin,claimed,saved)
  return deps.json(request,{draft:{...saved,revision:claimed.revision}})
 }catch(error){if(error.category!=='stale_draft')await finishDraft(admin,claimed,previous);throw error}
}

export async function handleDraftList(request,env,config,deps) {
 const user=await deps.requireUser(request,env,config,'communication','view')
 const admin=deps.admin(env,config), url=new URL(request.url), query=(url.searchParams.get('q') || '').trim().slice(0,500)
 const offset=Number(url.searchParams.get('localOffset') || 0)
 if(!Number.isSafeInteger(offset)||offset<0||offset>100000)throw Object.assign(new Error('עמוד טיוטות אינו תקין'),{status:400})
 let legacyCursor=''
 if(env.CONFIG.list && deps.legacy && !url.searchParams.get('pageToken')){
  // Gmail metadata can consume 21 subrequests itself. Stay below the Free
  // Worker budget even when legacy drafts require three KV reads plus DB I/O.
  const cursor=url.searchParams.get('legacyCursor')==='initial'?'':url.searchParams.get('legacyCursor') || ''
  const page=await env.CONFIG.list({prefix:`mail-draft:${user.id}:`,limit:3,...(cursor?{cursor}:{})})
  let migrated=0,pageComplete=true
  for(const record of page.keys){
   if(!/:[0-9a-f]{64}$/.test(record.name))continue
   if(await readDraftRecord(admin,user.id,record.name))continue
   if(migrated>=2){pageComplete=false;break}
   const data=await deps.legacy(env,record.name)
   if(data?.key && (!data.draftId || !(await providerDraftOwners(admin,user.id,[data.draftId])).length)){try{await seedDraftRecord(admin,user.id,record.name,data.key,data)}catch(error){if(error.category!=='stale_draft')throw error}migrated++}
  }
  legacyCursor=pageComplete?(page.list_complete?'':page.cursor || ''):(cursor || 'initial')
 }
 const recent=await recentDrafts(admin,user.id,offset,query),local=recent.slice(0,100)
 const api=new URL('https://gmail.googleapis.com/gmail/v1/users/me/drafts');api.searchParams.set('maxResults','20')
 if(query)api.searchParams.set('q',query)
 if(url.searchParams.get('pageToken'))api.searchParams.set('pageToken',url.searchParams.get('pageToken'))
 let provider=[],nextPageToken='',warning=''
 try {
  const response=await deps.googleFetch(env,config,user.id,api.toString())
  if(!response.ok)throw Object.assign(new Error('טעינת טיוטות Gmail נכשלה'),{status:response.status})
  const body=await response.json();nextPageToken=body.nextPageToken || ''
  const linked=await providerDraftRecords(admin,user.id,(body.drafts || []).map(draft=>draft.id))
  const outcomes=await Promise.allSettled((body.drafts || []).map(async draft=>{
   const message=await providerDraft(draft.id,user,env,config,deps,false)
   const matched=local.find(row=>row.draftId===draft.id) || linked.find(row=>row.provider_id===draft.id)
   return {...message,draftKey:matched?.context || `gmail:${draft.id}`,revision:matched?.revision || 0}
  }))
  provider=outcomes.filter(result=>result.status==='fulfilled').map(result=>result.value)
  const failed=outcomes.filter(result=>result.status==='rejected' && result.reason?.status!==404).length
  if(failed)warning=`טעינת ${failed} טיוטות Gmail לא הושלמה. שאר הטיוטות זמינות; אפשר לנסות רענון נוסף.`
 }catch(error){warning=error.message}
 const localOnly=url.searchParams.get('pageToken')?[]:local.filter(row=>(warning || !row.draftId || row.synced===false || row.synced==='false') && !provider.some(item=>item.draftKey===row.context)).map(row=>({id:row.key,threadId:'',subject:row.subject || '',from:'טיוטה שמורה',to:row.to || '',date:row.updated_at,snippet:row.synced===true || row.synced==='true'?'עותק שמור במערכת':'טרם סונכרנה ל-Gmail',unread:false,draftKey:row.context,draftId:row.draftId || undefined,revision:row.revision}))
 return deps.json(request,{messages:[...localOnly,...provider],nextPageToken,unreadCount:null,warning,nextLocalOffset:recent.length>100?offset+100:null,legacyCursor})
}
