import { useState, type ReactNode } from 'react'

/** UI state only: filters remain mounted and keep their existing values. */
export default function FilterDisclosure({ children }: { children: ReactNode }) {
  const [open,setOpen] = useState(() => typeof window === 'undefined' || window.matchMedia('(min-width: 601px)').matches)
  return <details className="task-filter-disclosure" open={open} onToggle={event => setOpen(event.currentTarget.open)}><summary>סינון משימות</summary>{children}</details>
}
