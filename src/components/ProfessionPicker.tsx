import type { Workspace } from '../types'
import { uid } from './common'
import CreatableSelect from './CreatableSelect'
import { useRecordCreation } from './BusinessSelect'
import { createProfession } from '../lib/inlineChoices'
import { choiceKey } from '../lib/businessOptions'

export default function ProfessionPicker({ workspace, setWorkspace, projectId, value, onChange, name, disabled, canCreate = false, label = 'מקצוע' }: { workspace: Workspace; setWorkspace?: React.Dispatch<React.SetStateAction<Workspace>>; projectId?: string; value: string; onChange: (id: string) => void; name?: string; disabled?: boolean; canCreate?: boolean; label?: string }) {
  const permitted = useRecordCreation()
  const projectIds = workspace.projects.find(project => project.id === projectId)?.categoryIds || []
  const options = [...workspace.categories].sort((a,b) => Number(projectIds.includes(b.id)) - Number(projectIds.includes(a.id)) || a.name.localeCompare(b.name, 'he'))
  return <label className="business-picker">{label}<CreatableSelect label="מקצוע" ariaLabel={label} name={name} disabled={disabled} value={value} onValueChange={onChange} emptyOption={{value:'',label:'ללא מקצוע'}} options={options.map(category => ({value:category.id,label:category.name}))}
    onCreate={canCreate && setWorkspace && permitted('tasks') ? name => {
      const id = workspace.categories.find(category => choiceKey(category.name) === choiceKey(name))?.id || uid('category')
      setWorkspace(current => createProfession(current,name,id))
      return id
    } : undefined} /></label>
}
