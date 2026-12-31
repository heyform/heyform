import { helper } from '@heyform-inc/utils'

export const EMBED_MIN_HEIGHT = 100
export const EMBED_MAX_HEIGHT = 1200
export const EMBED_DEFAULT_HEIGHT = 400

const EMBED_URL_MAX_LENGTH = 2048

function normalizeHostname(hostname: string): string {
  return hostname.toLowerCase().replace(/\.$/, '')
}

// Accepts "example.com" like the redirect URL does.
export function getEmbedUrl(value: unknown, ownHostname?: string): string | undefined {
  const trimmed = typeof value === 'string' ? value.trim() : ''

  // Check before URL turns paths like /book/123 into a host.
  if (
    !helper.isURL(trimmed, {
      protocols: ['http', 'https'],
      disallow_auth: true,
      allow_trailing_dot: true,
      max_allowed_length: EMBED_URL_MAX_LENGTH
    })
  ) {
    return
  }

  try {
    const url = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : 'https://' + trimmed)

    if (ownHostname && normalizeHostname(url.hostname) === normalizeHostname(ownHostname)) {
      return
    }

    return url.href
  } catch {
    // Not a URL, so nothing is shown
  }
}

export function getEmbedHeight(value: unknown): number {
  if (typeof value !== 'number' && typeof value !== 'string') {
    return EMBED_DEFAULT_HEIGHT
  }

  const height = Number(value)

  if (!Number.isFinite(height) || height <= 0) {
    return EMBED_DEFAULT_HEIGHT
  }

  return Math.min(Math.max(Math.round(height), EMBED_MIN_HEIGHT), EMBED_MAX_HEIGHT)
}
