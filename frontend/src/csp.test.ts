import { describe, expect, it } from 'vitest'
import { headersFile, securityHeaders } from '../csp'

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
