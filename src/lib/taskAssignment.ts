import type { Workspace } from '../types'
export function eligibleExternalContact(workspace: Workspace, projectId?: string, contactId?: string) {
  if (!contactId) return true
  if (!workspace.contacts.some(contact => contact.id === contactId)) return false
  if (!projectId) return true
  const project = workspace.projects.find(project => project.id === projectId)
  return !!project && [...project.clientIds, ...(project.contactIds || [])].includes(contactId)
}
export const assignmentError = 'האחראי החיצוני אינו משויך לפרויקט. בחרו איש קשר מהפרויקט או הסירו את ההקצאה.'
export function moveTaskProject(workspace:Workspace,taskId:string,projectId?:string) {
  const affected=new Set([taskId])
  let changed=true
  while(changed){changed=false;for(const task of workspace.tasks)if(task.parentId&&affected.has(task.parentId)&&!affected.has(task.id)){affected.add(task.id);changed=true}}
  if(workspace.tasks.some(task=>affected.has(task.id)&&!eligibleExternalContact(workspace,projectId,task.externalContactId)))throw Error(assignmentError)
  const categories=workspace.projects.find(project=>project.id===projectId)?.categoryIds || []
  return {...workspace,tasks:workspace.tasks.map(task=>affected.has(task.id)?{...task,projectId,categoryIds:task.categoryIds?.filter(id=>categories.includes(id))}:task)}
}
