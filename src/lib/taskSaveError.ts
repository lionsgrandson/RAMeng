// User-visible save errors use allowlisted messages, never raw database payloads.
export function taskSaveErrorMessage(error: unknown): string {
  const source = error && typeof error === 'object' ? error as {message?: unknown;code?: unknown;diagnostic?:{code?:unknown}} : {}
  const code = String(source.diagnostic?.code || source.code || '')
  const message = String(source.message || '')
  if (/external assignee requires project access|אחראי חיצוני עם חשבון מערכת/i.test(message)) return 'השינויים טרם נשמרו. אחראי חיצוני עם חשבון מערכת דורש גישה לפרויקט. בחרו אחראי מורשה או איש קשר חיצוני.'
  if (/האחראי החיצוני אינו קיים|האחראי החיצוני אינו משויך לפרויקט/.test(message)) return 'השינויים טרם נשמרו. בחרו איש קשר חיצוני מתאים לפרויקט או הסירו את ההקצאה.'
  if (code === '42501' || /row.level security|permission denied|אין הרשאה/i.test(message)) return 'השינויים טרם נשמרו. אין הרשאה לעדכן את המשימה. בדקו את ההרשאות עם מנהל המערכת.'
  if (['23503','23514','22023','23502'].includes(code)) return 'השינויים טרם נשמרו. נתוני המשימה אינם תקינים. בדקו את הפרויקט, ההקצאה והשדות הנדרשים.'
  if (code === 'NETWORK_ERROR' || /failed to fetch|network|חיבור/i.test(message)) return 'השינויים טרם נשמרו. בדקו את החיבור ונסו שוב.'
  return 'שמירת הנתונים נכשלה. השינויים נשארו פתוחים. נסו לשמור שוב או פנו למנהל המערכת.'
}
