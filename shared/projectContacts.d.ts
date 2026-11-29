import type { Contact, Workspace } from '../src/types'
export function projectContacts(workspace: Pick<Workspace, 'projects' | 'contacts'>, projectId: string): Contact[]
export function projectContactEmails(workspace: Pick<Workspace, 'projects' | 'contacts'>, projectId: string): string[]
