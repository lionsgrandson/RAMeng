import { useEffect, useRef, useState } from 'react'
import type { TaskMailField } from '../lib/taskMailFields'
import { missingTaskMailText, taskMailLine } from '../lib/taskMailFields'
import { integrationsApi } from '../lib/api'
import { taskMailDefaultIds } from '../../shared/taskMailPreferences.js'

export default function TaskMailFields({fields, text, disabled, onInsert, selectDefaults=true, initialSelection}: {fields:TaskMailField[];text:string;disabled?:boolean;onInsert:(value:string)=>void;selectDefaults?:boolean;initialSelection?:string[]|null}) {
  const [selection,setSelection] = useState<string[]>(()=>selectDefaults ? initialSelection ?? fields.filter(field=>field.selectedByDefault).map(field=>field.id) : [])
  const [savedDefaults,setSavedDefaults] = useState<string[]|null>(initialSelection ?? null)
  const [notice,setNotice] = useState('')
  const [saving,setSaving] = useState(false)
  const touched = useRef(false)
  useEffect(() => {
    if (initialSelection !== undefined) {
      setSavedDefaults(initialSelection)
      if (!touched.current && selectDefaults && initialSelection) setSelection(initialSelection)
      return
    }
    let active = true
    void integrationsApi.taskMailPreferences().then(({fieldIds}) => {
      if (!active) return
      setSavedDefaults(fieldIds)
      if (selectDefaults && !touched.current && fieldIds) setSelection(fieldIds)
    }).catch(() => {})
    return () => { active = false }
  }, [initialSelection, selectDefaults])
  const selected = fields.filter(field=>selection.includes(field.id))
  const addition = missingTaskMailText(selected,text)
  const saveDefaults = async () => {
    setSaving(true); setNotice('')
    // Preserve preferences for fields absent from this task and never auto-include private fields.
    const available = new Set(fields.map(field=>field.id))
    const fieldIds = taskMailDefaultIds.filter(id=>available.has(id) ? selection.includes(id) : savedDefaults?.includes(id))
    try { const result = await integrationsApi.saveTaskMailPreferences(fieldIds); setSavedDefaults(result.fieldIds); setNotice('ברירת המחדל נשמרה') }
    catch { setNotice('לא ניתן לשמור את ברירת המחדל') }
    finally { setSaving(false) }
  }
  if (!fields.length) return null
  return <details className="task-mail-fields"><summary>פרטי משימה לצירוף למייל</summary>
    <div className="form-grid two-col">{fields.map(field=><label key={field.id}><input type="checkbox" checked={selection.includes(field.id)} disabled={disabled} onChange={event=>{touched.current=true;setSelection(current=>event.target.checked?[...current,field.id]:current.filter(id=>id!==field.id))}}/>{field.label}</label>)}</div>
    <div dir="rtl" aria-label="תצוגה מקדימה של פרטי המשימה"><strong>תצוגה מקדימה</strong><pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{selected.map(taskMailLine).join('\n') || 'לא נבחרו פרטי משימה'}</pre></div>
    <button type="button" className="secondary" disabled={disabled||!addition} onClick={()=>onInsert(addition)}>הוספת הפרטים שנבחרו</button>
    <button type="button" className="secondary" disabled={disabled||saving} onClick={()=>void saveDefaults()}>שמירת שדות בסיסיים כברירת מחדל</button>
    {notice && <small role="status">{notice}</small>}
  </details>
}
