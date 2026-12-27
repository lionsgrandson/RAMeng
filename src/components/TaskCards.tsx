import type {Task,Workspace} from '../types'
import InternalAssigneeSelect from './InternalAssigneeSelect'
import {dateLabel} from './common'
import type {Dispatch,SetStateAction} from 'react'
import TaskActionMenu from './TaskActionMenu'
import {isTaskOverdue} from '../lib/taskTime'

export default function TaskCards({rows,workspace,setWorkspace,selectedIds,canSelect=false,canStatus,canEdit,canCreate,canDelete,onSelect,onStatus,onAssignee,onDetails,onChild,onComments,onAssignment,onDelete}:{
 rows:{task:Task;depth:number}[];workspace:Workspace;setWorkspace:Dispatch<SetStateAction<Workspace>>;selectedIds:string[];
 canSelect?:boolean;canStatus:boolean;canEdit:boolean;canCreate:boolean;canDelete:boolean;
 onSelect:(id:string,checked:boolean)=>void;onStatus:(id:string,status:string)=>void;onAssignee:(id:string,value:string)=>void;
 onDetails:(id:string)=>void;onChild:(id:string)=>void;onComments:(task:Task)=>void;onAssignment:(task:Task)=>void;onDelete:(task:Task)=>void;
}) {
 return <section className="mobile-task-cards" aria-label="רשימת משימות לנייד">{rows.map(({task,depth})=><article className="mobile-task-card" key={task.id} data-mobile-task-id={task.id} style={{marginInlineStart:Math.min(depth,3)*10}}>
 <header>{canSelect&&<input type="checkbox" aria-label={`בחירת כרטיס ${task.title}`} checked={selectedIds.includes(task.id)} onChange={event=>onSelect(task.id,event.target.checked)}/>}<button type="button" className="task-card-title" onClick={()=>onDetails(task.id)}>{task.title}</button></header>
 <p className="task-card-context">{isTaskOverdue(task,new Date(),workspace.settings.timeZone)&&<span className="task-overdue-flag">באיחור · </span>}{task.parentId && <>תת־משימה של {workspace.tasks.find(parent=>parent.id===task.parentId)?.title || 'משימת אב'} · </>}{workspace.projects.find(project=>project.id===task.projectId)?.name || 'ללא פרויקט'}</p>
 <div className="task-card-fields"><label>סטטוס<select aria-label={`סטטוס בכרטיס ${task.title}`} value={task.status} disabled={!canStatus} onChange={event=>onStatus(task.id,event.target.value)}>{workspace.taskStatuses.map(status=><option key={status}>{status}</option>)}</select></label><label>אחראי<InternalAssigneeSelect workspace={workspace} setWorkspace={setWorkspace} ariaLabel={`אחראי בכרטיס ${task.title}`} disabled={!canEdit} value={task.assigneeId || ''} onValueChange={value=>onAssignee(task.id,value)}/></label></div>
 <footer><span>{task.dueDate ? `יעד: ${dateLabel(task.dueDate)}` : 'ללא יעד'}{task.followUpDate && ` · מעקב: ${dateLabel(task.followUpDate)}`}</span><TaskActionMenu taskTitle={task.title} ariaLabel={`פעולות בכרטיס ${task.title}`} onDetails={()=>onDetails(task.id)} onComments={()=>onComments(task)} onChild={canCreate?()=>onChild(task.id):undefined} onAssignment={canEdit?()=>onAssignment(task):undefined} onDelete={canDelete?()=>onDelete(task):undefined}/></footer>
 </article>)}{!rows.length&&<p className="empty-state">אין משימות שתואמות לתצוגה ולסינון.</p>}</section>
}
