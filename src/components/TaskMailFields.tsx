import { useState } from 'react'
import type { TaskMailField } from '../lib/taskMailFields'
import { missingTaskMailText } from '../lib/taskMailFields'

export default function TaskMailFields({fields, text, disabled, onInsert, selectDefaults=true}: {fields:TaskMailField[];text:string;disabled?:boolean;onInsert:(value:string)=>void;selectDefaults?:boolean}) {
  const [selection,setSelection] = useState<string[]>(()=>fields.filter(field=>selectDefaults&&field.selectedByDefault).map(field=>field.id))
  const addition = missingTaskMailText(fields.filter(field=>selection.includes(field.id)),text)
  if (!fields.length) return null
  return <details className="task-mail-fields"><summary>פרטי משימה לצירוף למייל</summary><div className="form-grid two-col">{fields.map(field=><label key={field.id}><input type="checkbox" checked={selection.includes(field.id)} disabled={disabled} onChange={event=>setSelection(current=>event.target.checked?[...current,field.id]:current.filter(id=>id!==field.id))}/>{field.label}</label>)}</div><button type="button" className="secondary" disabled={disabled||!addition} onClick={()=>onInsert(addition)}>הוספת הפרטים שנבחרו</button></details>
}
