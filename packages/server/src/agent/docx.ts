import { inflateRawSync } from 'zlib'

const MAX_XML_LENGTH = 30 * 1024 * 1024
const DOCUMENT = /^word\/document\d*\.xml$/

const ENTITIES: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }

function decoded(text: string): string {
  return text.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, decimal, hex, name) => {
    if (name) return ENTITIES[name] ?? all
    const code = decimal ? parseInt(decimal, 10) : parseInt(hex, 16)
    return code <= 0x10ffff ? String.fromCodePoint(code) : ''
  })
}

// Finds one file in a zip through the list at its end
function unzipped(zip: Buffer, name: RegExp): Buffer | undefined {
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
  if (end < 0) return
  let at = zip.readUInt32LE(end + 16)
  for (let left = zip.readUInt16LE(end + 10); left > 0; left--) {
    if (zip.readUInt32LE(at) !== 0x02014b50) return
    const nameEnd = at + 46 + zip.readUInt16LE(at + 28)
    if (name.test(zip.toString('utf8', at + 46, nameEnd))) {
      const local = zip.readUInt32LE(at + 42)
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28)
      const data = zip.subarray(start, start + zip.readUInt32LE(at + 20))
      // A small file can unpack to one that fills the memory
      return zip.readUInt16LE(at + 10) === 0
        ? data
        : inflateRawSync(data, { maxOutputLength: MAX_XML_LENGTH })
    }
    at = nameEnd + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32)
  }
}

// The inside of a tag (between < and >) that adds to the text
const TAG = /^(\/?)w:(t|tab|br|cr|p|tc|tr|numPr)(\s[^]*?)?\/?$/
const FALLBACK = '<mc:Fallback>'
const FALLBACK_END = '</mc:Fallback>'

// Word writes the text of shapes twice, the second time for old versions
function withoutFallbacks(xml: string): string {
  let kept = ''
  let at = 0
  for (;;) {
    const start = xml.indexOf(FALLBACK, at)
    if (start < 0) break
    const end = xml.indexOf(FALLBACK_END, start + FALLBACK.length)
    if (end < 0) break
    kept += xml.slice(at, start)
    at = end + FALLBACK_END.length
  }
  return kept + xml.slice(at)
}

// The text of a Word document, with list items and table rows on their own lines. Models don't
// read the file itself. Undefined when it isn't a document that can be read.
export function docxText(file: Buffer): string | undefined {
  let xml: string | undefined
  try {
    xml = unzipped(file, DOCUMENT)?.toString('utf8')
  } catch {
    // Damaged, or too large
  }
  if (xml === undefined) return

  // Kept as pieces: trimming the whole text at every table cell would copy it each time
  const text: string[] = []
  const endCell = () => {
    while (text.length > 0) {
      const last = text.pop()!.trimEnd()
      if (last) {
        text.push(last)
        break
      }
    }
    text.push(' | ')
  }
  // Scans with indexOf rather than a regex over the whole document: a crafted file with many
  // unclosed tags would make a regex try each one to the end, which takes minutes.
  const body = withoutFallbacks(xml)
  let at = body.indexOf('<')
  while (at >= 0) {
    const end = body.indexOf('>', at)
    if (end < 0) break
    // A stray < before the tag isn't part of it
    const start = body.lastIndexOf('<', end)
    const next = body.indexOf('<', end + 1)
    const match = TAG.exec(body.slice(start + 1, end))
    at = next
    if (!match) continue

    const [, closing, tag, attributes] = match
    if (closing) {
      if (tag === 'p' || tag === 'tr') text.push('\n')
      else if (tag === 'tc') endCell()
    } else if (tag === 't') text.push(decoded(body.slice(end + 1, next < 0 ? undefined : next)))
    else if (tag === 'numPr') text.push('- ')
    else if (tag === 'br' || tag === 'cr') text.push('\n')
    // With attributes it's a tab stop of the paragraph
    else if (tag === 'tab' && !attributes?.trim()) text.push('\t')
  }
  return text
    .join('')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}
