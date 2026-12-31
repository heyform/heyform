import { S3Client } from '@aws-sdk/client-s3'

import {
  S3_ACCESS_KEY_ID,
  S3_BUCKET,
  S3_ENDPOINT,
  S3_REGION,
  S3_SECRET_ACCESS_KEY
} from '@environments'
import { helper } from '@heyform-inc/utils'

export function getS3Client(): S3Client {
  return new S3Client({
    endpoint: S3_ENDPOINT,
    region: S3_REGION,
    credentials: {
      accessKeyId: S3_ACCESS_KEY_ID,
      secretAccessKey: S3_SECRET_ACCESS_KEY
    }
  })
}

export function isS3Configured(): boolean {
  return (
    helper.isValid(S3_ENDPOINT) &&
    helper.isValid(S3_REGION) &&
    helper.isValid(S3_BUCKET) &&
    helper.isValid(S3_ACCESS_KEY_ID) &&
    helper.isValid(S3_SECRET_ACCESS_KEY)
  )
}
