import { useState } from 'react'
import type { Workspace } from '../types'
import { renameProfession, taskProfessionIds } from '../lib/taskProfession'
import { uid } from './common'
import { addProfession, clientProfessions, importProfessions, professionKey } from '../lib/professions'

export function CategoryPicker({ workspace, projectId, value, onChange, disabled = false }: { workspace: Workspace; projectId?: string; value: string[]; onChange: (ids: string[]) => void; disabled?: boolean }) {
  const project = workspace.projects.find(item => item.id === projectId)
  return <div className="category-picker">{workspace.categories.filter(category => !projectId || !project?.categoryIds?.length || project.categoryIds.includes(category.id) || value.includes(category.id)).map(category => <label key={category.id}><input type="checkbox" disabled={disabled} checked={value.includes(category.id)} onChange={event => onChange(event.target.checked ? [...value, category.id] : value.filter(id => id !== category.id))} />{category.name}</label>)}</div>
}

export function CategoryManager({ workspace, setWorkspace, projectId, canEdit, canDelete = false }: { workspace: Workspace; setWorkspace: React.Dispatch<React.SetStateAction<Workspace>>; projectId?: string; canEdit: boolean; canDelete?: boolean }) {
  const [name, setName] = useState(''); const [error, setError] = useState('')
  const [previewImport, setPreviewImport] = useState(false)
  const project = workspace.projects.find(item => item.id === projectId)
  const add = () => {
    const trimmed = name.trim()
    if (!trimmed || workspace.categories.some(category => professionKey(category.name) === professionKey(trimmed))) { setError('יש להזין שם מקצוע ייחודי'); return }
    const id = uid('category')
    setWorkspace(current => addProfession(current,trimmed,projectId,id).workspace)
    setName(''); setError('')
  }
  return <details className="card category-manager"><summary>{project ? 'בחירת תחומי עבודה לפרויקט' : 'ניהול תחומי עבודה (מקצועות)'}</summary>{error && <p role="alert">{error}</p>}{canEdit && <div className="inline-create"><input placeholder="למשל: חשמל, אדריכלות, קונסטרוקציה" aria-label="שם מקצוע חדש" value={name} onChange={event => setName(event.target.value)} /><button type="button" className="secondary" onClick={add}>הוספת מקצוע</button></div>}
    {canEdit && <><button type="button" className="secondary" onClick={() => setPreviewImport(value => !value)}>ייבוא רשימת הלקוח — {clientProfessions.length} מקצועות</button>{previewImport && <div><p>{clientProfessions.join(' · ')}</p><p>{clientProfessions.filter(name => !workspace.categories.some(category => professionKey(category.name) === professionKey(name))).length} מקצועות חדשים; מקצועות קיימים נשמרים.</p><button type="button" className="primary" onClick={() => { setWorkspace(current => importProfessions(current)); setPreviewImport(false) }}>אישור ייבוא מקצועות</button></div>}</>}
    {workspace.categories.map(category => <div className="inline-create" key={category.id}>{project && <label><input aria-label={`שיוך ${category.name} לפרויקט`} type="checkbox" disabled={!canEdit} checked={project.categoryIds?.includes(category.id) || false} onChange={event => {
      if (!event.target.checked && (workspace.tasks.some(task => task.projectId === projectId && taskProfessionIds(task, workspace).includes(category.id)) || workspace.files.some(file => file.projectId === projectId && file.categoryIds?.includes(category.id)))) { setError('המקצוע משויך למשימות או לקבצים בפרויקט. הסירו קודם את השיוכים.'); return }
      setWorkspace(current => ({ ...current, projects: current.projects.map(item => item.id === projectId ? { ...item, categoryIds: event.target.checked ? [...(item.categoryIds || []), category.id] : item.categoryIds?.filter(id => id !== category.id) } : item) }))
    }} />שיוך לפרויקט זה</label>}<input aria-label={`שם מקצוע ${category.name}`} disabled={!canEdit} defaultValue={category.name} onBlur={event => { const value = event.target.value.trim(); if (!value || workspace.categories.some(item => item.id !== category.id && item.name === value)) { event.target.value = category.name; setError('שם המקצוע חייב להיות ייחודי ולא ריק'); return } if (value !== category.name) setWorkspace(current => renameProfession(current, category.id, value)) }} />{canDelete && <button className="secondary" type="button" onClick={() => {
      // Keep linked records intact. Categories in use can be renamed, but not removed.
      if (workspace.projects.some(item => item.categoryIds?.includes(category.id)) || workspace.tasks.some(item => taskProfessionIds(item, workspace).includes(category.id)) || workspace.files.some(item => item.categoryIds?.includes(category.id))) { setError('המקצוע נמצא בשימוש. אפשר לשנות את שמו.'); return }
      setWorkspace(current => ({ ...current, categories: current.categories.filter(item => item.id !== category.id) }))
    }}>מחיקה</button>}</div>)}
  </details>
}
