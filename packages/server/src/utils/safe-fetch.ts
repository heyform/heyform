import { Agent, fetch as undiciFetch } from 'undici'

import { assertSafeOutboundRequest } from './outbound-url'

const MAX_RESPONSE_BYTES = 20 * 1024 * 1024

// fetch for addresses that people enter. Refuses private networks like the webhooks do, connects
// to the address that was checked, and doesn't follow redirects.
export const safeFetch = (async (input: string | URL, init?: RequestInit) => {
  const { lookup, url } = await assertSafeOutboundRequest(String(input))
  return undiciFetch(url, {
    ...(init as any),
    redirect: 'error',
    dispatcher: new Agent({
      connect: { lookup: lookup as any },
      maxResponseSize: MAX_RESPONSE_BYTES
    })
  })
}) as unknown as typeof fetch
