import {useEffect,useRef,useState} from 'react'
import {integrationsApi,type GmailApiMessage} from '../lib/api'
import {MAIL_REFRESH_INTERVAL_MS,scheduleMailRefresh} from '../lib/mailRefresh'
import type {Workspace} from '../types'
import {MailComposer} from './GoogleCommunication'
import DeleteButton from './RecordDelete'
import {dateTimeLabel} from './common'
import {mergeMailDraftRows} from '../../shared/mailDraftRows.js'

type DraftRow=GmailApiMessage & {draftKey:string;draftId?:string;revision:number}
export default function MailDraftFolder({workspace,canEdit,onDiscard}:{workspace:Workspace;canEdit:boolean;onDiscard?:()=>void}) {
 const [rows,setRows]=useState<DraftRow[]>([]),[selected,setSelected]=useState<DraftRow|null>(null),[query,setQuery]=useState(''),[search,setSearch]=useState(''),[pageToken,setPageToken]=useState(''),[busy,setBusy]=useState(false),[composeBusy,setComposeBusy]=useState(false),[error,setError]=useState('')
 const generation=useRef(0),nextAt=useRef(0)
 const [localOffset,setLocalOffset]=useState<number|null>(null),[legacyCursor,setLegacyCursor]=useState('')
 const refresh=async(more=false,offset=0,migrate='')=>{
  const version=++generation.current;nextAt.current=Date.now()+MAIL_REFRESH_INTERVAL_MS;setBusy(true);setError('')
  try{const result=await integrationsApi.mailDrafts(more?pageToken:'',query,offset,migrate);if(version!==generation.current)return;setRows(current=>more||offset>0||migrate?mergeMailDraftRows(current,result.messages):mergeMailDraftRows([],result.messages));if(!migrate&&offset===0)setPageToken(result.nextPageToken);if(!more){setLocalOffset(result.nextLocalOffset ?? null);setLegacyCursor(result.legacyCursor || '')}setError(result.warning || '')}catch(error){if(version===generation.current)setError((error as Error).message)}finally{if(version===generation.current)setBusy(false)}
 }
 const currentRefresh=useRef(refresh);currentRefresh.current=refresh
 useEffect(()=>{const timer=window.setTimeout(()=>setQuery(search.trim()),400);return()=>clearTimeout(timer)},[search])
 useEffect(()=>{void refresh();return()=>{generation.current++}},[query])
 useEffect(()=>scheduleMailRefresh(async()=>{if(!document.hidden&&navigator.onLine)await currentRefresh.current()},()=>nextAt.current),[])
 return <div className={`draft-folder ${selected?'draft-folder-editing':''}`}>
  <div className="toolbar"><input aria-label="חיפוש טיוטות" placeholder="חיפוש טיוטות לפי נמען או נושא" value={search} onChange={event=>setSearch(event.target.value)}/><button type="button" className="secondary" disabled={busy||composeBusy} onClick={()=>void refresh()}>{busy?'טוען...':'רענון טיוטות'}</button>{selected&&<button type="button" className="secondary" disabled={composeBusy} onClick={()=>{setSelected(null);void refresh()}}>חזרה לרשימת הטיוטות</button>}</div>
  {error&&<p role="alert" className="error-banner">{error}</p>}
  {!selected&&<div className="draft-list">{rows.map(row=><article key={row.draftKey} className="draft-row"><button type="button" className="mailbox-row read" disabled={!canEdit} title={!canEdit?'אין הרשאה לעריכת טיוטות':undefined} onClick={()=>setSelected(row)}><strong>{row.subject||'ללא נושא'}</strong><span dir="auto">{row.to||'ללא נמען'}</span><small>{dateTimeLabel(row.date)}</small><small>{row.draftId?'Gmail':'טיוטה מקומית'}</small></button>{canEdit&&<DeleteButton label={`מחיקת טיוטה ${row.subject||'ללא נושא'}`} message="למחוק טיוטה זו לצמיתות ב-Gmail ובמערכת? הודעות והתכתבויות אחרות לא יימחקו." onConfirm={async()=>{try{await integrationsApi.deleteMailDraft(row.draftKey,row.revision,row.draftId);setRows(current=>current.filter(item=>item.draftKey!==row.draftKey));onDiscard?.();if(!onDiscard)await refresh()}catch(error){setError((error as Error).message)}}}/>}</article>)}{!rows.length&&!busy&&!error&&<p>אין טיוטות להצגה.</p>}{pageToken&&<button type="button" className="secondary" disabled={busy} onClick={()=>void refresh(true)}>טיוטות נוספות</button>}</div>}
  {selected&&canEdit&&<MailComposer key={selected.draftKey} resumeDraftKey={selected.draftKey} existingDraftId={selected.draftId} contacts={workspace.contacts} files={workspace.files} onBusyChange={setComposeBusy} onDiscard={()=>{setRows(current=>current.filter(item=>item.draftKey!==selected.draftKey));setSelected(null);onDiscard?.();if(!onDiscard)void refresh()}} onSent={()=>{setSelected(null);void refresh()}}/>}
  {!selected&&localOffset!==null&&<button type="button" className="secondary" disabled={busy} onClick={()=>void refresh(false,localOffset)}>טיוטות שמורות נוספות</button>}
  {!selected&&legacyCursor&&<button type="button" className="secondary" disabled={busy} onClick={()=>void refresh(false,0,legacyCursor)}>טעינת טיוטות ישנות נוספות</button>}
 </div>
}
