import type { FormField } from '@heyform-inc/shared-types-enums'
import type { FC } from 'react'
import { useEffect, useMemo, useRef, useState } from 'react'

export const EMBED_MIN_HEIGHT = 100
export const EMBED_MAX_HEIGHT = 2000
export const EMBED_DEFAULT_HEIGHT = 400

const HEIGHT_MESSAGE = 'heyform:embed-height'
// Only features that can't reach the respondent's devices or data. Browsers keep camera and
// microphone grants for the page's own site, so a grant given to one form's widget would carry
// over, unasked, to every other author's form on the same HeyForm.
const FEATURES = ['autoplay', 'encrypted-media', 'fullscreen', 'picture-in-picture', 'web-share']
// A website gets them for its own origin only
const URL_ALLOW = FEATURES.join('; ')
// Widget code has no origin of its own and often loads a video or game in a frame of its own
const HTML_ALLOW = FEATURES.map(feature => `${feature} *`).join('; ')

// Without allow-same-origin the frame gets an opaque origin: its scripts can't read the form
// page, its cookies or its storage, even when the embed is served from the form's own origin.
// Without allow-modals it can't open alert() or prompt() boxes that look like the browser's.
const SANDBOX = 'allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox'

export function clampEmbedHeight(value: unknown, min = EMBED_MIN_HEIGHT): number | undefined {
  const height = Number(value)

  if (!Number.isFinite(height) || height <= 0) {
    return
  }

  return Math.min(Math.max(Math.ceil(height), min), EMBED_MAX_HEIGHT)
}

// Accepts "example.com" like the redirect URL does, and only http(s) once parsed
export function getEmbedUrl(value: unknown): string | undefined {
  const trimmed = typeof value === 'string' ? value.trim() : undefined

  if (!trimmed) {
    return
  }

  try {
    const url = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : 'https://' + trimmed)

    if (url.protocol === 'http:' || url.protocol === 'https:') {
      return url.href
    }
  } catch {
    // Not a URL, so nothing is shown
  }
}

// A website on another origin keeps its own origin so its sign-ins and storage work. One on
// the form's origin doesn't, or its scripts could reach the respondent's HeyForm session. A
// website that redirects to the form's origin keeps these flags, so HeyForm's own pages also
// refuse to be framed (see DashboardController).
export function getEmbedUrlSandbox(url: string): string {
  const isSameOrigin =
    typeof window !== 'undefined' && new URL(url).origin === window.location.origin

  return isSameOrigin ? SANDBOX : `${SANDBOX} allow-same-origin`
}

// The widget's code becomes the frame's whole document. When it fits its content, a script
// that runs before the widget reports the document's height to the form.
export function getEmbedHtmlDocument(html: string, fitContent: boolean): string {
  const reportHeight = fitContent
    ? `<script>(function(){var last;function report(){var height=Math.ceil(document.documentElement.getBoundingClientRect().height);if(height!==last){last=height;parent.postMessage({type:'${HEIGHT_MESSAGE}',height:height},'*')}}new ResizeObserver(report).observe(document.documentElement);addEventListener('load',report)})()</script>`
    : ''

  return (
    '<!doctype html><html><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<base target="_blank">' +
    // flow-root keeps the widget's margins inside the measured height
    '<style>html,body{margin:0}body{display:flow-root}</style>' +
    reportHeight +
    `</head><body>${html}</body></html>`
  )
}

interface EmbedFrameProps {
  title: string
  allow: string
  src?: string
  srcDoc?: string
  sandbox: string
  height?: number
}

const EmbedFrame: FC<EmbedFrameProps> = ({ title, allow, src, srcDoc, sandbox, height }) => {
  const ref = useRef<HTMLIFrameElement>(null)
  const [contentHeight, setContentHeight] = useState<number>()
  const fitContent = !height

  useEffect(() => {
    if (!fitContent) {
      return
    }

    function handleMessage(event: MessageEvent) {
      // Other frames on the page can post the same message, so only this frame's count
      if (event.source !== ref.current?.contentWindow || event.data?.type !== HEIGHT_MESSAGE) {
        return
      }

      setContentHeight(clampEmbedHeight(event.data.height, 1))
    }

    window.addEventListener('message', handleMessage)

    return () => {
      window.removeEventListener('message', handleMessage)
    }
  }, [fitContent])

  return (
    <iframe
      ref={ref}
      className="heyform-ending-embed"
      title={title}
      src={src}
      srcDoc={srcDoc}
      sandbox={sandbox}
      allow={allow}
      allowFullScreen
      referrerPolicy="strict-origin-when-cross-origin"
      style={{
        display: 'block',
        width: '100%',
        border: 0,
        height: height ?? contentHeight ?? EMBED_MIN_HEIGHT
      }}
    />
  )
}

interface EndingEmbedsProps {
  field: FormField
  // The builder canvas has no form store, so the caller translates the frames' title
  title: string
}

// Styled inline so the builder canvas, which doesn't load the renderer's stylesheet, matches
export const EndingEmbeds: FC<EndingEmbedsProps> = ({ field, title }) => {
  const properties = field.properties || {}
  const url = properties.enableEmbedUrl ? getEmbedUrl(properties.embedUrl) : undefined
  const html =
    properties.enableEmbedHtml &&
    typeof properties.embedHtml === 'string' &&
    properties.embedHtml.trim()
      ? properties.embedHtml
      : undefined
  const htmlHeight = clampEmbedHeight(properties.embedHtmlHeight)

  const htmlDocument = useMemo(
    () => (html ? getEmbedHtmlDocument(html, !htmlHeight) : undefined),
    [html, htmlHeight]
  )

  if (!url && !htmlDocument) {
    return null
  }

  return (
    <div
      className="heyform-ending-embeds"
      style={{ display: 'flex', flexDirection: 'column', gap: 24, width: '100%', marginTop: 24 }}
    >
      {url && (
        <EmbedFrame
          title={title}
          allow={URL_ALLOW}
          src={url}
          sandbox={getEmbedUrlSandbox(url)}
          height={clampEmbedHeight(properties.embedUrlHeight) ?? EMBED_DEFAULT_HEIGHT}
        />
      )}
      {htmlDocument && (
        <EmbedFrame
          title={title}
          allow={HTML_ALLOW}
          srcDoc={htmlDocument}
          sandbox={SANDBOX}
          height={htmlHeight}
        />
      )}
    </div>
  )
}
