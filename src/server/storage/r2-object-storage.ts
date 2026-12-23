import { createReadStream, createWriteStream } from 'node:fs'
import { rm, stat } from 'node:fs/promises'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { setTimeout as delay } from 'node:timers/promises'

import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from '@aws-sdk/client-s3'

import { UnavailableError, ValidationError } from '../errors.ts'
import type {
  FetchedObject,
  ObjectMetadata,
  ObjectStorage,
  StoredObject,
} from './object-storage.ts'
import type { R2Config } from './r2-config.ts'

const UNREACHABLE = 'The file storage cannot be reached. Try again in a moment.'
const NOT_FOUND = 404
/** What a write that asks for a new object is answered when there is one, or another write is making it. */
const ALREADY_THERE: ReadonlySet<number> = new Set([409, 412])
/** The keys, or the bucket's name, are wrong. */
const REFUSALS: ReadonlySet<number> = new Set([400, 401, 403, NOT_FOUND])
const CONNECT_TIMEOUT_MS = 5000
/** How long a connection may say nothing before it is given up. */
const SILENCE_TIMEOUT_MS = 30_000
/** The SDK tries a request three times, but not one that sends a file, nor again once a file has begun to arrive. */
const ATTEMPTS = 3
const FIRST_WAIT_MS = 200

function isMissing(error: unknown): boolean {
  return (
    error instanceof S3ServiceException &&
    error.$metadata.httpStatusCode === NOT_FOUND &&
    error.name !== 'NoSuchBucket'
  )
}

function isRefusal(error: unknown): error is S3ServiceException {
  return (
    error instanceof S3ServiceException &&
    REFUSALS.has(error.$metadata.httpStatusCode ?? 0)
  )
}

function isAlreadyThere(error: unknown): boolean {
  return (
    error instanceof S3ServiceException &&
    ALREADY_THERE.has(error.$metadata.httpStatusCode ?? 0)
  )
}

/** Whether the SDK gave the request up, rather than the file failing on its way. */
function isRequestFailure(error: unknown): boolean {
  return error instanceof Error && '$metadata' in error
}

/** Does the work, and again after a longer wait each time while `isWorthRetrying` says so. */
async function trying<T>(
  work: () => Promise<T>,
  isWorthRetrying: (error: unknown) => boolean,
): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await work()
    } catch (error) {
      if (attempt === ATTEMPTS || !isWorthRetrying(error)) throw error
      await delay(FIRST_WAIT_MS * 2 ** (attempt - 1))
    }
  }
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

  /** The object as text, or undefined when there is none. Settings R2 refuses are a `ValidationError`. */
  async readText(key: string): Promise<string | undefined> {
    try {
      const { Body: body } = await this.#client.send(
        new GetObjectCommand({ Bucket: this.#bucket, Key: key }),
      )
      return (await body?.transformToString()) ?? ''
    } catch (error) {
      if (isMissing(error)) return undefined
      throw this.#refusedOrUnreachable(error)
    }
  }

  async writeText(key: string, text: string): Promise<void> {
    try {
      await this.#client.send(
        new PutObjectCommand({ Bucket: this.#bucket, Key: key, Body: text }),
      )
    } catch (error) {
      throw this.#refusedOrUnreachable(error)
    }
  }

  /** Writes the object only when there is none; false when there is, or another write got there first. */
  async createText(key: string, text: string): Promise<boolean> {
    try {
      await this.#client.send(
        new PutObjectCommand({
          Bucket: this.#bucket,
          Key: key,
          Body: text,
          IfNoneMatch: '*',
        }),
      )
      return true
    } catch (error) {
      if (isAlreadyThere(error)) return false
      throw this.#refusedOrUnreachable(error)
    }
  }

  #refusedOrUnreachable(error: unknown): ValidationError | UnavailableError {
    if (!isRefusal(error)) return unreachable(error)
    return new ValidationError(
      `Cloudflare R2 refused the bucket ${this.#bucket} (${error.name}). Check the R2_ settings.`,
      { cause: error },
    )
  }

  async put(
    key: string,
    file: string,
    metadata: ObjectMetadata = {},
  ): Promise<void> {
    const { size } = await stat(file)
    try {
      await trying(
        () =>
          this.#client.send(
            new PutObjectCommand({
              Bucket: this.#bucket,
              Key: key,
              Body: createReadStream(file),
              ContentLength: size,
              Metadata: { ...metadata },
            }),
          ),
        (error) => !isRefusal(error),
      )
    } catch (error) {
      throw unreachable(error)
    }
  }

  async fetch(key: string, file: string): Promise<FetchedObject | undefined> {
    try {
      return await trying(
        () => this.#download(key, file),
        (error) => !isRequestFailure(error),
      )
    } catch (error) {
      await rm(file, { force: true })
      if (isMissing(error)) return undefined
      throw unreachable(error)
    }
  }

  async #download(key: string, file: string): Promise<FetchedObject> {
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
