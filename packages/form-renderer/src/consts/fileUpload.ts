export const ACCEPTED_FILE_MIMES = [
  'image/jpeg',
  'image/png',
  'image/bmp',
  'image/gif',
  'image/heic',
  'image/heif',
  'text/plain',
  'text/markdown',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/csv',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/pdf',
  'video/mp4',
  'video/x-ms-wmv',
  'application/x-bzip',
  'application/x-bzip2',
  'application/epub+zip',
  'application/gzip',
  'application/zip',
  'application/vnd.rar',
  'application/x-7z-compressed'
]

export function normalizeUploadFile(file: File): File {
  const extension = file.name.split('.').pop()?.toLowerCase()
  const inferredType =
    extension === 'heic' ? 'image/heic' : extension === 'heif' ? 'image/heif' : undefined

  if (!inferredType || (file.type && file.type !== 'application/octet-stream')) {
    return file
  }

  return new File([file], file.name, {
    type: inferredType,
    lastModified: file.lastModified
  })
}

export const MAX_FILE_SIZE = '10MB'
