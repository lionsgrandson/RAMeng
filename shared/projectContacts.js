export function projectContacts(workspace, projectId) {
  const project = workspace.projects.find(project => project.id === projectId)
  const ids = new Set([...(project?.clientIds || []), ...(project?.contactIds || [])])
  return workspace.contacts.filter(contact => ids.has(contact.id))
}
export function projectContactEmails(workspace, projectId) {
  return [...new Set(projectContacts(workspace, projectId).map(contact => String(contact.email || '').trim().toLowerCase()).filter(email => /^[^\s<>@,;"()]+@[^\s<>@,;"()]+\.[^\s<>@,;"()]+$/.test(email)))].sort()
}
