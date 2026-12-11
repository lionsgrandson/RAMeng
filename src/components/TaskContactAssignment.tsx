import { useState, type Dispatch, type SetStateAction } from 'react'
import type { Task, Workspace } from '../types'
import { Modal } from './common'
import BusinessRecordPicker from './BusinessRecordPicker'
import { eligibleExternalContact, assignmentError } from '../lib/taskAssignment'

export default function TaskContactAssignment({ task, workspace, setWorkspace, canCreateContacts = false, canSend=false, onNotify, onContact, onClose }: { task: Task; workspace: Workspace; setWorkspace: Dispatch<SetStateAction<Workspace>>; orgId: string; canInvite: boolean; canCreateContacts?: boolean; canSend?:boolean; onNotify?:(schedule: boolean)=>void; onContact?: (id: string) => void; onClose: () => void }) {
  const [contactId, setContactId] = useState(task.externalContactId || '')
  const [notify,setNotify]=useState(false)
  const [schedule,setSchedule]=useState(false)
  const canNotify=Boolean(canSend && workspace.contacts.find(contact=>contact.id===contactId)?.email)
  const valid = eligibleExternalContact(workspace,task.projectId,contactId)
  return <Modal title={`אחראי חיצוני — ${task.title}`} onClose={onClose}><BusinessRecordPicker kind="contact" label="איש קשר להקצאת משימה" workspace={workspace} setWorkspace={setWorkspace} projectId={task.projectId} value={contactId} onChange={id=>{setContactId(id);setNotify(false);setSchedule(false)}} canCreate={canCreateContacts} />{!valid && <p role="alert">{assignmentError}</p>}{contactId && onContact && <button type="button" className="secondary" onClick={() => onContact(contactId)}>פתיחת כרטיס איש הקשר</button>}<label><input type="checkbox" checked={notify && canNotify} disabled={!canNotify} onChange={event=>{setNotify(event.target.checked);setSchedule(false)}} /> שליחת הודעה לאחראי החיצוני</label>{notify && canNotify && <label>מועד שליחה<select aria-label="מועד שליחת הודעה" value={schedule?"scheduled":"now"} onChange={event=>setSchedule(event.target.value==="scheduled")}><option value="now">עכשיו</option><option value="scheduled">תזמון שליחה</option></select></label>}<button type="button" className="primary" disabled={!valid} onClick={() => { setWorkspace(current => ({...current,tasks:current.tasks.map(item => item.id === task.id ? {...item,externalContactId:contactId || undefined} : item)})); if(notify && canNotify)onNotify?.(schedule);onClose() }}>שמירה</button></Modal>
}
