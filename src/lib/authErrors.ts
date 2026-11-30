import { diagnosticContext } from './diagnostics'

// Never attach provider messages, request bodies, email addresses or tokens.
export function authenticationError(source: unknown, operation = 'sign-in'): Error {
  const value = source as { code?: string; status?: number; name?: string; message?: string } | null
  const code = /^[a-z0-9_]{1,64}$/i.test(value?.code || '') ? value!.code! : ''
  const status = value?.status || 0
  let category = 'auth_unavailable'
  let message = 'שירות ההתחברות אינו זמין כרגע. נסו שוב בעוד כמה דקות.'
  if (code === 'invalid_credentials' || /invalid login credentials/i.test(value?.message || '')) {
    category = 'credentials_invalid'; message = 'המייל או הסיסמה שגויים.'
  } else if (code === 'email_not_confirmed' || /email not confirmed/i.test(value?.message || '')) {
    category = 'email_unconfirmed'; message = 'יש לאשר את כתובת המייל לפני ההתחברות.'
  } else if (status === 429 || code.startsWith('over_')) {
    category = 'rate_limited'; message = 'בוצעו יותר מדי ניסיונות. נסו שוב בעוד כמה דקות.'
  } else if (['session_not_found', 'session_expired', 'refresh_token_not_found', 'refresh_token_already_used', 'bad_jwt'].includes(code)) {
    category = 'session_invalid'; message = 'ההתחברות פגה. יש להתחבר שוב.'
  } else if (code === 'configuration_changed') {
    category = 'configuration_changed'; message = 'הגדרות ההתחברות עודכנו. רעננו את הדף ונסו שוב.'
  } else if (code === 'configuration_error') {
    category = 'configuration_error'; message = 'לא ניתן לטעון את הגדרות ההתחברות. נסו שוב או פנו למנהל המערכת.'
  } else if (!status && (value?.name === 'AuthRetryableFetchError' || /fetch|network/i.test(value?.message || ''))) {
    category = 'network'; message = 'לא ניתן להגיע לשירות ההתחברות. בדקו את החיבור ונסו שוב. אין צורך לאפס סיסמה.'
  } else if (code === 'weak_password') {
    category = 'password_policy'; message = 'הסיסמה אינה עומדת בדרישות האבטחה.'
  }
  const error = new Error(message)
  const diagnostic = diagnosticContext(`auth/${operation}`, {
    requestId: crypto.randomUUID(), code: code || category.toUpperCase(), category,
    dependency: 'supabase_auth', method: 'POST', ...(status ? { status } : {}),
    responseReceived: status > 0, errorName: /^(Auth[a-zA-Z]+Error|TypeError|Error|TimeoutError|AbortError)$/.test(value?.name || '') ? value!.name! : 'Error',
  })
  Object.defineProperty(error, 'diagnostic', { value: diagnostic })
  console.warn(JSON.stringify({ event: 'authentication_failure', ...diagnostic }))
  return error
}
