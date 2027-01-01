import { PutObjectCommand } from '@aws-sdk/client-s3'
import { promises as fs } from 'fs'
import { memoryStorage } from 'multer'
import { basename, extname, resolve } from 'path'

import {
  APP_HOMEPAGE_URL,
  S3_BUCKET,
  S3_ENDPOINT,
  S3_PUBLIC_URL,
  UPLOAD_DIR,
  UPLOAD_FILE_TYPES
} from '@environments'
import { helper, nanoid } from '@heyform-inc/utils'

import { getS3Client, isS3Configured } from './storage'

export * from './image'
export * from './private-files'

interface UploadType {
  extensions: string[]
  signature?: (buffer: Buffer) => boolean
  text?: boolean
}

export interface SavedUploadFile {
  bucket?: string
  filename: string
  key?: string
  location?: string
  mimetype: string
  originalname: string
  path?: string
  size: number
}

const startsWith = (buffer: Buffer, signature: number[]): boolean =>
  buffer.length >= signature.length && signature.every((byte, index) => buffer[index] === byte)

const isZip = (buffer: Buffer): boolean =>
  startsWith(buffer, [0x50, 0x4b, 0x03, 0x04]) ||
  startsWith(buffer, [0x50, 0x4b, 0x05, 0x06]) ||
  startsWith(buffer, [0x50, 0x4b, 0x07, 0x08])

const isOfficeOpenXml = (buffer: Buffer, directory: string): boolean =>
  isZip(buffer) &&
  buffer.includes(Buffer.from('[Content_Types].xml')) &&
  buffer.includes(Buffer.from(`${directory}/`))

const isLegacyOffice = (buffer: Buffer): boolean =>
  startsWith(buffer, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])

const HEIF_BRANDS = new Set([
  'heic',
  'heix',
  'hevc',
  'hevx',
  'heim',
  'heis',
  'hevm',
  'hevs',
  'heif',
  'mif1',
  'msf1'
])

const isHeif = (buffer: Buffer): boolean => {
  if (buffer.length < 16 || buffer.subarray(4, 8).toString('latin1') !== 'ftyp') {
    return false
  }

  const boxSize = buffer.readUInt32BE(0)

  if (boxSize > 0 && boxSize < 16) {
    return false
  }

  const end = Math.min(boxSize > 0 ? boxSize : buffer.length, buffer.length, 128)
  const brandAt = (offset: number) =>
    buffer
      .subarray(offset, offset + 4)
      .toString('latin1')
      .toLowerCase()

  if (HEIF_BRANDS.has(brandAt(8))) {
    return true
  }

  for (let offset = 16; offset + 4 <= end; offset += 4) {
    if (HEIF_BRANDS.has(brandAt(offset))) {
      return true
    }
  }

  return false
}

const UPLOAD_TYPES: Record<string, UploadType> = {
  'image/jpeg': {
    extensions: ['.jpg', '.jpeg'],
    signature: buffer => startsWith(buffer, [0xff, 0xd8, 0xff])
  },
  'image/png': {
    extensions: ['.png'],
    signature: buffer => startsWith(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  },
  'image/bmp': {
    extensions: ['.bmp'],
    signature: buffer => startsWith(buffer, [0x42, 0x4d])
  },
  'image/webp': {
    extensions: ['.webp'],
    signature: buffer =>
      startsWith(buffer, [0x52, 0x49, 0x46, 0x46]) &&
      buffer.length >= 12 &&
      buffer.subarray(8, 12).equals(Buffer.from('WEBP'))
  },
  'image/gif': {
    extensions: ['.gif'],
    signature: buffer =>
      buffer.subarray(0, 6).equals(Buffer.from('GIF87a')) ||
      buffer.subarray(0, 6).equals(Buffer.from('GIF89a'))
  },
  'image/heic': {
    extensions: ['.heic'],
    signature: isHeif
  },
  'image/heif': {
    extensions: ['.heif'],
    signature: isHeif
  },
  'text/plain': { extensions: ['.txt'], text: true },
  'text/markdown': { extensions: ['.md', '.markdown'], text: true },
  'text/csv': { extensions: ['.csv'], text: true },
  'application/pdf': {
    extensions: ['.pdf'],
    signature: buffer => buffer.subarray(0, 5).equals(Buffer.from('%PDF-'))
  },
  'application/msword': { extensions: ['.doc'], signature: isLegacyOffice },
  'application/vnd.ms-excel': { extensions: ['.xls'], signature: isLegacyOffice },
  'application/vnd.ms-powerpoint': { extensions: ['.ppt'], signature: isLegacyOffice },
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': {
    extensions: ['.docx'],
    signature: buffer => isOfficeOpenXml(buffer, 'word')
  },
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': {
    extensions: ['.xlsx'],
    signature: buffer => isOfficeOpenXml(buffer, 'xl')
  },
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': {
    extensions: ['.pptx'],
    signature: buffer => isOfficeOpenXml(buffer, 'ppt')
  },
  'video/mp4': {
    extensions: ['.mp4'],
    signature: buffer => buffer.length >= 12 && buffer.subarray(4, 8).equals(Buffer.from('ftyp'))
  },
  'video/x-ms-wmv': {
    extensions: ['.wmv'],
    signature: buffer => startsWith(buffer, [0x30, 0x26, 0xb2, 0x75, 0x8e, 0x66, 0xcf, 0x11])
  },
  'application/zip': { extensions: ['.zip'], signature: isZip },
  'application/vnd.rar': {
    extensions: ['.rar'],
    signature: buffer => startsWith(buffer, [0x52, 0x61, 0x72, 0x21, 0x1a, 0x07])
  },
  'application/x-7z-compressed': {
    extensions: ['.7z'],
    signature: buffer => startsWith(buffer, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c])
  }
}

function normalizeMimeType(mimeType: unknown): string {
  return String(mimeType || '')
    .split(';', 1)[0]
    .trim()
    .toLowerCase()
}

export function sanitizeUploadFilename(filename: unknown): string {
  const normalized = Array.from(basename(String(filename || '').replace(/\\/g, '/')))
    .map(character => {
      const codePoint = character.codePointAt(0) || 0
      return codePoint <= 0x1f || codePoint === 0x7f || character === '"' || character === "'"
        ? '_'
        : character
    })
    .join('')
    .trim()

  return (normalized || 'attachment').slice(0, 180)
}

export function getUploadType(filename: unknown, mimeType: unknown): UploadType | undefined {
  const normalizedMimeType = normalizeMimeType(mimeType)
  const uploadType = UPLOAD_TYPES[normalizedMimeType]
  const extension = extname(String(filename || '')).toLowerCase()

  if (
    !uploadType ||
    !UPLOAD_FILE_TYPES.includes(normalizedMimeType) ||
    !uploadType.extensions.includes(extension)
  ) {
    return
  }

  return uploadType
}

export function isUploadFileContentValid(file: {
  buffer?: Buffer
  mimetype?: string
  originalname?: string
}): boolean {
  const uploadType = getUploadType(file.originalname, file.mimetype)

  return !!uploadType && Buffer.isBuffer(file.buffer) && hasContentOf(uploadType, file.buffer)
}

// Whether the bytes look like a file of this type, whatever its name says
export function isContentOfType(mimeType: string, buffer: Buffer): boolean {
  return !!UPLOAD_TYPES[mimeType] && hasContentOf(UPLOAD_TYPES[mimeType], buffer)
}

function hasContentOf(uploadType: UploadType, buffer: Buffer): boolean {
  if (uploadType.text) {
    if (buffer.includes(0)) {
      return false
    }

    try {
      new TextDecoder('utf-8', { fatal: true }).decode(buffer)
      return true
    } catch {
      return false
    }
  }

  return uploadType.signature?.(buffer) === true
}

export function uploadFileFilter(
  _req: unknown,
  file: { mimetype?: string; originalname?: string },
  callback: (error: Error | null, acceptFile: boolean) => void
): void {
  callback(null, Boolean(getUploadType(file?.originalname, file?.mimetype)))
}

export function getMulterStorage() {
  // Keep uploads in bounded memory until their form/session context and contents have been
  // validated. This prevents rejected requests from leaving local or S3 objects behind.
  return memoryStorage()
}

export function getUploadContentDisposition(
  filename: unknown,
  mimeType: unknown,
  forceAttachment = false
): string {
  const safeFilename = sanitizeUploadFilename(filename)
  const disposition =
    !forceAttachment && normalizeMimeType(mimeType).startsWith('image/') ? 'inline' : 'attachment'
  const encodedFilename = encodeURIComponent(safeFilename).replace(
    /['()]/g,
    character => `%${character.charCodeAt(0).toString(16).toUpperCase()}`
  )

  return `${disposition}; filename="attachment"; filename*=UTF-8''${encodedFilename}`
}

function getS3Location(key: string): string {
  const prefix = helper.isValid(S3_PUBLIC_URL)
    ? S3_PUBLIC_URL.replace(/\/+$/, '')
    : `${S3_ENDPOINT.replace(/\/+$/, '')}/${S3_BUCKET}`

  return `${prefix}/${key}`
}

export function getUploadUrl({ filename, location }: SavedUploadFile): string {
  const homepage = APP_HOMEPAGE_URL.replace(/\/+$/, '')
  return location ?? `${homepage}/static/upload/${encodeURIComponent(filename)}`
}

export async function saveUploadedFile(file: {
  buffer: Buffer
  mimetype: string
  originalname: string
  size: number
}): Promise<SavedUploadFile> {
  const mimeType = normalizeMimeType(file.mimetype)
  const extension = extname(file.originalname).toLowerCase()
  const filename = `${nanoid(24)}${extension}`
  const originalname = sanitizeUploadFilename(file.originalname)

  if (isS3Configured()) {
    await getS3Client().send(
      new PutObjectCommand({
        ACL: 'public-read',
        Body: file.buffer,
        Bucket: S3_BUCKET,
        ContentDisposition: getUploadContentDisposition(originalname, mimeType),
        ContentLength: file.buffer.length,
        ContentType: mimeType,
        Key: filename,
        Metadata: {
          originalFilename: encodeURIComponent(originalname)
        }
      })
    )

    return {
      bucket: S3_BUCKET,
      filename,
      key: filename,
      location: getS3Location(filename),
      mimetype: mimeType,
      originalname,
      size: file.buffer.length
    }
  }

  await fs.mkdir(UPLOAD_DIR, { recursive: true })
  const path = resolve(UPLOAD_DIR, filename)
  await fs.writeFile(path, file.buffer, { flag: 'wx' })

  return {
    filename,
    mimetype: mimeType,
    originalname,
    path,
    size: file.buffer.length
  }
}
