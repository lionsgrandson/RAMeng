import { useState } from 'react'
import { Trash2 } from 'lucide-react'
import { Modal } from './common'

export function DeleteConfirmation({message,onCancel,onConfirm}:{message:string;onCancel:()=>void;onConfirm:()=>void}){
 return <Modal title="אישור מחיקה" onClose={onCancel}><p>{message}</p><div className="form-actions"><button type="button" className="secondary" onClick={onCancel}>ביטול</button><button type="button" className="primary danger" onClick={onConfirm}>אישור מחיקה</button></div></Modal>
}

export default function DeleteButton({ label = 'מחיקה', message, onConfirm }: { label?: string; message: string; onConfirm: () => void }) {
  const [confirming, setConfirming] = useState(false)
  return <>
    <button type="button" className="secondary danger" onClick={() => setConfirming(true)}><Trash2 /> {label}</button>
    {confirming && <DeleteConfirmation message={message} onCancel={()=>setConfirming(false)} onConfirm={()=>{setConfirming(false);onConfirm()}}/>}
  </>
}
