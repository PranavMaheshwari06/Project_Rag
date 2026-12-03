// Security headers for the built app. `vite preview` sends them and the build writes them to dist/_headers for the
// static host, so both come from here. The dev server gets none: its hot reload needs inline scripts.

export const DEFAULT_API_BASE = 'http://localhost:8000'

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
