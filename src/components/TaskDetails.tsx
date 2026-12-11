import { TaskDeadlineReminderSettings } from './DeadlineReminders'
import {eligibleExternalContact,assignmentError,moveTaskProject} from '../lib/taskAssignment'
import InternalAssigneeSelect from './InternalAssigneeSelect'
import TaskColorSelect from './TaskColorSelect'
import { useState } from 'react'
import type { Task, Workspace } from '../types'
import { taskDeadlineFields } from '../lib/taskTime'
import { Modal } from './common'
import TaskConversation from './TaskConversation'
import TaskComments from './TaskComments'
import ProfessionPicker from './ProfessionPicker'
import BusinessRecordPicker from './BusinessRecordPicker'
import TaskDeliveryControls from './TaskDeliveryControls'
import BusinessSelect from './BusinessSelect'
import CreatableSelect, { textChoices } from './CreatableSelect'
import { createTaskStatus } from '../lib/inlineChoices'

export default function TaskDetails({ task, workspace, setWorkspace, orgId, canEdit, canCreateContact, canCreateProfession, canSendMail, initialNotify = false, initialSchedule = false, initialTab='details', onClose }: { task: Task; workspace: Workspace; setWorkspace: React.Dispatch<React.SetStateAction<Workspace>>; orgId: string; canEdit: boolean; canCreateContact: boolean; canCreateProfession: boolean; canSendMail: boolean; initialNotify?:boolean; initialSchedule?:boolean; initialTab?:'details'|'mail'; onClose: () => void }) {
  const [error, setError] = useState(''); const [tab, setTab] = useState<'details'|'mail'|'notes'>(initialTab)
  const patch = (value: Partial<Task>) => {
    try {
      const next=value.projectId!==undefined?moveTaskProject(workspace,task.id,value.projectId):workspace
      if(('projectId' in value || 'externalContactId' in value) && !eligibleExternalContact(next,value.projectId ?? task.projectId,value.externalContactId === undefined ? task.externalContactId : value.externalContactId))throw Error(assignmentError)
      setWorkspace({...next,tasks:next.tasks.map(item=>item.id===task.id?{...item,...value}:item)});setError('')
    }catch(error){setError((error as Error).message)}
  }

  const deadline = (date: string, time: string) => { try { patch(taskDeadlineFields(date,time,task.dueTimeZone || workspace.settings.timeZone)) } catch (error) { setError((error as Error).message) } }
  return <Modal title={task.title} onClose={onClose} wide><nav className="task-detail-tabs" aria-label="פרטי משימה"><button type="button" aria-pressed={tab === 'details'} onClick={() => setTab('details')}>פרטים ושליחה</button><button type="button" aria-pressed={tab === 'mail'} onClick={() => setTab('mail')}>התכתבות במייל</button><button type="button" aria-pressed={tab === 'notes'} onClick={() => setTab('notes')}>הערות פנימיות</button></nav>
    {error && <p className="error-banner" role="alert">{error}</p>}{tab === 'details' && <><div className="form-grid two-col"><BusinessRecordPicker kind="project" label="פרויקט" workspace={workspace} setWorkspace={setWorkspace} value={task.projectId || ''} disabled={!canEdit} onChange={id=>patch({projectId:id})} /><label>כותרת<input value={task.title} disabled={!canEdit} onChange={event => patch({title:event.target.value})} /></label><label>אחראי פנימי<InternalAssigneeSelect workspace={workspace} setWorkspace={setWorkspace} disabled={!canEdit} value={task.assigneeId || ''} onValueChange={value => patch({assigneeId:value || undefined})} /></label><BusinessRecordPicker kind="contact" label="איש קשר חיצוני" workspace={workspace} setWorkspace={setWorkspace} projectId={task.projectId} canCreate={canCreateContact} disabled={!canEdit} value={task.externalContactId || ''} onChange={id => patch({externalContactId:id})} />
    <label>סטטוס<CreatableSelect label="סטטוס" value={task.status} disabled={!canEdit} options={textChoices(workspace.taskStatuses)} onValueChange={status=>patch({status})} onCreate={canEdit && canCreateProfession ? name=>{setWorkspace(current=>createTaskStatus(current,name));return name} : undefined} /></label>
    <label>עדיפות<BusinessSelect family="priority" label="עדיפות" value={task.priority} disabled={!canEdit} legacy={workspace.tasks.map(task=>task.priority)} onValueChange={priority=>patch({priority})} /></label>
    <label>צבע<TaskColorSelect label="צבע" value={task.colorTag || ''} disabled={!canEdit} onValueChange={colorTag=>patch({colorTag:colorTag || undefined})}/></label>
    <ProfessionPicker workspace={workspace} setWorkspace={setWorkspace} value={task.professionId || task.categoryIds?.[0] || ''} onChange={id => patch({professionId:id || undefined})} disabled={!canEdit} canCreate={canCreateProfession} projectId={task.projectId} />
    <label>תאריך יעד<input type="date" disabled={!canEdit} value={task.dueDate || ''} onChange={event => deadline(event.target.value,event.target.value ? task.dueTime || '' : '')} /></label><label>שעת יעד ({task.dueTimeZone || workspace.settings.timeZone || 'Asia/Jerusalem'})<input type="time" disabled={!canEdit || !task.dueDate} value={task.dueTime || ''} onChange={event => deadline(task.dueDate || '',event.target.value)} /></label><label>תיאור פנימי<textarea disabled={!canEdit} value={task.description || ''} onChange={event => patch({description:event.target.value})} /></label><label>תיאור לשיתוף עם משתתף חיצוני מורשה<textarea disabled={!canEdit} value={task.externalDescription || ''} onChange={event => patch({externalDescription:event.target.value})} /></label></div><TaskDeadlineReminderSettings value={task.deadlineReminders} disabled={!canEdit} onChange={deadlineReminders => patch({deadlineReminders})} /><TaskDeliveryControls initialReview={initialNotify} initialSchedule={initialSchedule} task={task} orgId={orgId} workspace={workspace} canSend={canEdit && canSendMail} /></>}
    {tab === 'mail' && <TaskConversation task={task} workspace={workspace} orgId={orgId} canSend={canSendMail} />}{tab === 'notes' && <><TaskComments orgId={orgId} taskId={task.id} team={workspace.team} canComment={canEdit} /></>}
  </Modal>
}
