import { useState, type Dispatch, type SetStateAction } from 'react'
import type { Task, Workspace } from '../types'
import { Modal } from './common'
import BusinessRecordPicker from './BusinessRecordPicker'

export default function TaskContactAssignment({ task, workspace, setWorkspace, canCreateContacts = false, onContact, onClose }: { task: Task; workspace: Workspace; setWorkspace: Dispatch<SetStateAction<Workspace>>; orgId: string; canInvite: boolean; canCreateContacts?: boolean; onContact?: (id: string) => void; onClose: () => void }) {
  const [contactId, setContactId] = useState(task.externalContactId || '')
  return <Modal title={`איש קשר חיצוני — ${task.title}`} onClose={onClose}><p>שיוך פנימי בלבד. איש הקשר לא יקבל מייל ולא תוענק גישה לפרויקט. שליחה ותזמון זמינים בפרטי המשימה.</p><BusinessRecordPicker kind="contact" label="איש קשר להקצאת משימה" workspace={workspace} setWorkspace={setWorkspace} projectId={task.projectId} value={contactId} onChange={setContactId} canCreate={canCreateContacts} />{contactId && onContact && <button type="button" className="secondary" onClick={() => onContact(contactId)}>פתיחת כרטיס איש הקשר</button>}<button type="button" className="primary" onClick={() => { setWorkspace(current => ({...current,tasks:current.tasks.map(item => item.id === task.id ? {...item,externalContactId:contactId || undefined} : item)})); onClose() }}>שמירה פנימית</button></Modal>
}
