import { useId, useState } from 'react'
import type { Workspace } from '../types'
import { addProfession } from '../lib/professions'

export default function ProfessionPicker({ workspace, setWorkspace, projectId, value, onChange, name, disabled, canCreate = false, label = 'מקצוע' }: { workspace: Workspace; setWorkspace?: React.Dispatch<React.SetStateAction<Workspace>>; projectId?: string; value: string; onChange: (id: string) => void; name?: string; disabled?: boolean; canCreate?: boolean; label?: string }) {
  const id = useId(); const [query, setQuery] = useState(''); const [adding, setAdding] = useState(false); const [error, setError] = useState('')
  const projectIds = workspace.projects.find(project => project.id === projectId)?.categoryIds || []
  const options = [...workspace.categories].sort((a, b) => Number(projectIds.includes(b.id)) - Number(projectIds.includes(a.id)) || a.name.localeCompare(b.name, 'he')).filter(category => category.id === value || category.name.includes(query.trim()))
  return <div className="business-picker"><label htmlFor={id}>{label}</label><input aria-label={`חיפוש ${label}`} placeholder="חיפוש מקצוע..." disabled={disabled} value={query} onChange={event => setQuery(event.target.value)} />
    <select id={id} aria-label={label} name={name} disabled={disabled} value={value} onChange={event => { if (event.target.value === '__create__') { setAdding(true); return } onChange(event.target.value) }}><option value="">ללא מקצוע</option>{options.map(category => <option key={category.id} value={category.id}>{category.name}{projectIds.includes(category.id) ? ' — בפרויקט' : ''}</option>)}{canCreate && setWorkspace && <option value="__create__">+ הוספת מקצוע חדש</option>}</select>
    {adding && <div className="inline-create"><input aria-label="שם מקצוע חדש" value={query} onChange={event => setQuery(event.target.value)} /><button type="button" className="secondary" onClick={() => { try { const result = addProfession(workspace, query); setWorkspace?.(current => addProfession(current, query, undefined, result.id).workspace); onChange(result.id); setQuery(''); setAdding(false); setError('') } catch (error) { setError((error as Error).message) } }}>הוספת מקצוע</button><button type="button" onClick={() => setAdding(false)}>ביטול</button></div>}{error && <small role="alert">{error}</small>}
  </div>
}
