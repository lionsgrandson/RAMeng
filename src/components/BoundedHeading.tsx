import {useEffect,useId,useRef,useState} from 'react'
export default function BoundedHeading({text}:{text:string}){
 const [expanded,setExpanded]=useState(false),[overflow,setOverflow]=useState(false)
 const ref=useRef<HTMLSpanElement>(null),id=useId()
 useEffect(()=>{const element=ref.current;if(!element)return;const measure=()=>{if(!expanded)setOverflow(element.scrollHeight>element.clientHeight+1||element.scrollWidth>element.clientWidth+1)};measure();const observer=new ResizeObserver(measure);observer.observe(element);return()=>observer.disconnect()},[text,expanded])
 return <div className="bounded-heading"><h1 title={text}><span ref={ref} id={id} className={`bounded-heading-text ${expanded?'expanded':''}`}>{text}</span></h1>{(overflow||expanded)&&<button type="button" className="text-button" aria-expanded={expanded} aria-controls={id} onClick={()=>setExpanded(value=>!value)}>{expanded?'צמצום השם':'הצגת השם המלא'}</button>}</div>
}
