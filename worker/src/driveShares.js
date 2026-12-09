// Gmail resolves dots, plus tags and googlemail.com to the same recipient.
// Other providers' aliases must never be guessed.
export function driveShareRecipient(email) {
  const value=String(email || '').trim().toLowerCase()
  const [local,domain]=value.split('@')
  return ['gmail.com','googlemail.com'].includes(domain) ? `${local.split('+')[0].replaceAll('.','')}@gmail.com` : value
}
export function directDriveShare(permission) {
  return permission?.type==='user' && ['reader','commenter'].includes(permission.role) && !(permission.permissionDetails || []).some(detail=>detail.inherited)
}
export function matchesDriveShare(receipt,permission,projectId) {
  return directDriveShare(permission) && receipt?.projectId===projectId && receipt.role===permission.role && !!receipt.email && driveShareRecipient(receipt.email)===driveShareRecipient(permission.emailAddress)
}
