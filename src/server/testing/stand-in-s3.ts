import { createServer } from 'node:http'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

import type { R2Config } from '../storage/r2-config.ts'

const BUCKET = 'test'
const PAGE = 2
const METADATA = 'x-amz-meta-'

type Kept = { bytes: Buffer; modified: Date; metadata: Record<string, string> }

export type StandInS3 = {
  config: R2Config
  objects: Map<string, Kept>
  /** Each request as `GET sources/abc`, oldest first. */
  requests: string[]
  close(): Promise<void>
}

/** The few S3 requests the app makes of R2, answered from memory, two objects to a page. */
export async function startStandInS3(): Promise<StandInS3> {
  const objects = new Map<string, Kept>()
  const requests: string[] = []
  const server = createServer((request, response) => {
    answer(objects, requests, request, response).catch((error: unknown) => {
      response.writeHead(500).end(String(error))
    })
  })
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve)
  })
  const { port } = server.address() as AddressInfo
  return {
    config: {
      endpoint: `http://127.0.0.1:${port}`,
      bucket: BUCKET,
      accessKeyId: 'key',
      secretAccessKey: 'secret',
    },
    objects,
    requests,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve())
        server.closeAllConnections()
      }),
  }
}

async function answer(
  objects: Map<string, Kept>,
  requests: string[],
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const url = new URL(request.url ?? '/', 'http://localhost')
  const key = decodeURIComponent(url.pathname.slice(`/${BUCKET}/`.length))
  requests.push(`${request.method} ${key}`)
  if (request.headers.authorization === undefined) {
    response.writeHead(403).end()
    return
  }
  if (request.method === 'GET' && key === '') {
    response.writeHead(200, { 'content-type': 'application/xml' })
    response.end(page(objects, url.searchParams))
    return
  }
  if (request.method === 'PUT') {
    const parts: Buffer[] = []
    for await (const part of request) parts.push(Buffer.from(part))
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
    response.writeHead(404, { 'content-type': 'application/xml' })
    response.end(
      request.method === 'HEAD'
        ? undefined
        : '<Error><Code>NoSuchKey</Code><Message>None.</Message></Error>',
    )
    return
  }
  response.writeHead(200, {
    'content-length': found.bytes.byteLength,
    'last-modified': found.modified.toUTCString(),
    ...found.metadata,
  })
  response.end(request.method === 'HEAD' ? undefined : found.bytes)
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
