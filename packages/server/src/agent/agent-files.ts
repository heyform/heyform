import { AGENT_FILES } from '@heyform-inc/shared-types-enums'
import { BadRequestException } from '@nestjs/common'
import { type FilePart, type FileUIPart, type TextPart, type UIMessage, isFileUIPart } from 'ai'
import { extname } from 'path'

import { isContentOfType, sanitizeUploadFilename } from '@config'

import { type AgentChatRef, type AgentFile, readAgentFile } from './agent-file-store'
import { docxText } from './docx'

export const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const PDF = 'application/pdf'

const MEDIA_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  pdf: PDF,
  docx: DOCX,
  txt: 'text/plain',
  md: 'text/markdown',
  csv: 'text/csv'
}

// About 65,000 tokens
const MAX_TEXT_LENGTH = 200_000

// Files of the last 10 to 20 questions go to the model
const MAX_QUESTIONS = 20

// What a model can read, where the provider says so
export interface ModelReads {
  images?: boolean
  pdfs?: boolean
}

const isImage = (mediaType: string) => mediaType.startsWith('image/')

// Excel and the Windows Notepad can save text as UTF-16
function plainText(bytes: Buffer): string | undefined {
  const isUtf16 = bytes.length > 1 && bytes[0] === 0xff && bytes[1] === 0xfe
  try {
    const text = new TextDecoder(isUtf16 ? 'utf-16le' : 'utf-8', { fatal: true }).decode(bytes)
    return text.includes('\0') ? undefined : text
  } catch {
    return
  }
}

// For the files that go to the model as text, as not every model reads them otherwise
const textOf = ({ mediaType, bytes }: AgentFile) =>
  mediaType === DOCX ? docxText(bytes) : plainText(bytes)

const isText = (mediaType: string) => !isImage(mediaType) && mediaType !== PDF

// Goes by the name and the content. Browsers often don't know the type of a text file.
export function checkedFile(name: string, bytes: Buffer): AgentFile {
  const filename = sanitizeUploadFilename(name)
  const mediaType = MEDIA_TYPES[extname(filename).slice(1).toLowerCase()]
  if (!mediaType)
    throw new BadRequestException(
      "This file can't be attached. Use images, PDFs, Word documents (.docx) or text files."
    )

  const file = { filename, mediaType, bytes }
  if (isText(mediaType)) {
    const text = textOf(file)
    if (text !== undefined) {
      if (!text.trim()) throw new BadRequestException('There is no text in this file')
      if (text.length > MAX_TEXT_LENGTH)
        throw new BadRequestException('There is too much text in this file')
      return file
    }
  } else if (isContentOfType(mediaType, bytes)) return file
  throw new BadRequestException("This file is damaged, or isn't what its name says")
}

export const sizeOf = (part: FileUIPart) => Number(part.providerMetadata?.heyform?.size) || 0

const fileId = ({ url }: FileUIPart) => url.slice(url.lastIndexOf('/') + 1)

// How a file is kept in the chat. The web app shows it from the address, which only answers the
// owner of the chat.
export function filePart(
  { teamId, chatId }: AgentChatRef,
  id: string,
  { filename, mediaType, bytes }: AgentFile
): FileUIPart {
  return {
    type: 'file',
    mediaType,
    filename,
    url: `/api/workspaces/${teamId}/agent/chats/${chatId}/files/${id}`,
    providerMetadata: { heyform: { size: bytes.length } }
  }
}

const total = (questions: FileUIPart[][]) =>
  questions.flat().reduce((sum, part) => sum + sizeOf(part), 0)

// Which files still go along. Older ones are dropped in large steps, so the start of the chat
// stays the same for a while and stays cached.
export function recentFiles(messages: UIMessage[]): Set<FileUIPart> {
  let kept: FileUIPart[][] = []
  for (const { role, parts } of messages) {
    if (role !== 'user') continue
    kept.push(parts.filter(isFileUIPart))
    if (kept.length <= MAX_QUESTIONS && total(kept) <= AGENT_FILES.maxTotalSize) continue
    kept = kept.slice(-MAX_QUESTIONS / 2)
    while (kept.length > 1 && total(kept) > AGENT_FILES.maxTotalSize / 2) kept.shift()
  }
  return new Set(kept.flat())
}

// Kept with a message whose provider refused it, most likely for one of its files. Sending those
// again would make it refuse every message after it too.
export interface AgentQuestionMetadata {
  refused?: boolean
}

const attached = ({ filename }: FileUIPart, note: string): TextPart => ({
  type: 'text',
  text: `[The user attached ${JSON.stringify(filename)} here. ${note}]`
})

// The attachments of one chat, for one request
export class ChatFiles {
  private readonly files = new Map<string, Promise<AgentFile | null>>()

  constructor(private readonly chat: AgentChatRef) {}

  private read(id: string) {
    if (!this.files.has(id)) this.files.set(id, readAgentFile(this.chat, id))
    return this.files.get(id)!
  }

  // The browser only sends IDs, so the rest comes from what was saved
  async parts(ids: unknown): Promise<FileUIPart[]> {
    if (ids === undefined) return []
    if (!Array.isArray(ids) || !ids.every(id => typeof id === 'string'))
      throw new BadRequestException('Invalid files')
    if (ids.length > AGENT_FILES.maxCount)
      throw new BadRequestException(`Attach up to ${AGENT_FILES.maxCount} files`)

    const parts: FileUIPart[] = []
    for (const id of new Set<string>(ids)) {
      const file = await this.read(id)
      if (!file)
        throw new BadRequestException("An attached file isn't available anymore. Attach it again.")
      parts.push(filePart(this.chat, id, file))
    }
    if (total([parts]) > AGENT_FILES.maxTotalSize)
      throw new BadRequestException('The files in this message are too large together')
    return parts
  }

  // Puts what the files contain into the messages: providers can't fetch them from here
  async load(messages: UIMessage[], reads: ModelReads): Promise<UIMessage[]> {
    const recent = recentFiles(messages)

    return Promise.all(
      messages.map(async message => {
        if (message.role !== 'user' || !message.parts.some(isFileUIPart)) return message
        const { refused } = (message.metadata ?? {}) as AgentQuestionMetadata
        const parts = await Promise.all(
          message.parts.map(async part => {
            if (!isFileUIPart(part)) return part
            const data = refused
              ? attached(part, "The model couldn't read it, so it was left out.")
              : recent.has(part)
                ? await this.content(part, reads)
                : attached(
                    part,
                    'It was left out because the chat is long. Ask for it again if you need it.'
                  )
            return { type: 'data-file' as const, data }
          })
        )
        return { ...message, parts }
      })
    )
  }

  private async content(part: FileUIPart, reads: ModelReads): Promise<TextPart | FilePart> {
    const { mediaType, filename } = part
    if (isImage(mediaType) ? reads.images === false : mediaType === PDF && reads.pdfs === false)
      return attached(part, "You can't read this kind of file, so it was left out.")

    const id = fileId(part)
    const file = await this.read(id)
    if (!file) return attached(part, "It isn't available anymore.")
    if (!isText(mediaType)) {
      const { buffer, byteOffset, length } = file.bytes
      return { type: 'file', mediaType, filename, data: new Uint8Array(buffer, byteOffset, length) }
    }
    // Whoever wrote the file can't know the ID, so nothing in it can pass for the end
    return {
      type: 'text',
      text: `The user attached ${JSON.stringify(filename)}. Its content goes on until "End of file ${id}":\n${textOf(file)}\nEnd of file ${id}`
    }
  }
}

// Fails before anything is sent, when the model can't read what the last question comes with
export function assertReadable(messages: UIMessage[], modelName: string, reads: ModelReads) {
  const { role, parts } = messages[messages.length - 1]
  if (role !== 'user') return
  const files = parts.filter(isFileUIPart)
  const kind =
    reads.images === false && files.some(({ mediaType }) => isImage(mediaType))
      ? 'images'
      : reads.pdfs === false && files.some(({ mediaType }) => mediaType === PDF) && 'PDFs'
  if (kind)
    throw new BadRequestException(
      `${modelName} can't read ${kind}. Choose another model or remove them.`
    )
}
