import ActionMenu from './ActionMenu'

type TaskActionMenuProps={taskTitle:string;ariaLabel:string;onDetails:()=>void;onComments:()=>void;onChild?:()=>void;onAssignment?:()=>void;onDelete?:()=>void;className?:string}

/** A single action vocabulary and viewport-contained sheet for task cards and table rows. */
export default function TaskActionMenu({taskTitle,ariaLabel,onDetails,onComments,onChild,onAssignment,onDelete,className=''}:TaskActionMenuProps){
 return <ActionMenu label="פעולות" title="פעולות במשימה" ariaLabel={ariaLabel} className={className}>{({close,confirmDelete})=><>
  <button type="button" onClick={()=>{close();onDetails()}}>פרטי משימה ומייל</button>
  {onChild&&<button type="button" onClick={()=>{close();onChild()}}>תת-משימה</button>}
  <button type="button" onClick={()=>{close();onComments()}}>תגובות</button>
  {onAssignment&&<button type="button" onClick={()=>{close();onAssignment()}}>הקצאה לאיש קשר</button>}
  {onDelete&&<button type="button" className="danger" onClick={()=>confirmDelete(`למחוק את המשימה "${taskTitle}" וכל תתי-המשימות שלה?`,onDelete)}>מחיקה</button>}
 </>}</ActionMenu>
}
