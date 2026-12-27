import { useContext, useMemo, useRef, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { Modal } from './common'
import { Search, UserRound, X } from 'lucide-react'
import type { Contact } from '../types'
import { WorkspaceSaveContext } from './WorkspaceSave'
import { normalizeChoice, choiceKey } from '../lib/businessOptions'

type Props = {
  onCreate?: (contact: Contact) => void
  label?: string
  contacts: Contact[]
  selectedIds?: string[]
  defaultSelectedIds?: string[]
  onChange?: (ids: string[]) => void
  onContact?: (id: string) => void
  name?: string
  onCreateContact?: (name: string, email: string) => string
}

export default function ClientMultiPicker({ contacts, selectedIds, defaultSelectedIds = [], onChange, onContact, onCreateContact, name = 'clientIds', label = 'לקוחות' }: Props) {
  const controlled = selectedIds !== undefined
  const [internal, setInternal] = useState(defaultSelectedIds)
  const [query, setQuery] = useState('')
  const [creating, setCreating] = useState(false)
  const [creationError, setCreationError] = useState('')
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  const pending = useRef<{ key: string; id: string } | null>(null)
  const { commit } = useContext(WorkspaceSaveContext)
  const value = controlled ? selectedIds! : internal
  const selected = new Set(value)

  const update = (next: string[]) => {
    if (!controlled) setInternal(next)
    onChange?.(next)
  }

  const toggle = (id: string) => {
    const next = selected.has(id) ? value.filter((item) => item !== id) : [...value, id]
    update(next)
  }

  const createContact = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    event.stopPropagation()
    if (!onCreateContact || busyRef.current) return
    const form = new FormData(event.currentTarget)
    const email = String(form.get('email') || '').trim().toLowerCase()
    busyRef.current = true; setBusy(true); setCreationError('')
    try {
      const name = normalizeChoice(String(form.get('name') || ''))
      // Equal names do not identify a person. Reuse only an explicit email match.
      const existing = email ? contacts.find(contact => contact.email && choiceKey(contact.email) === choiceKey(email)) : undefined
      const key = JSON.stringify([name, email])
      const id = existing?.id || (pending.current?.key === key ? pending.current.id : onCreateContact(name, email))
      if (!id) throw new Error('שמירת איש הקשר נכשלה')
      pending.current = { key, id }
      await commit()
      if (!selected.has(id)) update([...value, id])
      setCreating(false)
      setQuery('')
      setCreationError('')
      pending.current = null
    } catch (error) { setCreationError(error instanceof Error ? error.message : 'שמירת איש הקשר נכשלה') }
    finally { busyRef.current = false; setBusy(false) }
  }

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return contacts.filter((contact) => !q || `${contact.name} ${contact.company || ''} ${contact.email || ''} ${contact.phone || ''}`.toLowerCase().includes(q))
  }, [contacts, query])

  const selectedContacts = value.map((id) => contacts.find((contact) => contact.id === id)).filter(Boolean) as Contact[]

  return <div className="client-multi-picker">
    {value.map((id) => <input key={id} type="hidden" name={name} value={id} />)}
    <div className="client-picker-search"><Search /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="חיפוש לפי שם, חברה, מייל או טלפון" aria-label={`חיפוש ${label}`} /></div>
    {onCreateContact && <button type="button" className="secondary" onClick={() => { setCreationError(''); setCreating(true) }}>+ הוספת פריט חדש</button>}
    {selectedContacts.length > 0 && <div className="client-picker-selected" aria-label={`${label} שנבחרו`}>{selectedContacts.map((contact) => <span className="selected-contact-chip" key={contact.id}><button type="button" onClick={() => onContact ? onContact(contact.id) : toggle(contact.id)}><UserRound /><bdi>{contact.name}</bdi></button><button type="button" aria-label={`הסרת ${contact.name} מהבחירה`} onClick={() => toggle(contact.id)}><X /></button></span>)}</div>}
    <div className="client-picker-list">{filtered.map((contact) => {
      const active = selected.has(contact.id)
      return <label key={contact.id} className={`client-picker-option ${active ? "selected" : ""} ${onContact ? "has-card-action" : ""}`}>
        <input type="checkbox" checked={active} onChange={() => toggle(contact.id)} />
        <span className="client-picker-avatar">{contact.name.slice(0, 2)}</span>
        <span className="client-picker-copy"><strong>{contact.name}</strong><small>{contact.company || contact.email || contact.phone || 'ללא פרטים נוספים'}</small></span>
        <span className="client-picker-state">{active ? 'נבחר' : 'בחירה'}</span>
        {onContact && <button type="button" className="contact-name-link" aria-label={`פתיחת כרטיס ${contact.name}`} onClick={event => { event.preventDefault(); event.stopPropagation(); onContact(contact.id) }}>פתיחת כרטיס</button>}
      </label>
    })}{!filtered.length && <div className="client-picker-empty">לא נמצאו {label} מתאימים.</div>}</div>
    {creating && onCreateContact && createPortal(<Modal title="הוספת איש קשר" onClose={() => { if (!busyRef.current) setCreating(false) }}>
      <form className="form-grid" onSubmit={createContact} dir="rtl">
        <label className="field"><span>שם איש הקשר</span><input name="name" required autoFocus maxLength={100} disabled={busy} /></label>
        <label className="field"><span>מייל (אופציונלי)</span><input name="email" type="email" dir="ltr" /></label>
        {creationError && <p role="alert" className="error-banner">{creationError}</p>}
        <div className="form-actions"><button type="button" className="secondary" disabled={busy} onClick={() => setCreating(false)}>ביטול</button><button className="primary" type="submit" disabled={busy}>{busy ? 'שומר...' : 'הוספה ובחירה'}</button></div>
      </form>
    </Modal>, document.body)}
  </div>
}
