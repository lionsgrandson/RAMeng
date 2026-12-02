export const DEFAULT_TASK_COLORS = [
  {id:'',label:'ללא צבע',hex:'#d5dbd6'},
  {id:'red',label:'אדום',hex:'#d65a5a'}, {id:'orange',label:'כתום',hex:'#dc8b3d'},
  {id:'yellow',label:'צהוב',hex:'#d5b63f'}, {id:'green',label:'ירוק',hex:'#4f9a68'},
  {id:'blue',label:'כחול',hex:'#4f78c8'}, {id:'purple',label:'סגול',hex:'#7d62bd'},
  {id:'gray',label:'אפור',hex:'#7d8780'},
]
export function customTaskColor(value: string) {
  const match = value.match(/^(.+) · (#[0-9a-f]{6})$/i)
  return match ? {id:`color:${match[2].toLowerCase()}`,label:match[1],hex:match[2].toLowerCase()} : null
}
export function taskColor(id?: string, colors = DEFAULT_TASK_COLORS) {
  return colors.find(color => color.id === (id || '')) || (/^color:#[0-9a-f]{6}$/i.test(id || '') ? {id:id!,label:id!.slice(6),hex:id!.slice(6)} : DEFAULT_TASK_COLORS[0])
}
