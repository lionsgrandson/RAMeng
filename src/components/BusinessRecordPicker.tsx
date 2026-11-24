import { useId, useState } from 'react'
import type { Workspace } from '../types'
import { nowIso, uid } from './common'

export default function BusinessRecordPicker({ kind, workspace, setWorkspace, value, onChange, name, label, projectId, canCreate = false, disabled = false, required = false }: { kind: 'contact' | 'project'; workspace: Workspace; setWorkspace?: React.Dispatch<React.SetStateAction<Workspace>>; value: string; onChange: (id: string) => void; name?: string; label: string; projectId?: string; canCreate?: boolean; disabled?: boolean; required?: boolean }) {
  const id = useId(); const [adding, setAdding] = useState(false); const [search, setSearch] = useState(''); const [recordName, setRecordName] = useState(''); const [email, setEmail] = useState(''); const [address, setAddress] = useState(''); const [error, setError] = useState('')
  const project = workspace.projects.find(project => project.id === projectId)
  const relevant = new Set([...(project?.contactIds || []), ...(project?.clientIds || [])])
  const options = kind === 'project' ? workspace.projects : [...workspace.contacts].sort((a,b) => Number(relevant.has(b.id)) - Number(relevant.has(a.id)) || a.name.localeCompare(b.name, 'he'))
  const create = () => {
    if (!recordName.trim() || (kind === 'project' && !address.trim())) { setError(kind === 'project' ? 'יש להזין שם וכתובת לפרויקט' : 'יש להזין שם איש קשר'); return }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { setError('כתובת המייל אינה תקינה'); return }
    const matches = kind === 'contact' ? workspace.contacts.filter(contact => email ? contact.email?.trim().toLowerCase() === email.trim().toLowerCase() : contact.name.trim() === recordName.trim()) : workspace.projects.filter(project => project.name.trim() === recordName.trim())
    if (matches.length > 1) { setError('קיימות רשומות דומות. בחרו רשומה קיימת'); return }
    const recordId = matches[0]?.id || uid(kind)
    setWorkspace?.(current => kind === 'contact' ? { ...current, contacts: matches.length ? current.contacts : [...current.contacts, {id:recordId,name:recordName.trim(),email:email.trim() || undefined,status:'פעיל',tags:[],createdAt:nowIso()}] } : { ...current, projects: matches.length ? current.projects : [...current.projects, {id:recordId,name:recordName.trim(),address:address.trim(),clientIds:[],status:'בתכנון',progress:0,createdAt:nowIso()}] })
    onChange(recordId); setAdding(false); setSearch(''); setError('')
  }
  return <div className="business-picker"><label htmlFor={id}>{label}</label><input aria-label={`חיפוש ${label}`} placeholder="חיפוש..." disabled={disabled} value={search} onChange={event => setSearch(event.target.value)} /><select id={id} name={name} aria-label={label} value={value} disabled={disabled} required={required} onChange={event => { if (event.target.value === '__create__') setAdding(true); else onChange(event.target.value) }}><option value="">ללא שיוך</option>{options.filter(item => item.id === value || `${item.name} ${'email' in item ? item.email : ''} ${'role' in item ? item.role : ''}`.includes(search)).map(item => <option key={item.id} value={item.id}>{item.name}{kind === 'contact' && relevant.has(item.id) ? ' — בפרויקט' : ''}{'role' in item && item.role ? ` · ${item.role}` : ''}</option>)}{canCreate && setWorkspace && <option value="__create__">+ הוספת {kind === 'contact' ? 'איש קשר' : 'פרויקט'} חדש</option>}</select>
    {adding && <div className="inline-record-create"><label>שם<input aria-label="שם הרשומה החדשה" value={recordName} onChange={event => setRecordName(event.target.value)} /></label>{kind === 'contact' ? <label>מייל<input aria-label="מייל איש קשר חדש" type="email" dir="ltr" value={email} onChange={event => setEmail(event.target.value)} /></label> : <label>כתובת<input aria-label="כתובת פרויקט חדש" value={address} onChange={event => setAddress(event.target.value)} /></label>}<button type="button" className="secondary" onClick={create}>הוספה ובחירה</button><button type="button" onClick={() => setAdding(false)}>ביטול</button></div>}{error && <small role="alert">{error}</small>}
  </div>
}
