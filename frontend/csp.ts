// Security headers for the built app. `vite preview` sends them and the build writes them to dist/_headers for the
// static host, so both come from here. The dev server gets none: its hot reload needs inline scripts.

export const DEFAULT_API_BASE = 'http://localhost:8000'

/** The API address a production build may ship with: https, a same-origin path, or http on this machine (local
 * preview and e2e). Anything else, including unset, throws so `vite build` fails instead of shipping a broken app. */
export function checkApiBase(base: string | undefined): string {
  const fail = (why: string) => new Error(`VITE_API_BASE ${why}: set it to https://<api host> or /api for a production build`)
  if (!base) throw fail('is not set')
  if (/[\s\\]/.test(base)) throw fail('has spaces or backslashes') // '/\\evil.example' resolves to another origin
  if (/^\/(?!\/)/.test(base)) return base
  // lowercase scheme as securityHeaders expects; anything else would leave the API out of connect-src
  if (!/^https?:\/\//.test(base)) throw fail(`must start with https:// (${base})`)
  const url = new URL(base)
  if (url.username || url.password || url.search || url.hash) throw fail(`must be a plain address (${base})`)
  const local = url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (url.protocol === 'https:' || local) return base
  throw fail(`must use https (${base})`)
}

export function securityHeaders(apiBase: string): Record<string, string> {
  // a relative base ('/api') is this origin already; an absolute one adds exactly its origin, never a path or wildcard
  const api = /^https?:\/\//.test(apiBase) ? ` ${new URL(apiBase).origin}` : ''
  const policy = [
    "default-src 'self'",
    `connect-src 'self'${api}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ]
  return {
    'Content-Security-Policy': policy.join('; '),
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Strict-Transport-Security': 'max-age=31536000', // browsers ignore it over plain http (local preview)
  }
}

export function headersFile(headers: Record<string, string>): string {
  return '/*\n' + Object.entries(headers).map(([name, value]) => `  ${name}: ${value}\n`).join('')
}
