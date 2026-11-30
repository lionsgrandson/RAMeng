// Checks public configuration only; never accepts a privileged server key.
export function publicAuthConfigurationError(url, key) {
  if (typeof url !== 'string' || !/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(url) || typeof key !== 'string' || !key) return 'configuration_error'
  if (key.startsWith('sb_secret_')) return 'configuration_error'
  if (key.split('.').length === 3) {
    try {
      const payload = JSON.parse(atob(key.split('.')[1].replaceAll('-', '+').replaceAll('_', '/')))
      if (payload.role !== 'anon' || (payload.ref && new URL(url).hostname !== `${payload.ref}.supabase.co`)) return 'configuration_error'
    } catch { return 'configuration_error' }
  }
  return ''
}
