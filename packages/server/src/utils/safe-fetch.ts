import { BadRequestException } from '@nestjs/common'
import { Agent, fetch as undiciFetch } from 'undici'

import {
  assertSafeOutboundRequest,
  isIPv4,
  isIPv6,
  isLocalHostname,
  isPrivateAddress
} from './outbound-url'

const MAX_RESPONSE_BYTES = 20 * 1024 * 1024

// Hostnames on a private network (e.g. a Docker service) are checked after DNS resolution.
export function assertProviderProtocol(url: URL) {
  if (url.protocol === 'https:') return
  const host = url.hostname
  if (
    url.protocol === 'http:' &&
    (isPrivateAddress(host) ||
      isLocalHostname(host) ||
      (process.env.ALLOW_PRIVATE_OUTBOUND === 'true' && !isIPv4(host) && !isIPv6(host)))
  ) {
    return
  }
  throw new BadRequestException('Enter a valid base URL')
}

// fetch for addresses that people enter. Refuses private networks like the webhooks do, connects
// to the address that was checked, and doesn't follow redirects.
export const safeFetch = (async (input: string | URL, init?: RequestInit) => {
  const url = new URL(String(input))
  assertProviderProtocol(url)
  const { lookup } = await assertSafeOutboundRequest(url.href)
  if (lookup && url.protocol === 'http:') {
    // Inspect the pinned addresses used for this connection, without a second DNS lookup.
    await new Promise<void>((resolve, reject) => {
      lookup(url.hostname, { all: true }, (error, addresses) => {
        if (error) return reject(error)
        if (!addresses.every(({ address }) => isPrivateAddress(address))) {
          return reject(new BadRequestException('Enter a valid base URL'))
        }
        resolve()
      })
    })
  }
  const dispatcher = new Agent({
    connect: { lookup: lookup as any },
    maxResponseSize: MAX_RESPONSE_BYTES
  })
  try {
    return await undiciFetch(url, { ...(init as any), redirect: 'error', dispatcher })
  } finally {
    // Graceful close waits for a streaming response to finish. Do not block its consumer.
    void dispatcher.close()
  }
}) as unknown as typeof fetch
