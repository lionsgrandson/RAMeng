/** Bare addresses are serialized into MIME only after rejecting header injection. */
export function recipientList(value = '') {
  if (typeof value !== 'string' || /[\r\n]/.test(value)) throw new Error('כתובת נמען אינה תקינה')
  const addresses = value.split(/[,;]/).map(item => item.trim()).filter(Boolean)
  if (addresses.length > 100 || addresses.some(item => !/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(item))) throw new Error('יש להזין כתובות מייל תקינות, מופרדות בפסיק')
  return [...new Map(addresses.map(item => [item.toLowerCase(), item])).values()]
}

export function mailRecipients(body) {
  const seen = new Set()
  return Object.fromEntries(['to', 'cc', 'bcc'].map(field => [field, recipientList(body[field] || '').filter(address => {
    const key = address.toLowerCase()
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })]))
}
