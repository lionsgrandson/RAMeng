import { authenticationError } from './authErrors'
import { publicAuthConfigurationError } from '../../shared/authConfiguration.js'

export interface RuntimeConfig {
  configured: boolean
  apiBase: string
  supabaseUrl: string
  supabaseAnonKey: string
  googleClientId?: string
  adminEmails?: string[]
  developerEmails?: string[]
}

// Auth emails must never send a real user to a local development server.
// Production keeps the current origin so a future custom domain continues to work.
export const PRODUCTION_APP_URL = 'https://rameng-crm.rameng-crm-worker.workers.dev'

export function invitationUrlError(hash: string) {
  const params = new URLSearchParams(hash.replace(/^#/, ''))
  if (params.has('error') || params.has('error_code')) return 'קישור ההזמנה או איפוס הסיסמה אינו תקף או פג תוקף. בקשו קישור חדש מהמנהל.'
  return ''
}

export function authRedirectUrl(path = '/?invite=1') {
  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  const isLocal = /^(https?:\/\/)(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)
  return `${isLocal || !origin ? PRODUCTION_APP_URL : origin}${path.startsWith('/') ? path : `/${path}`}`
}

const developerEmails = String(import.meta.env.DEV ? import.meta.env.VITE_DEVELOPER_EMAILS || '' : '')
  .split(',')
  .map((value) => value.trim().toLowerCase())
  .filter(Boolean)

const envConfig: RuntimeConfig = {
  configured: Boolean(import.meta.env.DEV && import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_ANON_KEY),
  apiBase: String(import.meta.env.VITE_API_BASE || ''),
  supabaseUrl: import.meta.env.DEV ? String(import.meta.env.VITE_SUPABASE_URL || '') : '',
  supabaseAnonKey: import.meta.env.DEV ? String(import.meta.env.VITE_SUPABASE_ANON_KEY || '') : '',
  googleClientId: String(import.meta.env.VITE_GOOGLE_CLIENT_ID || ''),
  developerEmails,
}

export async function loadRuntimeConfig(): Promise<RuntimeConfig> {
  try {
    const response = await fetch(`${envConfig.apiBase}/api/public-config`, { cache: 'no-store', signal: AbortSignal.timeout(10000), headers: { accept: 'application/json' } })
    if (!response.ok) throw new Error('Runtime configuration unavailable')
    const remote = await response.json() as Partial<RuntimeConfig>
    if (typeof remote.configured !== 'boolean' || (remote.configured && publicAuthConfigurationError(remote.supabaseUrl, remote.supabaseAnonKey))) {
      throw new Error('Invalid runtime configuration')
    }
    return {
      ...envConfig,
      ...remote,
      supabaseUrl: remote.supabaseUrl || '',
      supabaseAnonKey: remote.supabaseAnonKey || '',
      // In local Vite development the Worker intentionally reports an empty
      // apiBase because production serves /api from the same origin. Preserve
      // VITE_API_BASE locally instead of sending API calls back to Vite :5173.
      apiBase: remote.apiBase || envConfig.apiBase,
      developerEmails: envConfig.developerEmails,
      configured: remote.configured,
    }
  } catch {
    // A transient KV/API failure must never switch deployed clients to a
    // different project baked into an old build. Local fallback is opt-in.
    if (import.meta.env.DEV && import.meta.env.VITE_AUTH_ALLOW_ENV_FALLBACK === 'true' && envConfig.configured) return envConfig
    throw authenticationError({ code: 'configuration_error' }, 'runtime-config')
  }
}
