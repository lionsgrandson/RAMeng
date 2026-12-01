import {createRoot} from 'react-dom/client'
import {useState} from 'react'
import {configureBackend,getBackend} from '../../src/lib/backend'
import {useUnreadMail} from '../../src/lib/useUnreadMail'
import ProjectMail from '../../src/components/ProjectMail'
import TaskConversation from '../../src/components/TaskConversation'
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
  const mode = new URLSearchParams(location.search).get('mode')
  return <><button onClick={() => setMounted(value => !value)}>Toggle view</button>{mounted && (mode === 'unread' ? <Unread/> : mode === 'task' ? <TaskConversation task={task} workspace={workspace} orgId="synthetic-org" canSend={false}/> : <ProjectMail workspace={workspace} orgId="synthetic-org" permissions={{view:true,create:false,edit:false,delete:false} as any}/>)}</>
}
createRoot(document.getElementById('root')!).render(<Fixture/>)
