// A Gmail draft can acquire its canonical legacy context while a list is open.
// Preserve loaded pages and replace that identity rather than rendering an alias.
export function mergeMailDraftRows(current,incoming) {
 const identity=row=>row.draftId?`gmail:${row.draftId}`:`local:${row.draftKey}`
 const updates=new Map(incoming.map(row=>[identity(row),row]))
 const seen=new Set(),merged=[]
 for(const row of [...current,...incoming]){
  const key=identity(row)
  if(seen.has(key))continue
  seen.add(key);merged.push(updates.get(key) || row)
 }
 return merged
}
