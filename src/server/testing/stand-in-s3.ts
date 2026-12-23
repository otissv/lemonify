import { createServer } from 'node:http'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

import type { R2Config } from '../storage/r2-config.ts'

const BUCKET = 'test'
/** The one bucket that is never there. */
const NO_BUCKET = 'missing'
/** What the stand-in lets in; anything else is refused. */
export const STAND_IN_KEYS = {
  accessKeyId: 'key',
  secretAccessKey: 'secret',
} as const
const PAGE = 2
const METADATA = 'x-amz-meta-'

type Kept = { bytes: Buffer; modified: Date; metadata: Record<string, string> }

type Buckets = Map<string, Map<string, Kept>>

export type StandInS3 = {
  /** One of its buckets; any other name is a bucket of its own, made when it is first used. */
  config: R2Config
  /** What the bucket of `config` holds. */
  objects: Map<string, Kept>
  /** Each request as `GET sources/abc`, oldest first. */
  requests: string[]
  /** How many of the next requests fail as R2 does when it is briefly unwell, and how many files are cut off halfway. */
  failures: { next: number; cut: number }
  close(): Promise<void>
}

/** The few S3 requests the app makes of R2, answered from memory, two objects to a page. */
export async function startStandInS3(): Promise<StandInS3> {
  const objects = new Map<string, Kept>()
  const buckets: Buckets = new Map([[BUCKET, objects]])
  const requests: string[] = []
  const failures = { next: 0, cut: 0 }
  const server = createServer((request, response) => {
    if (failures.next > 0) {
      failures.next -= 1
      request.resume()
      requests.push(`${request.method} failed`)
      refuse(response, 500, 'InternalError', request.method !== 'HEAD')
      return
    }
    answer(buckets, requests, failures, request, response).catch(
      (error: unknown) => {
        response.writeHead(500).end(String(error))
      },
    )
  })
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve)
  })
  const { port } = server.address() as AddressInfo
  return {
    config: {
      endpoint: `http://127.0.0.1:${port}`,
      bucket: BUCKET,
      ...STAND_IN_KEYS,
    },
    objects,
    requests,
    failures,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve())
        server.closeAllConnections()
      }),
  }
}

function refuse(
  response: ServerResponse,
  status: number,
  code: string,
  hasBody: boolean,
): void {
  response.writeHead(status, { 'content-type': 'application/xml' })
  response.end(
    hasBody ? `<Error><Code>${code}</Code><Message>No.</Message></Error>` : '',
  )
}

function bucketIn(buckets: Buckets, name: string): Map<string, Kept> {
  const objects = buckets.get(name) ?? new Map<string, Kept>()
  buckets.set(name, objects)
  return objects
}

async function answer(
  buckets: Buckets,
  requests: string[],
  failures: StandInS3['failures'],
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const url = new URL(request.url ?? '/', 'http://localhost')
  const [, bucket = '', ...names] = url.pathname.split('/')
  const key = decodeURIComponent(names.join('/'))
  const hasBody = request.method !== 'HEAD'
  requests.push(`${request.method} ${key}`)
  const signed = `Credential=${STAND_IN_KEYS.accessKeyId}/`
  if (request.headers.authorization?.includes(signed) !== true) {
    refuse(response, 403, 'InvalidAccessKeyId', hasBody)
    return
  }
  if (bucket === NO_BUCKET) {
    refuse(response, 404, 'NoSuchBucket', hasBody)
    return
  }
  if (request.method === 'DELETE' && key === '') {
    buckets.delete(bucket)
    response.writeHead(204).end()
    return
  }
  const objects = bucketIn(buckets, bucket)
  if (request.method === 'GET' && key === '') {
    response.writeHead(200, { 'content-type': 'application/xml' })
    response.end(page(objects, url.searchParams))
    return
  }
  if (request.method === 'PUT') {
    const parts: Buffer[] = []
    for await (const part of request) parts.push(Buffer.from(part))
    if (request.headers['if-none-match'] === '*' && objects.has(key)) {
      refuse(response, 412, 'PreconditionFailed', hasBody)
      return
    }
    const metadata: Record<string, string> = {}
    for (const [name, value] of Object.entries(request.headers)) {
      if (name.startsWith(METADATA)) metadata[name] = String(value)
    }
    objects.set(key, {
      bytes: Buffer.concat(parts),
      modified: new Date(),
      metadata,
    })
    response.writeHead(200).end()
    return
  }
  if (request.method === 'DELETE') {
    objects.delete(key)
    response.writeHead(204).end()
    return
  }
  const found = objects.get(key)
  if (found === undefined) {
    refuse(response, 404, 'NoSuchKey', hasBody)
    return
  }
  response.writeHead(200, {
    'content-length': found.bytes.byteLength,
    'last-modified': found.modified.toUTCString(),
    ...found.metadata,
  })
  if (hasBody && failures.cut > 0) {
    failures.cut -= 1
    const half = found.bytes.subarray(0, found.bytes.byteLength / 2)
    response.write(half, () => response.destroy())
    return
  }
  response.end(hasBody ? found.bytes : undefined)
}

function page(objects: Map<string, Kept>, asked: URLSearchParams): string {
  const prefix = asked.get('prefix') ?? ''
  const after = asked.get('continuation-token') ?? ''
  const names: string[] = []
  for (const name of [...objects.keys()].sort()) {
    if (name.startsWith(prefix) && name > after) names.push(name)
  }
  const shown = names.slice(0, PAGE)
  const more = names.length > shown.length
  const contents = shown.map(
    (name) =>
      `<Contents><Key>${name}</Key><LastModified>${objects.get(name)?.modified.toISOString()}</LastModified></Contents>`,
  )
  const next = more
    ? `<NextContinuationToken>${shown.at(-1)}</NextContinuationToken>`
    : ''
  return `<?xml version="1.0"?><ListBucketResult><IsTruncated>${more}</IsTruncated>${next}${contents.join('')}</ListBucketResult>`
}
