import { useState, type Dispatch, type SetStateAction } from 'react'
import type { Task, Workspace } from '../types'
import { Modal } from './common'
import BusinessRecordPicker from './BusinessRecordPicker'
import { eligibleExternalContact, assignmentError } from '../lib/taskAssignment'

export default function TaskContactAssignment({ task, workspace, setWorkspace, canCreateContacts = false, canSend=false, onNotify, onContact, onClose }: { task: Task; workspace: Workspace; setWorkspace: Dispatch<SetStateAction<Workspace>>; orgId: string; canInvite: boolean; canCreateContacts?: boolean; canSend?:boolean; onNotify?:()=>void; onContact?: (id: string) => void; onClose: () => void }) {
  const [contactId, setContactId] = useState(task.externalContactId || '')
  const [notify,setNotify]=useState(false)
  const valid = eligibleExternalContact(workspace,task.projectId,contactId)
  return <Modal title={`אחראי חיצוני — ${task.title}`} onClose={onClose}><BusinessRecordPicker kind="contact" label="איש קשר להקצאת משימה" workspace={workspace} setWorkspace={setWorkspace} projectId={task.projectId} value={contactId} onChange={setContactId} canCreate={canCreateContacts} />{!valid && <p role="alert">{assignmentError}</p>}{contactId && onContact && <button type="button" className="secondary" onClick={() => onContact(contactId)}>פתיחת כרטיס איש הקשר</button>}<label><input type="checkbox" checked={notify} disabled={!canSend||!contactId} onChange={event=>setNotify(event.target.checked)} /> שליחת הודעה לאחראי החיצוני</label><button type="button" className="primary" disabled={!valid} onClick={() => { setWorkspace(current => ({...current,tasks:current.tasks.map(item => item.id === task.id ? {...item,externalContactId:contactId || undefined} : item)})); if(notify)onNotify?.();onClose() }}>שמירה</button></Modal>
}
