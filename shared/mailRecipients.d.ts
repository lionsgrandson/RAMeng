export function recipientList(value?: string): string[]
export function mailRecipients(body: { to?: string; cc?: string; bcc?: string }): { to: string[]; cc: string[]; bcc: string[] }
