import type { Task, Workspace } from '../types'
import { taskProfessionIds, withTaskProfession } from '../lib/taskProfession'
import ProfessionPicker from './ProfessionPicker'

export default function TaskProfessionSelect({ task, workspace, setWorkspace, canCreate, disabled, onChange }: { task: Task; workspace: Workspace; setWorkspace?: React.Dispatch<React.SetStateAction<Workspace>>; canCreate?: boolean; disabled?: boolean; onChange: (task: Task) => void }) {
  return <ProfessionPicker label={`מקצוע עבור ${task.title}`} workspace={workspace} setWorkspace={setWorkspace} projectId={task.projectId} value={taskProfessionIds(task,workspace)[0] || ''} canCreate={canCreate} disabled={disabled} onChange={id => {
    onChange(workspace.categories.some(category => category.id === id) || !id ? withTaskProfession(task,id,workspace) : {...task,professionId:id})
  }} />
}
