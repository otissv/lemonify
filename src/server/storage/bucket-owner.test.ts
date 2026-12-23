// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { UnavailableError, ValidationError } from '../errors.ts'
import { startStandInS3 } from '../testing/stand-in-s3.ts'
import type { StandInS3 } from '../testing/stand-in-s3.ts'
import { BUCKET_MARKER, checkBucketOwner, claimBucket } from './bucket-owner.ts'
import type { DatabaseIdentity } from './bucket-owner.ts'
import type { R2Config } from './r2-config.ts'

const PRODUCTION: DatabaseIdentity = {
  id: '0d6f0f0a-6a0e-4b53-9d0a-0f8a5f1c7a01',
  name: 'lemonify_production',
}
const STAGING: DatabaseIdentity = {
  id: '5b1f7c3e-2c55-4f0e-8a53-7f2f4f0f9b02',
  name: 'lemonify_staging',
}

let s3: StandInS3

beforeEach(async () => {
  s3 = await startStandInS3()
})

afterEach(() => s3.close())

function keep(key: string): void {
  s3.objects.set(key, {
    bytes: Buffer.from('pixels'),
    modified: new Date(),
    metadata: {},
  })
}

function marker(): unknown {
  return JSON.parse(s3.objects.get(BUCKET_MARKER)?.bytes.toString() ?? 'null')
}

describe('checkBucketOwner', () => {
  it('marks an empty bucket with the database, and lets that database in from then on', async () => {
    await checkBucketOwner(s3.config, PRODUCTION)
    expect(marker()).toEqual(PRODUCTION)
    keep('sources/a')

    await expect(
      checkBucketOwner(s3.config, PRODUCTION),
    ).resolves.toBeUndefined()
  })

  it('refuses another database, names both, and leaves the mark alone', async () => {
    await checkBucketOwner(s3.config, PRODUCTION)

    const refusal = checkBucketOwner(s3.config, STAGING)

    await expect(refusal).rejects.toThrow(ValidationError)
    await expect(refusal).rejects.toThrow(
      /belongs to the database lemonify_production, not to lemonify_staging/,
    )
    expect(marker()).toEqual(PRODUCTION)
  })

  it('refuses a copy of the database under another name, and another database of the same name', async () => {
    await checkBucketOwner(s3.config, PRODUCTION)

    for (const other of [
      { ...PRODUCTION, name: STAGING.name },
      { ...PRODUCTION, id: STAGING.id },
    ]) {
      await expect(checkBucketOwner(s3.config, other)).rejects.toThrow(
        ValidationError,
      )
    }
  })

  it('refuses a bucket that has files and no mark, and does not mark it', async () => {
    keep('luts/a')

    await expect(checkBucketOwner(s3.config, STAGING)).rejects.toThrow(
      /has files but does not say which database they belong to/,
    )
    expect(marker()).toBeNull()
  })

  it('refuses a mark it cannot read', async () => {
    keep(BUCKET_MARKER)

    await expect(checkBucketOwner(s3.config, STAGING)).rejects.toThrow(
      /mark .* cannot be read/,
    )
  })

  it('gives an empty bucket to one of two databases that start at once', async () => {
    const outcomes = await Promise.allSettled([
      checkBucketOwner(s3.config, PRODUCTION),
      checkBucketOwner(s3.config, STAGING),
    ])

    expect(outcomes.map(({ status }) => status).sort()).toEqual([
      'fulfilled',
      'rejected',
    ])
  })

  it('lets two servers of one database start at once', async () => {
    await expect(
      Promise.all([
        checkBucketOwner(s3.config, PRODUCTION),
        checkBucketOwner(s3.config, PRODUCTION),
      ]),
    ).resolves.toBeDefined()
  })

  it('names the settings to look at when the keys are refused, or there is no such bucket', async () => {
    const wrongs: Array<Partial<R2Config>> = [
      { accessKeyId: 'wrong' },
      { bucket: 'missing' },
    ]
    for (const wrong of wrongs) {
      const refusal = checkBucketOwner({ ...s3.config, ...wrong }, PRODUCTION)
      await expect(refusal).rejects.toThrow(ValidationError)
      await expect(refusal).rejects.toThrow(/Check the R2_ settings/)
    }
  })

  it('says the storage is unavailable when it cannot be reached', async () => {
    await expect(
      checkBucketOwner(
        { ...s3.config, endpoint: 'http://127.0.0.1:1' },
        PRODUCTION,
      ),
    ).rejects.toThrow(UnavailableError)
  })
})

describe('claimBucket', () => {
  it('gives the bucket to another database, and says whose it was', async () => {
    await checkBucketOwner(s3.config, PRODUCTION)

    const before = await claimBucket(s3.config, STAGING, s3.config.bucket)

    expect(before).toEqual(PRODUCTION)
    await expect(checkBucketOwner(s3.config, STAGING)).resolves.toBeUndefined()
    await expect(checkBucketOwner(s3.config, PRODUCTION)).rejects.toThrow(
      ValidationError,
    )
  })

  it('marks a bucket that has files and no mark, or one it cannot read', async () => {
    keep('sources/a')
    expect(
      await claimBucket(s3.config, STAGING, s3.config.bucket),
    ).toBeUndefined()
    keep(BUCKET_MARKER)
    expect(
      await claimBucket(s3.config, STAGING, s3.config.bucket),
    ).toBeUndefined()
    expect(marker()).toEqual(STAGING)
  })

  it('does nothing unless the bucket in the settings is the one named', async () => {
    for (const named of ['another', undefined]) {
      await expect(claimBucket(s3.config, STAGING, named)).rejects.toThrow(
        ValidationError,
      )
    }
    expect(marker()).toBeNull()
  })
})
