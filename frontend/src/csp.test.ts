import { describe, expect, it } from 'vitest'
import { checkApiBase, headersFile, securityHeaders } from '../csp'

describe('production API base', () => {
  it('accepts https, a same-origin path, or plain http on this machine only', () => {
    for (const ok of ['https://api.example.org', 'https://api.example.org/v1', '/api', 'http://localhost:8000', 'http://127.0.0.1:8000']) {
      expect(checkApiBase(ok)).toBe(ok)
    }
  })

  it('fails the build when unset, not https, or not a URL', () => {
    for (const bad of [undefined, '', 'http://api.example.org', '//evil.example', 'ftp://x', 'api.example.org', 'javascript:alert(1)',
      '/\\evil.example', '/\t/evil.example', ' https://api.example.org', 'HTTPS://api.example.org',
      'https://user:pw@api.example.org', 'https://api.example.org/?q=1', 'https://api.example.org/#x']) {
      expect(() => checkApiBase(bad)).toThrow(/VITE_API_BASE/)
    }
  })
})

const policy = (api: string) => securityHeaders(api)['Content-Security-Policy']

describe('content security policy', () => {
  it('allows only this origin, plus the API for requests', () => {
    const csp = policy('https://api.example.org/v1')
    expect(csp).toContain("default-src 'self'")
    expect(csp).toContain("connect-src 'self' https://api.example.org;")
    expect(csp).not.toMatch(/unsafe-|\*|data:/)
    expect(csp.match(/https?:\/\/\S+/g)).toEqual(['https://api.example.org;'])
  })

  it('needs no extra origin for a same-origin API path', () => {
    expect(policy('/api')).toContain("connect-src 'self';")
  })

  it('writes the static host headers file from the same values', () => {
    const headers = securityHeaders('/api')
    const file = headersFile(headers)
    expect(file.startsWith('/*\n')).toBe(true)
    for (const [name, value] of Object.entries(headers)) expect(file).toContain(`  ${name}: ${value}\n`)
  })
})
