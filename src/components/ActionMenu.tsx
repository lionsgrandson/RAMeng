import {useState,type ReactNode} from 'react'
import {createPortal} from 'react-dom'
import {Modal} from './common'
import {DeleteConfirmation} from './RecordDelete'

type MenuControls={close:()=>void;confirmDelete:(message:string,action:()=>void)=>void}
/** A viewport-bounded, portalled action sheet. Never positioned in a clipped card. */
export default function ActionMenu({label,title=label,ariaLabel=label,className='',children}:{label:string;title?:string;ariaLabel?:string;className?:string;children:(controls:MenuControls)=>ReactNode}){
 const [open,setOpen]=useState(false)
 const [pending,setPending]=useState<{message:string;action:()=>void}|null>(null)
 const close=()=>setOpen(false)
 return <div className={`action-menu ${className}`}><button type="button" className="secondary action-menu-trigger" aria-label={ariaLabel} aria-haspopup="dialog" aria-expanded={open} onClick={()=>setOpen(true)}>{label}</button>
 {open&&createPortal(<Modal title={title} onClose={close} variant="actions"><div className="action-sheet-options">{children({close,confirmDelete:(message,action)=>{close();setPending({message,action})}})}</div></Modal>,document.body)}
 {pending&&createPortal(<DeleteConfirmation message={pending.message} onCancel={()=>setPending(null)} onConfirm={()=>{const action=pending.action;setPending(null);action()}}/>,document.body)}
 </div>
}
