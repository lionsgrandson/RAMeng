import type { TaskDeadlineReminder, WorkspaceDeadlineReminders } from '../types'

const presets = [[-1, 'יום לפני'], [0, 'במועד'], [1, 'יום אחרי']] as const
export const initialReminderDays = [-1, 0, 1]

function Timing({ days, disabled, onChange }: { days: number[]; disabled?: boolean; onChange: (days: number[]) => void }) {
  const custom = days.find(day => !presets.some(([preset]) => preset === day))
  return <>
    {presets.map(([day, label]) => <label className="check-line" key={day}><input type="checkbox" disabled={disabled} checked={days.includes(day)} onChange={event => onChange(event.target.checked ? [...new Set([...days, day])] : days.filter(value => value !== day))} />{label}</label>)}
    <label>מרווח נוסף בימים<select disabled={disabled} value={custom ?? ''} onChange={event => {
      const base = days.filter(day => presets.some(([preset]) => preset === day))
      onChange(event.target.value ? [...base, Number(event.target.value)] : base)
    }}><option value="">ללא</option>{Array.from({length: 61}, (_,i) => i - 30).filter(day => Math.abs(day) > 1).map(day => <option key={day} value={day}>{Math.abs(day)} ימים {day < 0 ? 'לפני' : 'אחרי'}</option>)}</select></label>
  </>
}

export function WorkspaceDeadlineReminderSettings({ value, disabled, onChange }: { value?: WorkspaceDeadlineReminders; disabled?: boolean; onChange: (value: WorkspaceDeadlineReminders) => void }) {
  const days = value?.days || initialReminderDays
  return <fieldset><legend>תזכורות מועד במערכת</legend>
    <label className="check-line"><input type="checkbox" disabled={disabled} checked={Boolean(value?.enabled)} onChange={event => onChange({enabled: event.target.checked, days, enabledAt: new Date().toISOString()})} />תזכורות לאחראים פנימיים</label>
    {value?.enabled && <Timing days={days} disabled={disabled} onChange={days => onChange({...value, days})} />}
  </fieldset>
}

export function TaskDeadlineReminderSettings({ value, disabled, onChange }: { value?: TaskDeadlineReminder; disabled?: boolean; onChange: (value: TaskDeadlineReminder) => void }) {
  const mode = value?.mode || 'inherit'
  const current = { mode, days: value?.days || initialReminderDays, enabledAt: value?.enabledAt || '', customAt: value?.customAt }
  return <details><summary>תזכורות מועד</summary>
    <label>הגדרות תזכורת<select disabled={disabled} value={mode} onChange={event => onChange({...current, mode: event.target.value as TaskDeadlineReminder['mode'], enabledAt: new Date().toISOString()})}>
      <option value="inherit">ברירת מחדל של הארגון</option><option value="custom">הגדרה למשימה</option><option value="off">ללא תזכורות</option>
    </select></label>
    {mode === 'custom' && <>
      <Timing days={current.days} disabled={disabled} onChange={days => onChange({...current, days})} />
      <label>תזכורת בתאריך ושעה<input type="datetime-local" disabled={disabled} value={current.customAt || ''} onChange={event => {
        const timestamp = event.target.value
        if (!timestamp || /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(timestamp)) onChange({...current, customAt: timestamp || undefined})
      }} /></label>
    </>}
  </details>
}
