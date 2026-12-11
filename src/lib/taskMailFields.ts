import type { Task, Workspace } from '../types'

export interface TaskMailField { id: string; label: string; value: string; selectedByDefault?: boolean }

// Never suggest internal descriptions, notes, correspondence or implicit attachments.
export function taskMailFields(task: Task, workspace: Workspace): TaskMailField[] {
  const project = workspace.projects.find(project => project.id === task.projectId)
  const fields: TaskMailField[] = [
    {id:'title', label:'שם המשימה', value:task.title, selectedByDefault:true},
    {id:'project', label:'שם הפרויקט', value:project?.name || '', selectedByDefault:true},
    {id:'description', label:'תיאור לשיתוף', value:task.externalDescription || '', selectedByDefault:true},
    {id:'dueDate', label:'תאריך יעד', value:task.dueDate || '', selectedByDefault:true},
    {id:'dueTime', label:'שעת יעד', value:task.dueTime || '', selectedByDefault:true},
    {id:'status', label:'סטטוס', value:task.status},
    {id:'priority', label:'עדיפות', value:task.priority},
    {id:'assignee', label:'אחראי משימה', value:workspace.team.find(member => member.id === task.assigneeId)?.name || ''},
    {id:'contact', label:'איש קשר רלוונטי', value:workspace.contacts.find(contact => contact.id === task.externalContactId)?.name || ''},
    {id:'profession', label:'תחום מקצועי', value:workspace.categories.find(category => category.id === (task.professionId || task.categoryIds?.[0]))?.name || ''},
    {id:'created', label:'תאריך יצירה', value:task.createdAt?.slice(0,10) || ''},
  ]
  return fields.filter(field => field.value.trim())
}
export function taskMailLine(field: TaskMailField) { return field.label + ': ' + field.value }
export function defaultTaskMailText(fields: TaskMailField[]) {
  return fields.filter(field => field.selectedByDefault).map(taskMailLine).join('\n')
}
export function missingTaskMailText(fields: TaskMailField[], text: string) {
  return fields.map(taskMailLine).filter(line => !text.includes(line)).join('\n')
}
