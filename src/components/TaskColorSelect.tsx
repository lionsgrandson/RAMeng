import type {ComponentProps} from 'react'
import CreatableSelect from './CreatableSelect'
import {useBusinessOptions} from './BusinessSelect'
import {customTaskColor,DEFAULT_TASK_COLORS} from '../lib/taskColors'
import {choiceKey} from '../lib/businessOptions'

export function useTaskColors() {
  const {options} = useBusinessOptions()
  const colors = [...DEFAULT_TASK_COLORS]
  for (const value of options.filter(item => item.family === 'task_color')) {
    const color = customTaskColor(value.value)
    if (color && !colors.some(item => item.id === color.id)) colors.push(color)
  }
  return colors
}
export default function TaskColorSelect(props: Omit<ComponentProps<typeof CreatableSelect>,'options'|'onCreate'|'extraFields'>) {
  const context = useBusinessOptions()
  const colors = useTaskColors()
  return <CreatableSelect {...props} options={colors.map(color => ({value:color.id,label:color.label}))}
    extraFields={[{key:'hex',label:'בחירת צבע ותצוגה מקדימה',type:'color',required:true}]}
    onCreate={context.allowed('task_color') && !props.disabled ? async (name,details) => {
      if (!/^#[0-9a-f]{6}$/i.test(details.hex) || name.length > 80) throw Error('יש לבחור צבע ושם עד 80 תווים')
      const existing=colors.find(color=>color.hex.toLowerCase()===details.hex.toLowerCase())
      if(existing)return existing.id
      if(colors.some(color=>choiceKey(color.label)===choiceKey(name)))throw Error('שם הצבע כבר קיים. בחרו שם אחר.')
      const value = await context.create('task_color',`${name} · ${details.hex.toLowerCase()}`)
      return customTaskColor(value)!.id
    } : undefined}/>
}
