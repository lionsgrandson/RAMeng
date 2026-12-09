import {createRoot} from 'react-dom/client'
import {useState} from 'react'
import {configureBackend,getBackend} from '../../src/lib/backend'
import {useUnreadMail} from '../../src/lib/useUnreadMail'
import ProjectMail from '../../src/components/ProjectMail'
import TaskConversation from '../../src/components/TaskConversation'
import TaskCalendarSync from '../../src/components/TaskCalendarSync'
import DriveAutoSync from '../../src/components/DriveAutoSync'
import {cloneWorkspace} from '../../src/seed'

configureBackend({supabaseUrl:'https://synthetic.supabase.co',supabaseAnonKey:'public',apiBase:'',configured:true,googleClientId:''})
const auth = getBackend()!.auth
auth.getSession = async () => ({data:{session:{access_token:'synthetic'}},error:null}) as any
auth.getUser = async () => ({data:{user:{id:'synthetic-user'}},error:null}) as any
const workspace = cloneWorkspace()
const task = {id:'synthetic-task',title:'Synthetic task',status:'open',priority:'normal',order:0,createdAt:'2026-12-01',sourceEmail:{mailboxUserId:'synthetic-user',threadId:'synthetic-thread',messageId:'synthetic-message'}} as any
function Unread() {
  const state = useUnreadMail('synthetic-user',true)
  return <output>{state.unreadCount ?? 'unknown'}:{String(state.unreadStale)}</output>
}
function Fixture() {
  const [mounted,setMounted] = useState(true)
  const [mailboxActive,setMailboxActive] = useState(false)
  const mode = new URLSearchParams(location.search).get('mode')
  if(mode==='calendar')return <CalendarFixture/>
  return <><button onClick={() => setMounted(value => !value)}>Toggle view</button>{mode==='prefetch' && <button onClick={()=>setMailboxActive(true)}>Show inbox</button>}{mounted && (mode === 'unread' ? <Unread/> : mode === 'task' ? <TaskConversation task={task} workspace={workspace} orgId="synthetic-org" canSend={false}/> : <ProjectMail active={mode!=='prefetch' || mailboxActive} workspace={workspace} orgId="synthetic-org" permissions={{view:true,create:false,edit:false,delete:false} as any}/>)}</>
}
function CalendarFixture(){const [value,setValue]=useState({...workspace,tasks:[{...task,dueDate:'2026-12-10',dueTime:'14:00',dueTimeZone:'Asia/Jerusalem'}]});return <><Unread/><button onClick={()=>setValue(current=>({...current,tasks:current.tasks.map(task=>({...task,dueTime:'15:30'}))}))}>Change deadline time</button><button onClick={()=>setValue(current=>({...current,settings:{...current.settings,timeZone:'UTC'}}))}>Change timezone</button><button onClick={()=>window.dispatchEvent(new Event('rameng-calendar-synced'))}>Refresh calendar</button><button onClick={()=>window.dispatchEvent(new Event('rameng-google-synced'))}>Refresh Gmail</button><TaskCalendarSync orgId="synthetic-org" userId="synthetic-user" workspace={value} enabled ready/><DriveAutoSync workspace={value} enabled={false} reportsAllowed={false} ready/></>}
createRoot(document.getElementById('root')!).render(<Fixture/>)
