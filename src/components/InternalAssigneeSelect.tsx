import type {ComponentProps} from 'react'
import type {Workspace} from '../types'
import CreatableSelect from './CreatableSelect'
import {useBusinessOptions} from './BusinessSelect'
import {uid} from './common'

// A staff record is an assignment label, never an authenticated membership.
// Inviting a system user remains an explicit operation in User Management.
export default function InternalAssigneeSelect({workspace,setWorkspace,label='אחראי פנימי',...props}: Omit<ComponentProps<typeof CreatableSelect>,'options'|'onCreate'|'label'> & {workspace:Workspace;setWorkspace:React.Dispatch<React.SetStateAction<Workspace>>;label?:string}) {
  const {canManageStaff} = useBusinessOptions()
  return <CreatableSelect {...props} missingLabel="אחראי לא זמין" label={label} emptyOption={{value:'',label:'ללא אחראי'}}
    options={workspace.team.filter(member => member.active && (!member.external || member.id === props.value)).map(member => ({value:member.id,label:member.name}))}
    extraFields={[{key:'email',label:'מייל (אופציונלי, לא נשלחת הזמנה)',type:'email'}]}
    onCreate={canManageStaff && !props.disabled ? (name,details) => {
      const email = details.email?.trim().toLowerCase() || ''
      const existing = workspace.team.find(member => !member.external && member.active && (email ? member.email?.toLowerCase() === email : member.name.trim() === name))
      if (existing) return existing.id
      const id = uid('staff')
      setWorkspace(current => ({...current,team:[...current.team,{id,name,email,role:'משרד',active:true,staffOnly:true}]}))
      return id
    } : undefined}/>
}
