import {
  DeleteObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand
} from '@aws-sdk/client-s3'
import { promises as fs } from 'fs'
import { dirname, resolve } from 'path'

import { FORM_ENCRYPTION_KEY, S3_BUCKET, UPLOAD_DIR } from '@environments'
import { decryptBytes, encryptBytes } from '@utils'

import { getS3Client, isS3Configured } from './storage'

// Files that are never served from a public address. They share the bucket or folder of the public
// uploads, which on many servers anyone can read, so they are encrypted. The dot keeps
// serve-static away from the folder.
const ROOT = '.private'

function privatePath(key: string): string {
  if (!key.split('/').every(segment => /^[\w-]+$/.test(segment))) {
    throw new Error('Invalid private file key')
  }
  return `${ROOT}/${key}`
}

export async function savePrivateFile(key: string, bytes: Uint8Array): Promise<void> {
  const path = privatePath(key)
  const body = encryptBytes(bytes, FORM_ENCRYPTION_KEY)

  if (isS3Configured()) {
    await getS3Client().send(
      new PutObjectCommand({
        Body: body,
        Bucket: S3_BUCKET,
        ContentLength: body.length,
        ContentType: 'application/octet-stream',
        Key: path
      })
    )
    return
  }

  const file = resolve(UPLOAD_DIR, path)
  await fs.mkdir(dirname(file), { recursive: true })
  await fs.writeFile(file, body, { flag: 'wx' })
}

// Null when there is no such file, or not one that this server can decrypt
export async function readPrivateFile(key: string): Promise<Uint8Array | null> {
  const path = privatePath(key)
  let body: Uint8Array

  try {
    if (isS3Configured()) {
      const object = await getS3Client().send(
        new GetObjectCommand({ Bucket: S3_BUCKET, Key: path })
      )
      body = await object.Body!.transformToByteArray()
    } else {
      body = await fs.readFile(resolve(UPLOAD_DIR, path))
    }
  } catch (error: any) {
    if (error?.code === 'ENOENT' || error?.name === 'NoSuchKey') return null
    throw error
  }

  try {
    return decryptBytes(body, FORM_ENCRYPTION_KEY)
  } catch {
    return null
  }
}

// Everything below the key
export async function deletePrivateFiles(key: string): Promise<void> {
  const path = privatePath(key)

  if (!isS3Configured()) {
    await fs.rm(resolve(UPLOAD_DIR, path), { recursive: true, force: true })
    return
  }

  const client = getS3Client()
  let token: string | undefined
  do {
    const page = await client.send(
      new ListObjectsV2Command({
        Bucket: S3_BUCKET,
        ContinuationToken: token,
        Prefix: `${path}/`
      })
    )
    // One by one: not every S3-compatible server can delete several at once
    for (const { Key } of page.Contents ?? []) {
      await client.send(new DeleteObjectCommand({ Bucket: S3_BUCKET, Key }))
    }
    token = page.NextContinuationToken
  } while (token)
}
