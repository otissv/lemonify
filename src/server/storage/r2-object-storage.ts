import { createReadStream, createWriteStream } from 'node:fs'
import { rm, stat } from 'node:fs/promises'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from '@aws-sdk/client-s3'

import { UnavailableError } from '../errors.ts'
import type {
  FetchedObject,
  ObjectMetadata,
  ObjectStorage,
  StoredObject,
} from './object-storage.ts'
import type { R2Config } from './r2-config.ts'

const UNREACHABLE = 'The file storage cannot be reached. Try again in a moment.'
const NOT_FOUND = 404
const CONNECT_TIMEOUT_MS = 5000
/** How long a connection may say nothing before it is given up. */
const SILENCE_TIMEOUT_MS = 30_000

function isMissing(error: unknown): boolean {
  return (
    error instanceof S3ServiceException &&
    error.$metadata.httpStatusCode === NOT_FOUND &&
    error.name !== 'NoSuchBucket'
  )
}

function unreachable(error: unknown): UnavailableError {
  return new UnavailableError(UNREACHABLE, { cause: error })
}

/** Cloudflare R2, through its S3-compatible API (decision 28, "When to build cloud file storage?"). */
export class R2ObjectStorage implements ObjectStorage {
  readonly #client: S3Client
  readonly #bucket: string

  constructor(config: R2Config) {
    this.#bucket = config.bucket
    this.#client = new S3Client({
      region: 'auto',
      endpoint: config.endpoint,
      forcePathStyle: true,
      credentials: {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
      },
      requestHandler: {
        connectionTimeout: CONNECT_TIMEOUT_MS,
        socketTimeout: SILENCE_TIMEOUT_MS,
      },
      // R2 does not take the checksums newer SDKs add to every request.
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    })
  }

  async put(
    key: string,
    file: string,
    metadata: ObjectMetadata = {},
  ): Promise<void> {
    const { size } = await stat(file)
    try {
      await this.#client.send(
        new PutObjectCommand({
          Bucket: this.#bucket,
          Key: key,
          Body: createReadStream(file),
          ContentLength: size,
          Metadata: { ...metadata },
        }),
      )
    } catch (error) {
      throw unreachable(error)
    }
  }

  async fetch(key: string, file: string): Promise<FetchedObject | undefined> {
    try {
      const answer = await this.#client.send(
        new GetObjectCommand({ Bucket: this.#bucket, Key: key }),
      )
      if (!(answer.Body instanceof Readable)) {
        throw new Error('The storage sent no file.')
      }
      await pipeline(answer.Body, createWriteStream(file))
      return {
        metadata: answer.Metadata ?? {},
        modifiedMs: answer.LastModified?.getTime() ?? 0,
      }
    } catch (error) {
      await rm(file, { force: true })
      if (isMissing(error)) return undefined
      throw unreachable(error)
    }
  }

  async has(key: string): Promise<boolean> {
    try {
      await this.#client.send(
        new HeadObjectCommand({ Bucket: this.#bucket, Key: key }),
      )
      return true
    } catch (error) {
      if (isMissing(error)) return false
      throw unreachable(error)
    }
  }

  async remove(key: string): Promise<void> {
    try {
      await this.#client.send(
        new DeleteObjectCommand({ Bucket: this.#bucket, Key: key }),
      )
    } catch (error) {
      throw unreachable(error)
    }
  }

  async *list(prefix: string): AsyncIterable<StoredObject> {
    let next: string | undefined
    do {
      const page = await this.#page(prefix, next)
      for (const { Key: key, LastModified: modified } of page.Contents ?? []) {
        if (key === undefined || modified === undefined) continue
        yield { key, modifiedMs: modified.getTime() }
      }
      next = page.NextContinuationToken
    } while (next !== undefined)
  }

  async #page(prefix: string, after: string | undefined) {
    try {
      return await this.#client.send(
        new ListObjectsV2Command({
          Bucket: this.#bucket,
          Prefix: prefix,
          ContinuationToken: after,
        }),
      )
    } catch (error) {
      throw unreachable(error)
    }
  }

  close(): void {
    this.#client.destroy()
  }
}
