import { AGENT_FILES } from '@heyform-inc/shared-types-enums'
import type { FileUIPart } from 'ai'
import { t } from 'i18next'

import { AgentService } from '@/services'

const MEGABYTE = 1024 * 1024
// Models scale images down to about this, so a larger one only takes longer to send
const MAX_IMAGE_SIDE = 2000
const MAX_IMAGE_SIZE = 5 * MEGABYTE
const JPEG = 'image/jpeg'

export const isPdf = (name: string) => /\.pdf$/i.test(name)
export const isImage = ({ type, name }: Pick<File, 'type' | 'name'>) =>
  type.startsWith('image/') || /\.(png|jpe?g|webp|heic|heif)$/i.test(name)

const extensionOf = (name: string) => /\.([^.]+)$/.exec(name)?.[1].toLowerCase() ?? ''

async function decoded(file: File): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file)
  const image = new Image()
  try {
    image.src = url
    await image.decode()
    return image
  } finally {
    URL.revokeObjectURL(url)
  }
}

function drawn(image: HTMLImageElement, scale: number, type: string): Promise<Blob | null> {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
  const context = canvas.getContext('2d')!
  if (type === JPEG) {
    // It has no transparency, which would turn black
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
  }
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  return new Promise(resolve => canvas.toBlob(resolve, type, 0.9))
}

// Photos are always drawn again, which turns them upright and leaves out where they were taken.
// Other images only when they are large, or of a kind that models don't read.
async function preparedImage(file: File): Promise<File> {
  const kept = { 'image/png': 'png', 'image/webp': 'webp' }[file.type]
  const image = await decoded(file).catch(() => null)
  const longest = image ? Math.max(image.naturalWidth, image.naturalHeight) : 0
  if (!image || !longest)
    throw new Error(t(kept || file.type === JPEG ? 'agent.files.damaged' : 'agent.files.type'))

  const nameFor = (extension: string) => `${file.name.replace(/\.[^.]*$/, '')}.${extension}`
  if (kept && longest <= MAX_IMAGE_SIDE && file.size <= MAX_IMAGE_SIZE)
    return extensionOf(file.name) === kept
      ? file
      : new File([file], nameFor(kept), { type: file.type })

  // A drawing has no size of its own
  const isDrawing = file.type === 'image/svg+xml'
  const scale = isDrawing ? MAX_IMAGE_SIDE / 2 / longest : Math.min(1, MAX_IMAGE_SIDE / longest)
  const isPhoto = !/^image\/(png|webp|gif|bmp|svg\+xml)$/.test(file.type)
  let blob = await drawn(image, scale, isPhoto ? JPEG : 'image/png')
  if (blob && blob.size > MAX_IMAGE_SIZE) blob = await drawn(image, scale, JPEG)
  if (!blob) throw new Error(t('agent.files.damaged'))
  return new File([blob], nameFor(blob.type === JPEG ? 'jpg' : 'png'), { type: blob.type })
}

// What is sent for a file that someone picked. Throws when it can't be attached.
export async function preparedFile(file: File): Promise<File> {
  if (!isImage(file) && !AGENT_FILES.extensions.includes(extensionOf(file.name)))
    throw new Error(t('agent.files.type'))
  const prepared = isImage(file) ? await preparedImage(file) : file
  if (prepared.size > AGENT_FILES.maxSize)
    throw new Error(t('agent.files.tooLarge', { max: AGENT_FILES.maxSize / MEGABYTE }))
  return prepared
}

// So that sending again after a failure only uploads what is missing
const uploaded = new WeakMap<File, { chatId: string; part: FileUIPart }>()

export function uploadFiles(workspaceId: string, chatId: string, files: File[]) {
  return Promise.all(
    files.map(async file => {
      const before = uploaded.get(file)
      if (before?.chatId === chatId) return before.part
      const part = await AgentService.attach(workspaceId, chatId, file)
      uploaded.set(file, { chatId, part })
      return part
    })
  )
}
