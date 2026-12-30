import type { Choice } from '@heyform-inc/shared-types-enums'

import { htmlUtils, isUnsafeUrlProtocol } from './html-utils'

function keepLinks(nodes: unknown, insideLink = false): any[] {
  if (!Array.isArray(nodes)) {
    return []
  }

  return nodes.flatMap((node): any[] => {
    if (typeof node === 'string') {
      // Editors write a space at the end of a line as a non-breaking one
      return [node.replace(/&nbsp;|\u00a0/g, ' ')]
    }

    if (!Array.isArray(node)) {
      return []
    }

    const [tag, body, attributes] = node

    if (tag === 'br') {
      return [' ']
    }

    const children = keepLinks(body, insideLink || tag === 'a')
    const href = String(attributes?.href || '').trim()

    if (
      tag !== 'a' ||
      insideLink ||
      !href ||
      isUnsafeUrlProtocol(href) ||
      !children.join('').trim()
    ) {
      return children
    }

    return [['a', children, { href }]]
  })
}

function hasLink(nodes: any[]): boolean {
  return nodes.some(node => Array.isArray(node))
}

// An option's label with its links as safe HTML that holds only text and links, or undefined
// when it has none: then `label` is all there is to show.
export function getChoiceLabelHTML(html: unknown, openLinksInNewTab?: boolean): string | undefined {
  if (typeof html !== 'string') {
    return
  }

  const nodes = keepLinks(htmlUtils.parse(html))

  return hasLink(nodes) ? htmlUtils.serialize(nodes, { openLinksInNewTab }) : undefined
}

// A copy of the option labelled with the HTML. `label` always holds the plain text, because
// that's what exports, emails, integrations and reports read.
export function setChoiceLabelHTML<T extends Choice>(choice: T, html: string): T {
  const { labelHTML: _, ...rest } = choice
  const labelHTML = getChoiceLabelHTML(html)

  return {
    ...rest,
    // From what's kept, so it reads the same as the label shown
    label: htmlUtils.plain(labelHTML ?? html).replace(/\u00a0/g, ' '),
    ...(labelHTML ? { labelHTML } : {})
  } as T
}
