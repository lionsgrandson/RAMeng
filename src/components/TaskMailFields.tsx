import { useState } from 'react'
import type { TaskMailField } from '../lib/taskMailFields'
import { missingTaskMailText, taskMailLine } from '../lib/taskMailFields'

export default function TaskMailFields({fields, text, disabled, onInsert, selectDefaults=true}: {fields:TaskMailField[];text:string;disabled?:boolean;onInsert:(value:string)=>void;selectDefaults?:boolean}) {
  const [selection,setSelection] = useState<string[]>(()=>fields.filter(field=>selectDefaults&&field.selectedByDefault).map(field=>field.id))
  const selected = fields.filter(field=>selection.includes(field.id))
  const addition = missingTaskMailText(selected,text)
  if (!fields.length) return null
  return <details className="task-mail-fields"><summary>פרטי משימה לצירוף למייל</summary><div className="form-grid two-col">{fields.map(field=><label key={field.id}><input type="checkbox" checked={selection.includes(field.id)} disabled={disabled} onChange={event=>setSelection(current=>event.target.checked?[...current,field.id]:current.filter(id=>id!==field.id))}/>{field.label}</label>)}</div><div dir="rtl" aria-label="תצוגה מקדימה של פרטי המשימה"><strong>תצוגה מקדימה</strong><pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{selected.map(taskMailLine).join('\n') || 'לא נבחרו פרטים לצירוף'}</pre></div><button type="button" className="secondary" disabled={disabled||!addition} onClick={()=>onInsert(addition)}>הוספת הפרטים שנבחרו</button></details>
}
