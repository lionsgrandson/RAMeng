import type { Workspace } from '../types'
import { nowIso, uid } from './common'
import CreatableSelect from './CreatableSelect'
import { useRecordCreation } from './BusinessSelect'

export default function BusinessRecordPicker({ kind, workspace, setWorkspace, value, onChange, name, label, projectId, canCreate = false, disabled = false, required = false }: { kind: 'contact' | 'project'; workspace: Workspace; setWorkspace?: React.Dispatch<React.SetStateAction<Workspace>>; value: string; onChange: (id: string) => void; name?: string; label: string; projectId?: string; canCreate?: boolean; disabled?: boolean; required?: boolean }) {
  const permitted = useRecordCreation()
  const project = workspace.projects.find(project => project.id === projectId)
  const relevant = new Set([...(project?.contactIds || []), ...(project?.clientIds || [])])
  const records = kind === 'project' ? workspace.projects : workspace.contacts.filter(contact => !projectId || relevant.has(contact.id)).sort((a,b) => a.name.localeCompare(b.name, 'he'))
  const invalid = kind === 'contact' && !!value && !records.some(record => record.id === value)
  return <label className="business-picker">{label}<CreatableSelect label={kind === 'project' ? 'פרויקט' : 'איש קשר'} ariaLabel={label} name={name} value={value} onValueChange={onChange} disabled={disabled} required={required} allowDuplicateNames
    emptyOption={{value:'',label:'ללא שיוך'}} options={[...records.map(record => ({value:record.id,label:`${record.name}${'address' in record ? ` — ${record.address}` : `${record.role ? ` · ${record.role}` : ''}`}`})), ...(invalid ? [{value,label:`${workspace.contacts.find(contact => contact.id === value)?.name || 'איש קשר'} — יש לבחור מחדש`}]:[])]}
    extraFields={kind === 'project' ? [{key:'address',label:'כתובת הפרויקט',required:true}] : [{key:'email',label:'מייל (אופציונלי)',type:'email'}]}
    onCreate={canCreate && setWorkspace && permitted(kind === 'project' ? 'projects' : 'contacts') ? (name, details) => {
      const email = details.email?.trim().toLowerCase()
      const existing = kind === 'contact' && email ? workspace.contacts.find(contact => contact.email?.trim().toLowerCase() === email) : undefined
      if (existing) {
        if (projectId) setWorkspace(current => ({...current,projects:current.projects.map(project => project.id === projectId ? {...project,contactIds:[...new Set([...(project.contactIds || []),existing.id])]} : project)}))
        return existing.id
      }
      const id = uid(kind)
      setWorkspace(current => kind === 'contact' ? {...current,contacts:[...current.contacts,{id,name,email,status:'פעיל',tags:[],createdAt:nowIso()}],projects:projectId ? current.projects.map(project => project.id === projectId ? {...project,contactIds:[...new Set([...(project.contactIds || []),id])]} : project) : current.projects} : {...current,projects:[...current.projects,{id,name,address:details.address.trim(),clientIds:[],status:'בתכנון',progress:0,createdAt:nowIso()}]})
      return id
    } : undefined} /></label>
}
