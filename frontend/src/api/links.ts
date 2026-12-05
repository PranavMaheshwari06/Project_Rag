// A URL from data or the server becomes a link only if it is https on a host in the source registry.
import hosts from '../generated/hosts.json'

const ALLOWED = new Set<string>(hosts)

/** The URL as parsed, or null: https on an allowed host only, no userinfo and no port. */
export function safeLink(value: string): URL | null {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || !ALLOWED.has(url.hostname) || url.username || url.password || url.port) return null
  return url
}
