export const EMBED_MIN_HEIGHT = 100
export const EMBED_MAX_HEIGHT = 1200
export const EMBED_DEFAULT_HEIGHT = 400

const EMBED_URL_MAX_LENGTH = 2048

// Accepts "example.com" like the redirect URL does, and only http(s) once parsed
export function getEmbedUrl(value: unknown): string | undefined {
  const trimmed = typeof value === 'string' ? value.trim() : ''

  if (!trimmed || trimmed.length > EMBED_URL_MAX_LENGTH) {
    return
  }

  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(trimmed) ? trimmed : 'https://' + trimmed)

    // With https:// in front, "mailto:me@example.com" parses as a sign-in to example.com
    if (/^https?:$/.test(url.protocol) && !url.username && !url.password) {
      return url.href
    }
  } catch {
    // Not a URL, so nothing is shown
  }
}

export function getEmbedHeight(value: unknown): number {
  const height = Number(value)

  if (!Number.isFinite(height) || height <= 0) {
    return EMBED_DEFAULT_HEIGHT
  }

  return Math.min(Math.max(Math.round(height), EMBED_MIN_HEIGHT), EMBED_MAX_HEIGHT)
}
