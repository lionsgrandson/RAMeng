import { useId, useRef, useState } from 'react'
import type { Contact } from '../types'
import { recipientList } from '../../shared/mailRecipients.js'

export default function RecipientChips({ label, name, value, onChange, contacts = [], excluded = [], disabled = false, required = false }: { label: string; name: string; value: string; onChange: (value: string) => void; contacts?: Contact[]; excluded?: string[]; disabled?: boolean; required?: boolean }) {
  const listId = useId()
  const inputRef=useRef<HTMLInputElement>(null)
  const [input, setInput] = useState('')
  const [error, setError] = useState('')
  const addresses = recipientList(value)
  const commit = () => {
    if (!input.trim()) return
    try {
      const next = recipientList(input)
      const blocked = new Set(excluded.map(address => address.toLowerCase()))
      if (next.some(address => blocked.has(address.toLowerCase()))) throw new Error('הנמען כבר מופיע בשדה אחר')
      onChange(recipientList([...addresses, ...next].join(',')).join(', ')); setInput(''); setError('')
    } catch (error) { setError((error as Error).message); inputRef.current?.setCustomValidity((error as Error).message) }
  }
  return <div className="recipient-field"><label htmlFor={listId}>{label}</label><div className="recipient-chips">
    {addresses.map(address => <span className="recipient-chip" key={address.toLowerCase()}><bdi>{address}</bdi><button type="button" disabled={disabled} aria-label={`הסרת נמען ${address}`} onClick={() => onChange(addresses.filter(item => item !== address).join(', '))}>×</button></span>)}
    <input ref={inputRef} id={listId} aria-label={label} name={`${name}-entry`} type="text" inputMode="email" dir="ltr" disabled={disabled} value={input} list={`${listId}-contacts`} placeholder={addresses.length ? 'הוספת נמען' : 'name@example.com'} required={required && !addresses.length} onChange={event => { setInput(event.target.value); setError(''); event.target.setCustomValidity('') }} onBlur={commit} onKeyDown={event => { if (['Enter', ',', ';', 'Tab'].includes(event.key) && input.trim()) { if (event.key !== 'Tab') event.preventDefault(); commit() } if (event.key === 'Backspace' && !input && addresses.length) onChange(addresses.slice(0, -1).join(', ')) }} onInvalid={event => { if(!event.currentTarget.validationMessage)event.currentTarget.setCustomValidity('יש להוסיף לפחות נמען אחד וללחוץ Enter') }} />
    <datalist id={`${listId}-contacts`}>{contacts.filter(contact => contact.email).map(contact => <option key={contact.id} value={contact.email}>{contact.name}</option>)}</datalist>
    <input type="hidden" name={name} value={value} />
  </div>{error && <small role="alert">{error}</small>}</div>
}
