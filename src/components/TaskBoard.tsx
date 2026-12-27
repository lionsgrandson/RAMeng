import BoundedSelect from './BoundedSelect'
import FilterDisclosure from './FilterDisclosure'
import TaskCards from './TaskCards'
import TaskTemplates from './TaskTemplates'
import TaskColorSelect, {useTaskColors} from './TaskColorSelect'
import {taskColor as resolveTaskColor} from '../lib/taskColors'
import { eligibleExternalContact, assignmentError, moveTaskProject } from '../lib/taskAssignment'
import InternalAssigneeSelect from './InternalAssigneeSelect'
import LinkedRecordSelect from './LinkedRecordSelect'
import BusinessSelect from './BusinessSelect'
import { taskTreeRows } from '../lib/taskTree'
import TaskComments from './TaskComments'
import TaskContactAssignment from './TaskContactAssignment'
import TaskProfessionSelect from './TaskProfessionSelect'
import CreatableSelect, { textChoices } from './CreatableSelect'
import { createTaskStatus, createProfession, createColumnOption } from '../lib/inlineChoices'
import TaskCommentPreview from './TaskCommentPreview'
import { isProfessionColumn, taskProfessionIds, taskProfessionName, withTaskProfession, taskColumnChoices } from '../lib/taskProfession'
import { jerusalemInstant, taskDeadlineFields, isTaskOverdue } from '../lib/taskTime'
import TaskDetails from './TaskDetails'
import ProfessionPicker from './ProfessionPicker'
import BusinessRecordPicker from './BusinessRecordPicker'
import { resizeTaskColumn, percentageTaskColumns, taskTableMinWidth, visibleTaskColumns } from '../lib/taskColumns'
import DisplaySettings, { DisplayContext } from './DisplaySettings'
import { orderedColumns, reorderColumn } from '../lib/columnOrder'
import { useColumnReorder } from './ColumnReorder'
import { TaskDeliveryStatus } from './TaskNotifications'
import { CategoryManager } from './Categories'
import MeetingSummaries from './MeetingSummaries'
import DeleteButton from './RecordDelete'
import { Fragment, useContext, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Mail, Plus, Settings2 } from 'lucide-react'
import type { ChecklistTemplateItem, Priority, Task, TaskColumn, Workspace } from '../types'
import type { AreaPermissions } from '../lib/permissions'
import { Chip, Field, Modal, dateInput, dateLabel, nowIso, uid } from './common'

type Props = {
  canCreateContacts?: boolean
  canCreateProjects?: boolean
  canSendMail?: boolean
  canUploadFiles?: boolean
  canInviteExternal?: boolean
  orgId: string
  workspace: Workspace
  setWorkspace: React.Dispatch<React.SetStateAction<Workspace>>
  projectId?: string
  onEmail?: (task: Task) => void
  canEdit?: boolean
  permissions?: AreaPermissions
  focusTaskId?: string | null
  attentionOnly?: boolean
  onClearAttention?: () => void
  canEditProject?: boolean
  startCreating?: boolean
  onProject?: (id: string) => void
  onCreateReportFromTasks?: (taskIds: string[], options: { title: string; templateId: string; periodStart?: string; periodEnd?: string }) => void
  onContact?: (id: string) => void
}

type TaskView = 'active' | 'archive'

const COMPLETED_STATUSES = ['בוצע', 'סגור']
// Status changes are immediately available to external users; completion metadata
// is normalized by the server after save and can briefly retain its old value.
export const isCompleted = (task: Task) => COMPLETED_STATUSES.includes(task.status) || (!task.status && Boolean(task.completedAt))

const fieldValue = (task: Task, column: TaskColumn, workspace?: Workspace) => {
  if (workspace && (column.key === '__categories' || isProfessionColumn(column))) return taskProfessionName(task,workspace)
  if (column.key.startsWith('custom.')) return task.custom?.[column.key.slice(7)] || ''
  return String((task as unknown as Record<string, unknown>)[column.key] ?? '')
}

export default function TaskBoard({ canUploadFiles = false, canInviteExternal = false, workspace, setWorkspace, projectId, onEmail, onProject, onContact, canEdit = true, permissions, focusTaskId, attentionOnly = false, onClearAttention, startCreating = false, orgId, canEditProject = false, canCreateProjects = false, canCreateContacts = false, canSendMail = false, onCreateReportFromTasks }: Props) {
  const TASK_COLOR_OPTIONS = useTaskColors()
  const taskColor = (id?:string) => resolveTaskColor(id,TASK_COLOR_OPTIONS)
  const taskPermissions: AreaPermissions = permissions || { view: true, create: canEdit, edit: canEdit, status: canEdit, delete: canEdit }
  const canCreate = taskPermissions.create
  const canUpdate = taskPermissions.edit
  const canStatus = taskPermissions.status || taskPermissions.edit
  const canDelete = taskPermissions.delete
  const [commentTask, setCommentTask] = useState<Task | null>(null)
  const [tableSettings,setTableSettings] = useState(false)
  const [allColumns,setAllColumns] = useState(false)
  const [contactTask, setContactTask] = useState<Task | null>(null)
  const [editingTemplates,setEditingTemplates]=useState(false)
  const [detailsTab,setDetailsTab]=useState<'details'|'mail'>('details')
  const [notifyId,setNotifyId]=useState('')
  const [scheduleDelivery,setScheduleDelivery]=useState(false)
  const [detailsId, setDetailsId] = useState(''); const [newProjectId, setNewProjectId] = useState(projectId || ''); const [newContactId, setNewContactId] = useState(''); const [newProfession, setNewProfession] = useState('')
  const tableRef = useRef<HTMLDivElement>(null)
  const [columnFilters, setColumnFilters] = useState<Record<string, string>>({})
  const [scheduleError, setScheduleError] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')
  const { groupBy, density, taskColumnOrder, hiddenTaskColumns, update: updateDisplay } = useContext(DisplayContext)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('הכל')
  const [projectFilter, setProjectFilter] = useState('הכל')
  const [addressFilter, setAddressFilter] = useState('')
  const [assigneeFilter, setAssigneeFilter] = useState('הכל')
  const [assigneeKind, setAssigneeKind] = useState('all')
  const [colorFilter, setColorFilter] = useState('הכל')
  const [priorityFilter, setPriorityFilter] = useState('הכל')
  const [clientFilter, setClientFilter] = useState('הכל')
  const [dateField, setDateField] = useState<'start' | 'due' | 'follow' | 'created' | 'completed'>('due')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [view, setView] = useState<TaskView>('active')
  const [creatingFor, setCreatingFor] = useState<{ parentId?: string } | null>(startCreating && canCreate ? {} : null)
  useEffect(()=>{if(creatingFor){setScheduleError('');setNewContactId('');setNewProfession('');const parent=workspace.tasks.find(task=>task.id===creatingFor.parentId);setNewProjectId(parent?.projectId || projectId || (projectFilter!=='הכל'&&projectFilter!=='__none__'?projectFilter:''))}},[creatingFor])
  const [creatingTaskReport, setCreatingTaskReport] = useState(false)
  const [taskReportTitle, setTaskReportTitle] = useState('')
  const [periodStart, setPeriodStart] = useState('')
  const [periodEnd, setPeriodEnd] = useState('')
  const [taskReportTemplate, setTaskReportTemplate] = useState('')
  const availableColumns = useMemo(() => orderedColumns(visibleTaskColumns(workspace.taskColumns, projectId), taskColumnOrder), [workspace.taskColumns, projectId, taskColumnOrder])
  const visibleColumns = useMemo(() => percentageTaskColumns(availableColumns.filter(column => !hiddenTaskColumns.includes(column.key))).map(column => ({ ...column, options: taskColumnChoices(column, workspace) })), [availableColumns, hiddenTaskColumns, workspace.categories])
  const columnReorder = useColumnReorder(visibleColumns, columns => updateDisplay({ taskColumnOrder: [...columns.map(column => column.key), ...taskColumnOrder.filter(key => !columns.some(column => column.key === key))] }))
  const activeCount = workspace.tasks.filter((task) => {
    if (projectId && task.projectId !== projectId) return false
    return !isCompleted(task)
  }).length
  const archivedCount = workspace.tasks.filter((task) => {
    if (projectId && task.projectId !== projectId) return false
    return isCompleted(task)
  }).length

  const filteredTasks = workspace.tasks.filter((task) => {
    if (Object.entries(columnFilters).some(([key, value]) => { const column = visibleColumns.find(item => item.key === key); return value && column && !fieldValue(task, column, workspace).toLowerCase().includes(value.toLowerCase()) })) return false
    if (projectId && task.projectId !== projectId) return false
    if (categoryFilter && !taskProfessionIds(task, workspace).includes(categoryFilter)) return false
    if (!projectId && addressFilter.trim()) {
      const projectAddress = workspace.projects.find((project) => project.id === task.projectId)?.address || ''
      if (!projectAddress.toLowerCase().includes(addressFilter.trim().toLowerCase())) return false
    }
    if (!projectId && projectFilter !== 'הכל') {
      if (projectFilter === '__none__' && task.projectId) return false
      if (projectFilter !== '__none__' && task.projectId !== projectFilter) return false
    }
    const external = workspace.team.some(member => member.id === task.assigneeId && member.external)
    if (assigneeKind === 'external' && !external) return false
    if (assigneeKind === 'internal' && (!task.assigneeId || external)) return false
    if (assigneeFilter !== 'הכל') {
      if (assigneeFilter === '__none__' && task.assigneeId) return false
      if (assigneeFilter !== '__none__' && task.assigneeId !== assigneeFilter) return false
    }
    if (colorFilter !== 'הכל') {
      if (colorFilter === '__none__' && task.colorTag) return false
      if (colorFilter !== '__none__' && task.colorTag !== colorFilter) return false
    }
    if (priorityFilter !== 'הכל' && task.priority !== priorityFilter) return false
    if (clientFilter !== 'הכל') {
      const project = workspace.projects.find((item) => item.id === task.projectId)
      const clientIds = project?.clientIds || []
      if (clientFilter === '__none__' && clientIds.length) return false
      if (clientFilter !== '__none__' && !clientIds.includes(clientFilter)) return false
    }
    const selectedDate = dateField === 'start' ? task.startDate : dateField === 'due' ? task.dueDate : dateField === 'follow' ? task.followUpDate : dateField === 'completed' ? task.completedAt?.slice(0, 10) : task.createdAt.slice(0, 10)
    if (dateFrom && (!selectedDate || selectedDate < dateFrom)) return false
    if (dateTo && (!selectedDate || selectedDate > dateTo)) return false
    if (view === 'active' && isCompleted(task)) return false
    if (view === 'archive' && !isCompleted(task)) return false
    if (attentionOnly && !(task.status === 'דורש מעקב' || task.priority === 'דחופה' || (task.followUpDate && new Date(task.followUpDate).getTime() < Date.now()))) return false
    return true
  })

  const matches = (task: Task) => {
    const project = workspace.projects.find((item) => item.id === task.projectId)
    const projectName = project?.name || ''
    const projectAddress = project?.address || ''
    const assigneeName = workspace.team.find((member) => member.id === task.assigneeId)?.name || ''
    const haystack = `${task.title} ${task.description || ''} ${projectName} ${projectAddress} ${assigneeName} ${task.emailTo || ''}`.toLowerCase()
    return (!search || haystack.includes(search.toLowerCase())) && (statusFilter === 'הכל' || task.status === statusFilter)
  }

  const rows = useMemo(() => {
    const result = taskTreeRows(filteredTasks, matches)
    if (groupBy !== 'none') result.sort((a, b) => (groupBy === 'assignee' ? a.task.assigneeId || '' : a.task.projectId || '').localeCompare(groupBy === 'assignee' ? b.task.assigneeId || '' : b.task.projectId || ''))
    return result
  }, [groupBy, filteredTasks, search, statusFilter, workspace.projects, workspace.team])

  const focusedTask = workspace.tasks.find(task => task.id === focusTaskId)
  const focusedTaskAvailable = Boolean(focusedTask)
  useEffect(() => {
    if (!focusTaskId || !focusedTask) return
    const target = focusedTask
    setDetailsTab('details')
    setDetailsId(target.id)
    setColumnFilters({})
    setSearch('')
    setStatusFilter('הכל')
    setAssigneeFilter('הכל')
    setAssigneeKind('all')
    setCategoryFilter('')
    setColorFilter('הכל')
    setPriorityFilter('הכל')
    setClientFilter('הכל')
    setDateFrom('')
    setDateTo('')
    setProjectFilter('הכל')
    setAddressFilter('')
    setView(isCompleted(target) ? 'archive' : 'active')
    const timer = window.setTimeout(() => {
      document.querySelector<HTMLElement>(window.matchMedia('(max-width:600px)').matches ? '.task-mobile-focus' : `[data-task-id="${CSS.escape(focusTaskId)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' })
    }, 60)
    return () => window.clearTimeout(timer)
  }, [focusTaskId, focusedTaskAvailable])

  const updateTask = (id: string, patch: Partial<Task>) => setWorkspace((current) => ({
    ...current,
    tasks: current.tasks.map((task) => task.id === id ? { ...task, ...patch } : task),
  }))

  const updateTaskStatus = (id: string, status: string) => setWorkspace((current) => ({
    ...current,
    tasks: current.tasks.map((task) => task.id === id ? {
      ...task,
      status,
      ...(canUpdate ? { completedAt: COMPLETED_STATUSES.includes(status) ? (task.completedAt || nowIso()) : undefined } : {}),
    } : task),
  }))

  const toggleTaskCompleted = (task: Task, complete: boolean) => setWorkspace((current) => {
    const completedStatus = current.taskStatuses.includes('בוצע') ? 'בוצע' : current.taskStatuses.includes('סגור') ? 'סגור' : 'בוצע'
    const restoreStatus = current.taskStatuses.find((status) => !COMPLETED_STATUSES.includes(status)) || 'בטיפול'
    return {
      ...current,
      taskStatuses: current.taskStatuses.includes(completedStatus) || !canUpdate ? current.taskStatuses : [...current.taskStatuses, completedStatus],
      tasks: current.tasks.map((item) => item.id === task.id ? {
        ...item,
        status: complete ? completedStatus : restoreStatus,
        ...(canUpdate ? { completedAt: complete ? nowIso() : undefined } : {}),
      } : item),
    }
  })

  const changeTaskProject = (id: string, nextProjectId?: string) => {
    try { const next=moveTaskProject(workspace,id,nextProjectId);setWorkspace(next);setScheduleError('') }
    catch(error){setScheduleError((error as Error).message)}
  }

  const submitTask = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const parentId = creatingFor?.parentId
    const parent = parentId ? workspace.tasks.find((task) => task.id === parentId) : undefined
    const selectedProjectId = String(data.get('projectId') || '') || undefined
    const chosenProjectId = parent?.projectId || projectId || selectedProjectId
    const status = String(data.get('status') || workspace.taskStatuses[0] || 'טרם התחיל')
    const task: Task = {
      id: uid('task'),
      projectId: chosenProjectId,
      parentId,
      categoryIds: [],
      title: String(data.get('title') || '').trim(),
      description: String(data.get('description') || '').trim() || undefined,
      assigneeId: String(data.get('assigneeId') || '') || undefined,
      externalContactId: newContactId || undefined,
      status,
      priority: String(data.get('priority') || 'רגילה') as Priority,
      scheduledTime: String(data.get('scheduledTime') || '') || undefined,
      startDate: String(data.get('startDate') || '') || undefined,
      dueDate: String(data.get('dueDate') || '') || undefined,
      followUpDate: String(data.get('followUpDate') || '') || undefined,
      emailTo: String(data.get('emailTo') || '') || undefined,
      colorTag: String(data.get('colorTag') || '') || undefined,
      custom: Object.fromEntries(workspace.taskColumns.filter(column => column.key.startsWith('custom.')).map(column => [column.key.slice(7), String(data.get(column.key) || '')])),
      order: workspace.tasks.length + 1,
      createdAt: nowIso(),
      completedAt: COMPLETED_STATUSES.includes(status) ? nowIso() : undefined,
    }
    if (!task.title) return
    if (!eligibleExternalContact(workspace,chosenProjectId,newContactId)) { setScheduleError(assignmentError); return }
    try { Object.assign(task, taskDeadlineFields(task.dueDate, String(data.get('dueTime') || ''), workspace.settings.timeZone)); if (task.scheduledTime) jerusalemInstant(task.startDate || task.dueDate || task.followUpDate || '', task.scheduledTime) } catch (error) { setScheduleError((error as Error).message); return }
    setScheduleError('')
    const profession = String(data.get('taskProfession') || '')
    setWorkspace((current) => ({ ...current, tasks: [...current.tasks, withTaskProfession(task, profession, current)] }))
    if(data.get('notifyExternal')){setNotifyId(task.id);setDetailsId(task.id)}
    setCreatingFor(null)
    setNewContactId(''); setNewProfession('')
    setView(isCompleted(task) ? 'archive' : 'active')
  }

  const removeTask = (id: string) => {
    setWorkspace((current) => {
      const remove = new Set<string>([id])
      let changed = true
      while (changed) {
        changed = false
        current.tasks.forEach((task) => {
          if (task.parentId && remove.has(task.parentId) && !remove.has(task.id)) {
            remove.add(task.id)
            changed = true
          }
        })
      }
      return { ...current, tasks: current.tasks.filter((task) => !remove.has(task.id)) }
    })
  }

  const applyTemplate = (items: ChecklistTemplateItem[]) => {
    if (!projectId) return
    const created: Task[] = []
    const build = (list: ChecklistTemplateItem[], parentId?: string) => list.forEach((item) => {
      const id = uid('task')
      created.push({
        id,
        projectId,
        parentId,
        title: item.title,
        professionId:item.professionId,
        status: workspace.taskStatuses[0] || 'טרם התחיל',
        priority: 'רגילה',
        custom: {},
        order: workspace.tasks.length + created.length + 1,
        createdAt: nowIso(),
      })
      if (item.children?.length) build(item.children, id)
    })
    build(items)
    setWorkspace((current) => ({ ...current, tasks: [...current.tasks, ...created] }))
  }

  const editCell = (task: Task, column: TaskColumn, value: string) => {
    if (['scheduledTime', 'startDate', 'dueDate', 'followUpDate'].includes(column.key)) {
      const next = { ...task, [column.key]: value }
      try { if (next.scheduledTime) jerusalemInstant(next.startDate || next.dueDate || next.followUpDate || '', next.scheduledTime) } catch (error) { setScheduleError((error as Error).message); return }
      setScheduleError('')
    }
    if (column.key === 'dueDate') {
      try { updateTask(task.id, taskDeadlineFields(value, value ? task.dueTime : undefined, task.dueTimeZone || workspace.settings.timeZone)) } catch (error) { setScheduleError((error as Error).message) }; return
    }
    if (column.key === 'status') {
      updateTaskStatus(task.id, value)
      return
    }
    if (column.key.startsWith('custom.')) {
      const key = column.key.slice(7)
      updateTask(task.id, { custom: { ...task.custom, [key]: value } })
    } else {
      updateTask(task.id, { [column.key]: value } as Partial<Task>)
    }
  }

  const selectedParent = creatingFor?.parentId ? workspace.tasks.find((task) => task.id === creatingFor.parentId) : undefined
  const defaultProjectId = selectedParent?.projectId || projectId || (projectFilter !== 'הכל' && projectFilter !== '__none__' ? projectFilter : '')

  return <div className="task-board-wrap">
    {focusTaskId && (() => { const task = workspace.tasks.find(item => item.id === focusTaskId); return task && <section className="card task-mobile-focus" aria-label="המשימה שנבחרה"><h2>{task.title}</h2><p>{workspace.projects.find(project => project.id === task.projectId)?.name} · {task.dueDate ? dateLabel(task.dueDate) : 'ללא יעד'}</p><label>סטטוס המשימה שנבחרה<select aria-label="סטטוס המשימה שנבחרה" disabled={!canStatus} value={task.status} onChange={event => updateTaskStatus(task.id,event.target.value)}>{workspace.taskStatuses.map(status => <option key={status}>{status}</option>)}</select></label>{task.description && <p>{task.description}</p>}</section> })()}
    <div className="page-action-row"><button type="button" className="secondary" aria-pressed={allColumns} onClick={()=>setAllColumns(value=>!value)}>{allColumns?'תצוגה ממוקדת':'כל העמודות בטבלה'}</button><button type="button" className="secondary" onClick={()=>setTableSettings(true)}><Settings2/> התאמת טבלת משימות</button></div>
    {tableSettings&&<Modal title="התאמת טבלת משימות" wide onClose={()=>setTableSettings(false)}><DisplaySettings workspace={workspace} setWorkspace={setWorkspace} canViewTasks={taskPermissions.view} canEditTasks={canUpdate} canCreateTasks={canCreate} canDeleteTasks={canDelete}/></Modal>}
    {attentionOnly && <div className="attention-filter-banner" role="status"><strong>מציג רק נושאים שדורשים טיפול</strong>{onClearAttention && <button type="button" className="secondary" onClick={onClearAttention}>הצגת כל המשימות</button>}</div>}
    <div className="task-view-tabs" role="tablist" aria-label="תצוגת משימות">
      <button type="button" role="tab" aria-selected={view === 'active'} className={view === 'active' ? 'active' : ''} onClick={() => setView('active')}>משימות פעילות <span>{activeCount}</span></button>
      <button type="button" role="tab" aria-selected={view === 'archive'} className={view === 'archive' ? 'active' : ''} onClick={() => setView('archive')}>משימות שהושלמו <span>{archivedCount}</span></button>
    </div>

    {(canUpdate || canCreate) && <div className="task-edit-banner"><div className="task-edit-banner-copy"><span className="task-edit-icon"><Settings2 /></span><div><strong>עריכת משימות</strong><span>{canUpdate ? 'אפשר ללחוץ ולערוך ישירות שם, סטטוס, אחראי, תאריכים ושאר השדות בטבלה.' : 'ניתן ליצור משימות חדשות.'}</span></div></div>{canCreate && <button type="button" className="primary board-create-button prominent" onClick={() => setCreatingFor({})}><Plus /> משימה חדשה</button>}</div>}

    {canUpdate && <TaskDeliveryStatus orgId={orgId} />}
    <div className="toolbar task-overview-counts">{(() => { const all = workspace.tasks.filter(task => !projectId || task.projectId === projectId); const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); return <><span>סה״כ: {all.length}</span><span>פתוחות: {all.filter(task => !isCompleted(task)).length}</span><span>בטיפול: {all.filter(task => task.status === 'בטיפול').length}</span><span>הושלמו: {all.filter(isCompleted).length}</span><span>באיחור: {all.filter(task => isTaskOverdue(task, new Date(), workspace.settings.timeZone)).length}</span></> })()}</div>
    {canUpdate && <CategoryManager workspace={workspace} setWorkspace={setWorkspace} projectId={projectId && canEditProject ? projectId : undefined} canEdit={canUpdate} canDelete={canDelete} />}
    {projectId && <details className="task-meeting-tools" open={selectedIds.length>0}><summary>סיכומי פגישה · {selectedIds.length} משימות נבחרו</summary><MeetingSummaries orgId={orgId} canUploadFiles={canUploadFiles} workspace={workspace} setWorkspace={setWorkspace} projectId={projectId} selectedTaskIds={selectedIds.filter(id => rows.some(row => row.task.id === id))} canEdit={canCreate && canUpdate} canDelete={canDelete} /></details>}
    {projectId && onCreateReportFromTasks && selectedIds.some((id) => rows.some((row) => row.task.id === id)) && <button className="secondary" type="button" onClick={() => {
      setTaskReportTitle(`דוח משימות - ${workspace.projects.find((project) => project.id === projectId)?.name || ''}`)
      setCreatingTaskReport(true)
    }}>יצירת טיוטת דוח פיקוח מהמשימות שנבחרו</button>}
    {projectId && creatingTaskReport && onCreateReportFromTasks && <Modal wide title="דוח פיקוח ממשימות הפרויקט" onClose={() => setCreatingTaskReport(false)}>
      <form className="form-grid" onSubmit={(event) => {
        event.preventDefault()
        const taskIds = selectedIds.filter((id) => rows.some((row) => row.task.id === id))
        if (!taskIds.length) { setCreatingTaskReport(false); return }
        onCreateReportFromTasks(taskIds, { title: taskReportTitle, templateId: taskReportTemplate, periodStart, periodEnd })
        setCreatingTaskReport(false)
      }}>
        <p>ייווצר דוח טיוטה ניתן לעריכה. רק המשימות המסומנות יועתקו; המשימות המקוריות לא ישונו. יש לבדוק את הממצאים לפני שליחת הדוח.</p>
        <Field label="כותרת דוח"><input required value={taskReportTitle} onChange={(event) => setTaskReportTitle(event.target.value)} /></Field>
        <Field label="תבנית"><LinkedRecordSelect family="report_template" label="תבנית דוח" workspace={workspace} setWorkspace={setWorkspace} value={taskReportTemplate} onValueChange={setTaskReportTemplate} emptyOption={{value:"",label:"ברירת המחדל של הפרויקט"}} /></Field>
        <Field label="תחילת תקופת הדיווח"><input type="date" value={periodStart} onChange={event => setPeriodStart(event.target.value)} /></Field><Field label="סיום תקופת הדיווח"><input type="date" min={periodStart || undefined} value={periodEnd} onChange={event => setPeriodEnd(event.target.value)} /></Field><p>התבנית היא טיוטה לעריכה ולאישור מקצועי. התקופה מתארת את הדוח; רק המשימות המסומנות ייכללו.</p><p>{selectedIds.filter((id) => rows.some((row) => row.task.id === id)).length} משימות נבחרו:</p>
        <ul>{selectedIds.filter((id) => rows.some((row) => row.task.id === id)).map((id) => <li key={id}>{workspace.tasks.find((task) => task.id === id)?.title}</li>)}</ul>
        <div className="form-actions"><button type="button" className="secondary" onClick={() => setCreatingTaskReport(false)}>ביטול</button>
          <button type="submit" className="primary">יצירת טיוטה ופתיחת הדוח</button></div>
      </form>
    </Modal>}
    <FilterDisclosure label={`סינון משימות · ${[search,categoryFilter,statusFilter!=='הכל'?statusFilter:'',projectFilter!=='הכל'?projectFilter:'',addressFilter,assigneeFilter!=='הכל'?assigneeFilter:'',assigneeKind!=='all'?assigneeKind:'',colorFilter!=='הכל'?colorFilter:'',priorityFilter!=='הכל'?priorityFilter:'',clientFilter!=='הכל'?clientFilter:'',dateFrom,dateTo,...Object.values(columnFilters)].filter(Boolean).length} פעילים`}><div className="toolbar board-toolbar">
      <label className="task-filter-field"><span>מקצוע</span><CreatableSelect label="מקצוע" ariaLabel="סינון משימות לפי מקצוע" value={categoryFilter} onValueChange={setCategoryFilter} emptyOption={{value:"",label:"כל המקצועות"}} options={workspace.categories.map(category=>({value:category.id,label:category.name}))} onCreate={canCreate && canUpdate ? name=>{const id=uid("category");setWorkspace(current=>createProfession(current,name,id));return id} : undefined} /></label>

      <label className="task-filter-field toolbar-grow"><span>חיפוש</span><input className="search-input" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="משימה, פרויקט, כתובת, אחראי או מייל" aria-label="חיפוש משימות" /></label>
      {!projectId && <label className="task-filter-field address-task-filter"><span>כתובת</span><input value={addressFilter} onChange={(e) => setAddressFilter(e.target.value)} placeholder="רחוב, עיר או כתובת" aria-label="סינון משימות לפי כתובת פרויקט" /></label>}
      {!projectId && <label className="task-filter-field"><span>פרויקט</span><LinkedRecordSelect family="project" label="פרויקט" ariaLabel="סינון לפי פרויקט" workspace={workspace} setWorkspace={setWorkspace} value={projectFilter} onValueChange={setProjectFilter} emptyOption={{value:"הכל",label:"כל הפרויקטים"}} additionalOptions={[{value:"__none__",label:"ללא פרויקט"}]} /></label>}
      <label className="task-filter-field"><span>סטטוס</span><CreatableSelect label="סטטוס" ariaLabel="סינון לפי סטטוס" value={statusFilter} onValueChange={setStatusFilter} emptyOption={{value:"הכל",label:"הכל"}} options={textChoices(workspace.taskStatuses)} onCreate={canCreate && canUpdate ? name=>{setWorkspace(current=>createTaskStatus(current,name));return name} : undefined} /></label>
      <label className="task-filter-field"><span>אחראי</span><select aria-label="סינון לפי אחראי" value={assigneeFilter} onChange={(e) => setAssigneeFilter(e.target.value)}><option value="הכל">כל האחראים</option><option value="__none__">ללא אחראי</option>{workspace.team.filter((member) => member.active).map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}</select></label>
      <label className="task-filter-field"><span>סוג אחראי</span><select aria-label="סינון לפי אחראי חיצוני" value={assigneeKind} onChange={event => setAssigneeKind(event.target.value)}><option value="all">כל האחראים</option><option value="external">אחראים חיצוניים</option><option value="internal">אחראים פנימיים</option></select></label>
      <label className="task-filter-field"><span>צבע</span><select aria-label="סינון לפי צבע" value={colorFilter} onChange={(e) => setColorFilter(e.target.value)}><option value="הכל">כל הצבעים</option><option value="__none__">ללא צבע</option>{TASK_COLOR_OPTIONS.filter((item) => item.id).map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
      <label className="task-filter-field"><span>עדיפות</span><BusinessSelect family="priority" label="עדיפות" ariaLabel="סינון לפי עדיפות" value={priorityFilter} onValueChange={setPriorityFilter} emptyOption={{value:"הכל",label:"הכל"}} legacy={workspace.tasks.map(task => task.priority)} /></label>
      {!projectId && <label className="task-filter-field"><span>לקוח</span><LinkedRecordSelect family="contact" label="לקוח" workspace={workspace} setWorkspace={setWorkspace} value={clientFilter} onValueChange={setClientFilter} emptyOption={{value:"הכל",label:"כל הלקוחות"}} additionalOptions={[{value:"__none__",label:"ללא לקוח"}]} /></label>}
      <label className="task-filter-field"><span>תאריך לפי</span><select value={dateField} onChange={(e) => setDateField(e.target.value as 'start' | 'due' | 'follow' | 'created' | 'completed')}><option value="start">תאריך התחלה</option><option value="due">תאריך סיום</option><option value="follow">מועד מעקב</option><option value="created">תאריך יצירה</option><option value="completed">תאריך השלמה</option></select></label>
      <label className="task-filter-field"><span>מתאריך</span><input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} /></label>
      <label className="task-filter-field"><span>עד תאריך</span><input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} /></label>
      <button type="button" className="secondary compact-filter-clear" onClick={() => { setColumnFilters({}); setSearch(''); setStatusFilter('הכל'); setProjectFilter('הכל'); setAddressFilter(''); setAssigneeFilter('הכל'); setAssigneeKind('all'); setColorFilter('הכל'); setPriorityFilter('הכל'); setClientFilter('הכל'); setDateFrom(''); setDateTo(''); setCategoryFilter('') }}>ניקוי סינון</button>
      {canCreate && <button type="button" className="secondary" onClick={()=>setEditingTemplates(true)}>תבניות משימות</button>}{canCreate && projectId && <label className="task-filter-field"><span>תבנית</span><LinkedRecordSelect family="checklist" label="צ׳ק ליסט" ariaLabel="החלת צ׳ק ליסט" workspace={workspace} setWorkspace={setWorkspace} value="" onValueChange={value => { const template=workspace.checklistTemplates.find(item => item.id===value); if(template) applyTemplate(template.items) }} emptyOption={{value:"",label:"בחירת צ׳ק ליסט"}} /></label>}

    </div>

    </FilterDisclosure>
    {scheduleError && <div className="error-banner" role="alert">{scheduleError}</div>}
    <details className="card"><summary>סינון לפי עמודות מוצגות</summary><div className="toolbar">{visibleColumns.filter(column => !column.key.startsWith('__')).map(column => <label key={column.key}>{column.label}<input aria-label={`סינון עמודה ${column.label}`} value={columnFilters[column.key] || ''} onChange={event => setColumnFilters(current => ({ ...current, [column.key]: event.target.value }))} /></label>)}</div></details>

    <details className="card task-personal-columns"><summary>העמודות שלי</summary><p>גררו את הידית בכותרת עמודה, או התמקדו בה והשתמשו בחצים. הסדר נשמר לחשבון שלכם בדפדפן הזה.</p><div className="toolbar">{availableColumns.map(column => <label key={column.key}><input type="checkbox" aria-label={`הצגת עמודה אישית ${column.label}`} checked={!hiddenTaskColumns.includes(column.key)} disabled={visibleColumns.length === 1 && !hiddenTaskColumns.includes(column.key)} onChange={event => updateDisplay({ hiddenTaskColumns: event.target.checked ? hiddenTaskColumns.filter(key => key !== column.key) : [...hiddenTaskColumns, column.key] })} />{column.label}</label>)}<div className="personal-column-moves">{visibleColumns.map((column,index) => <div key={column.key}><span>{column.label}</span><button type="button" className="secondary" disabled={index===0} aria-label={`הקדמת עמודה אישית ${column.label}`} onClick={() => updateDisplay({taskColumnOrder: reorderColumn(availableColumns,column.key,visibleColumns[index-1].key).map(item=>item.key)})}>↑</button><button type="button" className="secondary" disabled={index===visibleColumns.length-1} aria-label={`איחור עמודה אישית ${column.label}`} onClick={() => updateDisplay({taskColumnOrder: reorderColumn(availableColumns,column.key,visibleColumns[index+1].key).map(item=>item.key)})}>↓</button></div>)}</div><button type="button" className="secondary" onClick={() => updateDisplay({ taskColumnOrder: [], hiddenTaskColumns: [] })}>שחזור תצוגת הארגון</button></div></details>
    {scheduleError && !creatingFor && <p role="alert" className="error-banner">{scheduleError}</p>}<span className="column-reorder-status" role="status" aria-live="polite">{columnReorder.message}</span>
    {!visibleColumns.length && <p className="field-help">כל העמודות מוסתרות. ניתן להציג אותן בהגדרות ← תצוגה.</p>}
    <TaskCards canSelect={!!projectId} rows={rows} workspace={workspace} setWorkspace={setWorkspace} selectedIds={selectedIds} canStatus={canStatus} canEdit={canUpdate} canCreate={canCreate} canDelete={canDelete} onSelect={(id,checked)=>setSelectedIds(current=>checked?[...current,id]:current.filter(value=>value!==id))} onStatus={updateTaskStatus} onAssignee={(id,value)=>updateTask(id,{assigneeId:value || undefined})} onDetails={setDetailsId} onChild={id=>setCreatingFor({parentId:id})} onComments={setCommentTask} onAssignment={setContactTask} onDelete={task=>removeTask(task.id)} />
    <FilterDisclosure initiallyOpen className="task-full-table-disclosure" label="כל העמודות והעריכה המתקדמת">    <div className="toolbar task-scroll-controls" aria-label="ניווט אופקי בטבלה"><button type="button" className="secondary" onClick={() => tableRef.current?.scrollBy({ left: 400, behavior: 'smooth' })}>גלילה ימינה →</button><button type="button" className="secondary" onClick={() => tableRef.current?.scrollBy({ left: -400, behavior: 'smooth' })}>← גלילה שמאלה</button>{onEmail && <label>פתיחת מייל למשימה<BoundedSelect aria-label="פתיחת מייל למשימה" value="" onChange={event => { const task = rows.find(row => row.task.id === event.target.value)?.task; if (task) onEmail(task) }}><option value="">בחירת משימה</option>{rows.map(({ task }) => <option key={task.id} value={task.id}>{task.title}</option>)}</BoundedSelect></label>}</div>
<div className="task-table-hint">עמודות נוספות נמצאות בגלילה בתוך הטבלה. שם המשימה נשאר מעוגן.</div>
    <div ref={tableRef} tabIndex={0} aria-label="טבלת משימות — גלילה אופקית" className={`table-scroll task-table-wrap table-density-${density}`}>
      <table className={`data-table task-table task-table-percent ${allColumns?'task-table-all':'task-table-essential'}`} style={{ minWidth: allColumns?taskTableMinWidth(visibleColumns):960 }}>
        <colgroup>{visibleColumns.map(column => <col key={column.id} style={{ width: `${column.widthPercent}%` }} />)}</colgroup>
        <thead><tr>{visibleColumns.map(column => <th key={column.id} {...columnReorder.dropProps(column.key)} data-column-key={column.key} data-essential={isProfessionColumn(column) || undefined} className={column.key === '__actions' ? 'actions-col' : column.key === '__completed' ? 'complete-col' : column.key === '__color' ? 'color-col' : ''}>{columnReorder.handle(column)}{column.label}{canUpdate && <span role="separator" aria-orientation="vertical" aria-label={`שינוי רוחב עמודה ${column.label}`} aria-valuenow={Math.round(column.widthPercent)} aria-valuemin={1} aria-valuemax={99} tabIndex={0} className="task-column-resizer" onKeyDown={event=>{if(!['ArrowLeft','ArrowRight'].includes(event.key))return;event.preventDefault();const source=percentageTaskColumns(workspace.taskColumns).find(item=>item.id===column.id);if(source)setWorkspace(current=>({...current,taskColumns:resizeTaskColumn(current.taskColumns,column.id,Math.max(1,Math.min(99,source.widthPercent+(event.key==='ArrowLeft'?1:-1))))}))}} onPointerDown={event=>{event.preventDefault();event.stopPropagation();const target=event.currentTarget;target.setPointerCapture(event.pointerId);const x=event.clientX;const columns=workspace.taskColumns;const source=percentageTaskColumns(columns).find(item=>item.id===column.id);const width=tableRef.current?.querySelector('table')?.getBoundingClientRect().width || 1;const move=(next:PointerEvent)=>{if(source)setWorkspace(current=>({...current,taskColumns:resizeTaskColumn(columns,column.id,Math.max(1,Math.min(99,source.widthPercent+(x-next.clientX)/width*100)))}))};const end=()=>{target.removeEventListener('pointermove',move);target.removeEventListener('pointerup',end);target.removeEventListener('pointercancel',end)};target.addEventListener('pointermove',move);target.addEventListener('pointerup',end);target.addEventListener('pointercancel',end)}} />}{column.key === '__select' && <input type="checkbox" aria-label="בחירת כל המשימות המסוננות לסיכום" checked={rows.length > 0 && rows.every(row => selectedIds.includes(row.task.id))} onChange={event => setSelectedIds(event.target.checked ? rows.map(row => row.task.id) : [])} />}</th>)}</tr></thead>
        <tbody>
          {rows.map(({ task, depth }, index) => <Fragment key={task.id}>{groupBy !== 'none' && (index === 0 || (groupBy === 'assignee' ? rows[index - 1].task.assigneeId !== task.assigneeId : rows[index - 1].task.projectId !== task.projectId)) && <tr className="task-group-row"><th colSpan={Math.max(1, visibleColumns.length)}>{groupBy === 'assignee' ? workspace.team.find(member => member.id === task.assigneeId)?.name || 'ללא אחראי' : workspace.projects.find(project => project.id === task.projectId)?.name || 'ללא פרויקט'} · {rows.filter(row => groupBy === 'assignee' ? row.task.assigneeId === task.assigneeId : row.task.projectId === task.projectId).length}</th></tr>}<tr key={task.id} data-task-id={task.id} className={`${task.parentId ? 'subtask-row' : ''} ${isCompleted(task) ? 'completed-row' : ''} ${focusTaskId === task.id ? 'focused-task-row' : ''}`} style={{ borderInlineStartColor: task.colorTag ? taskColor(task.colorTag).hex : 'transparent' }}>
            {visibleColumns.map((column) => <td key={column.id} data-column-key={column.key} data-essential={isProfessionColumn(column) || undefined} className={column.key === '__completed' ? 'complete-cell' : column.key === '__color' ? 'color-cell' : column.key === '__actions' ? 'task-actions-cell' : ''}>
              {column.key === '__select' ? <input type="checkbox" aria-label={`בחירת ${task.title} לסיכום פגישה`} checked={selectedIds.includes(task.id)} onChange={event => setSelectedIds(current => event.target.checked ? [...current, task.id] : current.filter(id => id !== task.id))} />
                : column.key === '__categories' || isProfessionColumn(column) ? <TaskProfessionSelect task={task} workspace={workspace} setWorkspace={setWorkspace} canCreate={canCreate && canUpdate} canEditProject={canEditProject} disabled={!canUpdate} />
                : column.key === '__completed' ? <input type="checkbox" aria-label={isCompleted(task) ? `שחזור ${task.title} לאזור הפעיל` : `סימון ${task.title} כבוצעה`} checked={isCompleted(task)} disabled={!canStatus} onChange={(e) => toggleTaskCompleted(task, e.target.checked)} />
                : column.key === '__color' ? <label className="task-color-picker"><span className="color-dot" style={{ backgroundColor: taskColor(task.colorTag).hex }} /><TaskColorSelect label="צבע" ariaLabel={`צבע קטלוג עבור ${task.title}`} disabled={!canUpdate} value={task.colorTag || ''} onValueChange={value => updateTask(task.id, { colorTag: value || undefined })}/></label>
                : column.key === '__project' ? <div className="task-project-cell"><CreatableSelect className="cell-input" label="פרויקט" ariaLabel={`פרויקט עבור ${task.title}`} disabled={!canUpdate} value={task.projectId || ''} onValueChange={value => changeTaskProject(task.id, value || undefined)} emptyOption={{ value: '', label: 'ללא פרויקט' }} options={workspace.projects.map(project => ({ value: project.id, label: `${project.name} — ${project.address || 'כתובת חסרה'}` }))} extraFields={[{ key: 'address', label: 'כתובת הפרויקט', required: true }]} onCreate={canCreateProjects && canUpdate ? (name, details) => { const id = uid('project'); setWorkspace(current => ({ ...current, projects: [...current.projects, { id, name, address: details.address.trim(), clientIds: [], status: 'בתכנון', progress: 0, createdAt: nowIso() }] })); return id } : undefined} />{task.projectId && onProject && <button type="button" className="text-button" onClick={() => onProject(task.projectId!)}>פתיחה</button>}</div>
                : column.key === '__actions' ? (<details className="task-action-disclosure"><summary>פעולות</summary><div className="task-row-actions"><button type="button" className="secondary" onClick={() => setDetailsId(task.id)}>פרטי משימה ומייל</button><button className="secondary" onClick={() => setCommentTask(task)}>תגובות</button>{canUpdate && <button className="secondary" onClick={() => setContactTask(task)}>הקצאה לאיש קשר</button>}{canCreate && <button type="button" className="secondary task-action-btn" onClick={() => setCreatingFor({ parentId: task.id })}><Plus /> תת-משימה</button>}{canDelete && <DeleteButton message={`למחוק את המשימה "${task.title}" וכל תתי-המשימות שלה?`} onConfirm={() => removeTask(task.id)} />}</div></details>)
                : column.key === 'title' ? <div><input className="cell-input task-title-input" disabled={!canUpdate} aria-label="שם משימה" style={{ paddingInlineStart: 8 + Math.min(depth, 8) * 22 }} value={task.title} onChange={(e) => updateTask(task.id, { title: e.target.value })} />{task.completedAt && <small className="task-completion-meta">הושלם: {dateLabel(task.completedAt)}{task.completedBy && ` · ${workspace.team.find(member => member.id === task.completedBy)?.name || 'משתתף חיצוני'}`}</small>}<TaskCommentPreview orgId={orgId} taskId={task.id} workspace={workspace} onOpen={() => setCommentTask(task)} />{task.sourceEmail && <button type="button" className="text-button task-completion-meta" onClick={() => {setDetailsTab('mail');setDetailsId(task.id)}}>{task.sourceEmail.subject || "התכתבות מקורית"}{task.sourceEmail.from ? ` · ${task.sourceEmail.from}` : ""}</button>}</div>
                : column.type === 'status' ? <CreatableSelect label="סטטוס" ariaLabel={`${column.label} עבור ${task.title}`} className="cell-input" disabled={!canStatus} value={fieldValue(task, column, workspace)} onValueChange={value => editCell(task, column, value)} options={textChoices(workspace.taskStatuses)} onCreate={canCreate && canUpdate ? (name) => { setWorkspace(current => createTaskStatus(current, name)); return name } : undefined} />
                : column.type === 'member' ? <InternalAssigneeSelect workspace={workspace} setWorkspace={setWorkspace} className="cell-input" disabled={!canUpdate} ariaLabel={`${column.label} עבור ${task.title}`} value={fieldValue(task, column, workspace)} onValueChange={value => editCell(task, column, value)} />
                : column.type === 'time' ? <input className="cell-input" type="time" disabled={!canUpdate} aria-label={`${column.label} עבור ${task.title}`} value={fieldValue(task, column, workspace)} onChange={event => editCell(task, column, event.target.value)} />
                : column.options !== undefined ? <CreatableSelect label={column.label} ariaLabel={`${column.label} עבור ${task.title}`} className="cell-input" disabled={!canUpdate} value={fieldValue(task, column, workspace)} onValueChange={value => editCell(task, column, value)} emptyOption={{ value: '', label: 'ללא' }} options={textChoices(column.options)} onCreate={canCreate && canUpdate ? (name) => { setWorkspace(current => createColumnOption(current, column.id, name)); return name } : undefined} />
                : column.type === 'date' ? <div className="task-deadline-cell"><input className="cell-input" disabled={!canUpdate} aria-label={`${column.label} עבור ${task.title}`} type="date" value={dateInput(fieldValue(task, column, workspace))} onChange={(e) => editCell(task, column, e.target.value)} />{column.key === 'dueDate' && <input type="time" className="cell-input" disabled={!canUpdate || !task.dueDate} aria-label={`שעת יעד עבור ${task.title}`} value={task.dueTime || ''} onChange={event => { try { updateTask(task.id, taskDeadlineFields(task.dueDate, event.target.value, task.dueTimeZone || workspace.settings.timeZone)) } catch (error) { setScheduleError((error as Error).message) } }} />}</div>
                : column.type === 'priority' ? <BusinessSelect family="priority" label="עדיפות" className="cell-input" disabled={!canUpdate} ariaLabel={`${column.label} עבור ${task.title}`} value={fieldValue(task, column, workspace)} onValueChange={value => editCell(task,column,value)} legacy={workspace.tasks.map(task => task.priority)} />
                : column.type === 'email' ? <div className="email-cell"><input className="cell-input" disabled={!canUpdate} aria-label={`${column.label} עבור ${task.title}`} type="email" value={fieldValue(task, column, workspace)} onChange={(e) => editCell(task, column, e.target.value)} placeholder="name@example.com" />{onEmail && <button type="button" className="secondary task-action-btn" title="פתיחת התכתבות" aria-label="פתיחת התכתבות" onClick={() => onEmail(task)}><Mail /> מייל</button>}</div>
                : <input className="cell-input" disabled={!canUpdate} aria-label={`${column.label} עבור ${task.title}`} value={fieldValue(task, column, workspace)} onChange={(e) => editCell(task, column, e.target.value)} />}
            </td>)}

          </tr></Fragment>)}
          {focusTaskId && !focusedTaskAvailable && <tr><td colSpan={Math.max(1, visibleColumns.length)} role="status">המשימה אינה זמינה או שאין הרשאה לצפות בה.</td></tr>}
          {!rows.length && <tr><td colSpan={Math.max(1, visibleColumns.length)}><div className="table-empty">{view === 'archive' ? 'אין משימות שהושלמו.' : 'אין משימות פעילות שמתאימות לסינון.'}</div></td></tr>}
        </tbody>
      </table>
    </div>

    </FilterDisclosure>
    {commentTask && <Modal title={`תגובות — ${commentTask.title}`} onClose={() => setCommentTask(null)}><TaskComments team={workspace.team} orgId={orgId} taskId={commentTask.id} canComment={canStatus} /></Modal>}
    {editingTemplates && <TaskTemplates workspace={workspace} setWorkspace={setWorkspace} onClose={()=>setEditingTemplates(false)}/>}
    {contactTask && <TaskContactAssignment task={contactTask} workspace={workspace} setWorkspace={setWorkspace} canCreateContacts={canCreateContacts} orgId={orgId} canInvite={canInviteExternal} onContact={onContact} canSend={canSendMail} onNotify={scheduled=>{setScheduleDelivery(scheduled);setDetailsTab('details');setNotifyId(contactTask.id);setDetailsId(contactTask.id)}} onClose={() => setContactTask(null)} />}
    {detailsId && workspace.tasks.find(task => task.id === detailsId) && <TaskDetails initialTab={detailsTab} task={workspace.tasks.find(task => task.id === detailsId)!} workspace={workspace} setWorkspace={setWorkspace} orgId={orgId} canEdit={canUpdate} canCreateContact={canCreateContacts} canCreateProfession={canCreate} canSendMail={canSendMail} initialNotify={notifyId===detailsId} initialSchedule={notifyId===detailsId && scheduleDelivery} onClose={() => {setDetailsId('');setNotifyId('');setScheduleDelivery(false);setDetailsTab('details')}} />}
    {canCreate && creatingFor && <Modal title={creatingFor.parentId ? 'תת-משימה חדשה' : 'משימה חדשה'} onClose={() => setCreatingFor(null)} wide>
      <form className="form-grid two-col workflow-form" onSubmit={submitTask}>
        {selectedParent && <div className="task-parent-note full"><strong>תת-משימה של:</strong> {selectedParent.title}</div>}
        {!projectId && !selectedParent && <BusinessRecordPicker kind="project" label="פרויקט" name="projectId" workspace={workspace} setWorkspace={setWorkspace} value={newProjectId} onChange={setNewProjectId} canCreate={canCreateProjects} />}
        <Field label="שם המשימה"><input name="title" required autoFocus /></Field>
        <Field label="אחראי פנימי"><InternalAssigneeSelect workspace={workspace} setWorkspace={setWorkspace} name="assigneeId" /></Field>
        <Field label="סטטוס"><CreatableSelect label="סטטוס" name="status" defaultValue={workspace.taskStatuses[0] || 'טרם התחיל'} options={textChoices(workspace.taskStatuses)} onCreate={canCreate && canUpdate ? (name) => { setWorkspace(current => createTaskStatus(current, name)); return name } : undefined} /></Field>
        <Field label="תאריך סיום"><input name="dueDate" type="date" /></Field>
        <ProfessionPicker workspace={workspace} setWorkspace={setWorkspace} projectId={projectId || newProjectId} value={newProfession} onChange={setNewProfession} name="taskProfession" canCreate={canCreate} />
        <Field label="תיאור"><textarea name="description" rows={4} /></Field>
<details className="workflow-advanced full"><summary>פרטים נוספים · תאריכים, אחראי חיצוני ועמודות מותאמות</summary><div className="form-grid two-col">        <BusinessRecordPicker kind="contact" label="איש קשר חיצוני" name="externalContactId" workspace={workspace} setWorkspace={setWorkspace} projectId={selectedParent?.projectId || projectId || newProjectId} value={newContactId} onChange={setNewContactId} canCreate={canCreateContacts} />
        <Field label="עדיפות"><BusinessSelect family="priority" label="עדיפות" legacy={workspace.tasks.map(task => task.priority)} name="priority" defaultValue="רגילה" /></Field>
        <Field label="צבע / קטלוג"><TaskColorSelect label="צבע" name="colorTag" defaultValue=""/></Field>
        <Field label="תאריך תחילת משימה"><input name="startDate" type="date" /></Field>
        <Field label="שעה" hint="השעה חלה על תאריך ההתחלה, או הסיום / המעקב אם לא נקבעה התחלה"><input name="scheduledTime" type="time" /></Field>
        <Field label="שעת יעד" hint={workspace.settings.timeZone || 'Asia/Jerusalem'}><input name="dueTime" type="time" /></Field>
        <Field label="מועד מעקב"><input name="followUpDate" type="date" /></Field>
        <Field label="מייל לקוח"><input name="emailTo" type="email" placeholder="name@example.com" /></Field>
        {workspace.taskColumns.filter(column => column.key.startsWith('custom.') && !isProfessionColumn(column)).map(column => <Field key={column.id} label={column.label}>{column.type === 'priority' ? <BusinessSelect family="priority" label={column.label} name={column.key} emptyOption={{value:'',label:'ללא'}} legacy={workspace.tasks.map(task=>task.custom?.[column.key.slice(7)] || '')} /> : column.type === 'status' ? <CreatableSelect label={column.label} name={column.key} emptyOption={{value:'',label:'ללא'}} options={textChoices(workspace.taskStatuses)} onCreate={canCreate && canUpdate ? name=>{setWorkspace(current=>createTaskStatus(current,name));return name} : undefined} /> : taskColumnChoices(column, workspace) !== undefined ? <CreatableSelect label={column.label} name={column.key} emptyOption={{ value: '', label: 'ללא' }} options={textChoices(taskColumnChoices(column, workspace)!)} onCreate={canCreate && canUpdate ? (name) => { setWorkspace(current => createColumnOption(current, column.id, name)); return name } : undefined} /> : <input name={column.key} />}</Field>)}
        {canSendMail && <label className="full"><input type="checkbox" name="notifyExternal" disabled={!newContactId} /> שליחת הודעה לאחראי החיצוני</label>}</div></details>
        {scheduleError && <p role="alert" className="error-banner full">{scheduleError}</p>}<div className="form-actions full"><button type="button" className="secondary" onClick={() => setCreatingFor(null)}>ביטול</button><button className="primary"><Plus /> יצירת {creatingFor.parentId ? 'תת-משימה' : 'משימה'}</button></div>
      </form>
    </Modal>}
  </div>
}
