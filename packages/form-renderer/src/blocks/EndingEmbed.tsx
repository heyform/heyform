import type { FormField } from '@heyform-inc/shared-types-enums'
import type { FC } from 'react'

import { getEmbedHeight, getEmbedUrl } from '@heyform-inc/answer-utils'

// Only features that can't reach the respondent's devices or data. Browsers keep camera and
// microphone grants for the page's own site, so a grant given to one form's website would carry
// over, unasked, to every other author's form on the same HeyForm.
const ALLOW = 'autoplay; encrypted-media; fullscreen; picture-in-picture; web-share'

// Without allow-top-navigation the website can't replace the form, and without allow-modals it
// can't open alert() or prompt() boxes that look like the form's
const SANDBOX = 'allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox'

// A website on another origin keeps its own origin so its sign-ins and storage work. One on
// the form's origin doesn't, or its scripts could reach the respondent's HeyForm session. A
// website that redirects to the form's origin keeps these flags, so HeyForm's own pages also
// refuse to be framed (see configureSecurityHeaders).
function getSandbox(url: string): string {
  const isSameOrigin =
    typeof window !== 'undefined' && new URL(url).origin === window.location.origin

  return isSameOrigin ? SANDBOX : `${SANDBOX} allow-same-origin`
}

interface EndingEmbedProps {
  field: FormField
  // The builder canvas has no form store, so the caller translates the frame's title
  title: string
}

// Styled inline so the builder canvas, which doesn't load the renderer's stylesheet, matches
export const EndingEmbed: FC<EndingEmbedProps> = ({ field, title }) => {
  const { enableEmbedUrl, embedUrl, embedUrlHeight } = field.properties || {}
  const url = enableEmbedUrl ? getEmbedUrl(embedUrl) : undefined

  if (!url) {
    return null
  }

  return (
    <iframe
      className="heyform-ending-embed"
      title={title}
      src={url}
      sandbox={getSandbox(url)}
      allow={ALLOW}
      allowFullScreen
      referrerPolicy="strict-origin-when-cross-origin"
      style={{
        display: 'block',
        width: '100%',
        height: getEmbedHeight(embedUrlHeight),
        marginTop: 24,
        border: 0
      }}
    />
  )
}
