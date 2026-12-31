import type { HttpServer } from '@nestjs/common'
import helmet from 'helmet'

export function configureSecurityHeaders(server: HttpServer) {
  server.use(
    helmet({
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
      // Nothing frames HeyForm's own pages. Refusing its own origin too stops a website shown on
      // a form's ending from redirecting to the dashboard and laying a signed-in respondent's
      // session invisibly under the form.
      frameguard: { action: 'deny' },
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          baseUri: ["'none'"],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
          formAction: ["'self'"],
          // The dashboard and Stripe callback bootstrap inline. The share preview
          // inherits this policy in srcdoc and loads the embed script from unpkg.
          scriptSrc: [
            "'self'",
            "'unsafe-inline'",
            'https://js.stripe.com',
            'https://www.unpkg.com/@heyform-inc/',
            'https://unpkg.com/@heyform-inc/'
          ],
          styleSrc: ["'self'", "'unsafe-inline'", 'https:'],
          fontSrc: ["'self'", 'https:', 'data:'],
          imgSrc: ["'self'", 'https:', 'http:', 'data:', 'blob:'],
          connectSrc: ["'self'", 'https:', 'http:'],
          frameSrc: ["'self'", 'https:', 'http:']
        }
      }
    })
  )

  // Only the public form document supports third-party embedding and page apps.
  server.get('/form/:formId', (_req, res, next) => {
    res.removeHeader('X-Frame-Options')
    res.setHeader('Content-Security-Policy', "base-uri 'none'; object-src 'none'")
    next()
  })
}
