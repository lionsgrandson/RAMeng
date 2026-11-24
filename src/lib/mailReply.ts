import type { GmailApiMessage } from './api'

// Match addresses rather than splitting display names such as "Doe, Jane".
export const headerAddresses = (header = '') => [...new Set((header.match(/[^\s<>,;"()]+@[^\s<>,;"()]+\.[^\s<>,;"()]+/g) || []).map(value => value.trim()))]
export function replyRecipients(messages: GmailApiMessage[], mailboxEmail = '', all = false) {
  const message = messages.filter(message => message.incoming !== false).at(-1) || messages.at(-1)
  if (!message) return {to:'',cc:''}
  const to = headerAddresses(message.incoming === false ? message.to : message.from)
  const exclude = new Set([...to,mailboxEmail].map(value => value.toLowerCase()))
  return {to:to.join(', '),cc:all ? headerAddresses(`${message.to || ''},${message.cc || ''}`).filter(value => !exclude.has(value.toLowerCase())).join(', ') : ''}
}
