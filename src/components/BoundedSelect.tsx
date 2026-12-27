import {forwardRef,useRef,useState,type SelectHTMLAttributes} from 'react'
import {createPortal} from 'react-dom'
import {Modal} from './common'

/** Native form/select semantics retained; long record lists use a bounded picker. */
export default forwardRef<HTMLSelectElement,SelectHTMLAttributes<HTMLSelectElement>>(function BoundedSelect(props,forwardedRef){
 const element=useRef<HTMLSelectElement|null>(null),[open,setOpen]=useState(false),[query,setQuery]=useState('')
 const enhanced=()=>!!element.current&&([...element.current.options].some(option=>option.text.length>26)||element.current.options.length>12)
 const show=()=>{if(props.disabled||!enhanced())return false;element.current?.focus();setQuery('');setOpen(true);return true}
 const options=element.current?[...element.current.options]:[]
 const title=typeof props['aria-label']==='string'?props['aria-label']:'בחירה מהרשימה'
 const choose=(value:string)=>{if(!element.current)return;Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value')!.set!.call(element.current,value);element.current.dispatchEvent(new Event('change',{bubbles:true}));setOpen(false)}
 return <><select {...props} ref={node=>{element.current=node;if(typeof forwardedRef==='function')forwardedRef(node);else if(forwardedRef)forwardedRef.current=node}}
 onMouseDown={event=>{props.onMouseDown?.(event);if(!event.defaultPrevented&&enhanced()){event.preventDefault();show()}}}
 onClick={event=>{props.onClick?.(event);if(!event.defaultPrevented&&enhanced()){event.preventDefault();if(!open)show()}}}
 onKeyDown={event=>{props.onKeyDown?.(event);if(!event.defaultPrevented&&enhanced()&&['Enter',' ','ArrowDown'].includes(event.key)){event.preventDefault();show()}}}/>
 {open&&createPortal(<Modal title={title} onClose={()=>setOpen(false)}><div className="bounded-choice"><label>חיפוש ברשימה<input aria-label="חיפוש ברשימה" autoFocus value={query} onChange={event=>setQuery(event.target.value)}/></label><div className="bounded-choice-options" role="group" aria-label={title}>{options.filter(option=>option.text.toLowerCase().includes(query.trim().toLowerCase())).map(option=><button type="button" aria-pressed={element.current?.value===option.value} disabled={option.disabled} key={option.value} onClick={()=>choose(option.value)}>{option.text}</button>)}</div>{!options.some(option=>option.text.toLowerCase().includes(query.trim().toLowerCase()))&&<p role="status">אין אפשרויות שתואמות לחיפוש</p>}</div></Modal>,document.body)}
 </>
})
