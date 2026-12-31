import { BadRequestException } from '@nestjs/common'

import { deletePrivateFiles, readPrivateFile, savePrivateFile } from '@config'
import { Logger } from '@utils'

// What people attached in their chats. The files of a chat are kept together, and so are those of
// a person in a workspace, so they can be deleted together.
interface ChatFiles {
  teamId: string
  userId?: string
  chatId?: string
}

export interface AgentFile {
  filename: string
  mediaType: string
  bytes: Buffer
}

const logger = new Logger('AgentFiles')

const keyOf = ({ teamId, userId, chatId }: ChatFiles, id?: string) =>
  ['agent', teamId, userId, chatId, id].filter(segment => segment !== undefined).join('/')

export type AgentChatRef = Required<ChatFiles>

// The reason, such as a missing permission on the bucket, is for the people who run the server
function failed(error: unknown, message: string) {
  logger.error(`${message} ${error instanceof Error ? error.message : error}`)
  return new BadRequestException(message)
}

// The name and type go into the encrypted file, so there is nothing else to keep
export async function saveAgentFile(chat: AgentChatRef, id: string, file: AgentFile) {
  const { bytes, ...about } = file
  const header = Buffer.from(JSON.stringify(about))
  const length = Buffer.alloc(4)
  length.writeUInt32LE(header.length)
  try {
    await savePrivateFile(keyOf(chat, id), Buffer.concat([length, header, bytes]))
  } catch (error) {
    throw failed(error, "The file couldn't be saved. Try again later.")
  }
}

export async function readAgentFile(chat: AgentChatRef, id: string): Promise<AgentFile | null> {
  if (!/^\w{10,40}$/.test(id)) return null
  const saved = await readPrivateFile(keyOf(chat, id)).catch(error => {
    throw failed(error, "The attached files can't be read right now. Try again later.")
  })
  if (!saved) return null
  const content = Buffer.from(saved.buffer, saved.byteOffset, saved.byteLength)
  const start = 4 + content.readUInt32LE(0)
  return { ...JSON.parse(content.toString('utf8', 4, start)), bytes: content.subarray(start) }
}

// The chats are gone by now, so nobody can reach the files anymore. A failure only leaves them in
// the storage.
export async function deleteAgentFiles(files: ChatFiles): Promise<void> {
  try {
    await deletePrivateFiles(keyOf(files))
  } catch (error) {
    failed(error, `Could not delete the attachments in ${keyOf(files)}.`)
  }
}
