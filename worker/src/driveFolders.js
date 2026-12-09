const labels={linked:'התיקייה המקושרת',selected:'התיקייה שנבחרה',parent:'תיקיית היעד'}
export function driveFolderProviderError(status,body={},target='linked') {
 const label=labels[target] || labels.linked
 const rateLimited=status===429 || (status===403 && body?.error?.errors?.some(error=>['rateLimitExceeded','userRateLimitExceeded','quotaExceeded'].includes(error.reason)))
 const [http,category,message]=rateLimited ? [429,'provider_rate_limit','Google Drive עמוס כרגע. נסו שוב מאוחר יותר.']
  : status===401 ? [409,'reconnect_required','חיבור Google פג. התחברו מחדש בהגדרות.']
  : status===403 ? [403,'drive_folder_forbidden',`אין לחשבון Google הרשאה ל${target==='parent'?'תיקיית היעד':'תיקייה'}. בקשו גישה או בחרו תיקייה אחרת.`]
  : status===404 ? [404,'drive_folder_unavailable',`${label} אינה זמינה לחשבון Google המחובר. בחרו תיקייה אחרת או בדקו גישה.`]
  : status>=500 ? [503,'provider_unavailable','Google Drive אינו זמין כרגע. נסו שוב מאוחר יותר.']
  : [502,'provider_response','לא ניתן לקרוא את פרטי התיקייה כרגע. נסו שוב.']
 return Object.assign(new Error(message),{status:http,category,dependency:'google_drive',providerStatus:status})
}
export function assertDriveFolder(file,target='linked') {
 const label=labels[target] || labels.linked
 if(!file || typeof file.id!=='string' || !file.id)throw driveFolderProviderError(502,{},target)
 if(file.trashed)throw Object.assign(new Error(`${label} נמצאת באשפה. בחרו תיקייה אחרת או בטלו את הקישור.`),{status:409,category:'drive_folder_trashed',dependency:'google_drive'})
 if(file.mimeType!=='application/vnd.google-apps.folder')throw Object.assign(new Error(target==='parent'?'יעד היצירה אינו תיקייה. בחרו תיקיית יעד אחרת.':'הפריט המקושר אינו תיקייה. בחרו תיקייה אחרת או בטלו את הקישור.'),{status:409,category:'drive_not_folder',dependency:'google_drive'})
 return file
}
