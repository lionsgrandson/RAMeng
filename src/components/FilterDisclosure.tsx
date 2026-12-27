import { useState, type ReactNode } from 'react'

/** UI state only: filters remain mounted and keep their existing values. */
export default function FilterDisclosure({ children,label='סינון משימות',className='',initiallyOpen=false }: { children: ReactNode;label?:string;className?:string;initiallyOpen?:boolean }) {
  const [open,setOpen] = useState(() => initiallyOpen && (typeof window === 'undefined' || window.matchMedia('(min-width: 601px)').matches))
  return <details className={`task-filter-disclosure ${className}`} open={open} onToggle={event => setOpen(event.currentTarget.open)}><summary>{label}</summary>{children}</details>
}
