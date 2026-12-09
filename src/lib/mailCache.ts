import type { GmailApiMessage, ProjectMailLink } from './api'

// Summary rows only; never store attachment contents, message HTML or authentication.
export interface MailSnapshot {
  inbox: GmailApiMessage[]; links: ProjectMailLink[]; projectThreads: ProjectMailLink[]
  pageToken: string; historyId: string; unreadCount: number | null; lastSynced: string
}
const prefix = 'rameng-mailbox-v1:'
const memory = new Map<string, MailSnapshot>()
const pending = new Map<string, Promise<unknown>>()
let epoch = 0
export const mailboxEpoch = () => epoch
// Coalesce summary reads only. The key includes the verified user and mailbox.
export function coalesceMailboxRead<T>(key: string, read: () => Promise<T>): Promise<T> {
  const existing = pending.get(key)
  if (existing) return existing as Promise<T>
  const request = read().finally(() => { if (pending.get(key) === request) pending.delete(key) })
  pending.set(key, request)
  return request
}
export function mailboxKey(org: string, user: string, mailbox: string, project: string, folder: string, query: string) {
  return prefix + JSON.stringify([org, user, mailbox.toLowerCase(), project, folder, query])
}
export function readMailbox(key: string): MailSnapshot | null {
  const existing=memory.get(key)
  if (existing && Date.now()-Date.parse(existing.lastSynced)<86400000) return existing
  memory.delete(key)
  try {
    const value = JSON.parse(sessionStorage.getItem(key) || 'null')
    if (value && Array.isArray(value.inbox) && Array.isArray(value.links) && Array.isArray(value.projectThreads) && Date.now() - Date.parse(value.lastSynced) < 86400000) {
      memory.set(key, value); return value
    }
  } catch { /* Unavailable storage must not prevent reading mail. */ }
  return null
}
export function writeMailbox(key: string, value: MailSnapshot) {
  const snapshot = { ...value, inbox: value.inbox.slice(0, 200).map(({ body: _body, htmlBody: _html, attachments, ...row }) => ({...row,attachments:attachments?.map(({id,name,type,size})=>({id,name,type,size}))}) as GmailApiMessage) }
  memory.set(key, snapshot)
  while(memory.size>12)memory.delete(memory.keys().next().value!)
  try {
    const keys = Object.keys(sessionStorage).filter(key => key.startsWith(prefix))
    while (keys.length >= 12) sessionStorage.removeItem(keys.shift()!)
    sessionStorage.setItem(key, JSON.stringify(snapshot))
  } catch { /* In-memory navigation remains available when storage is full. */ }
}
export function clearMailboxes() {
  epoch++
  pending.clear()
  memory.clear()
  try { Object.keys(sessionStorage).filter(key => key.startsWith(prefix)).forEach(key => sessionStorage.removeItem(key)) } catch { /* optional persistence */ }
}
