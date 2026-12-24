// @vitest-environment node
import http from 'node:http'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { WebhookPoster } from './webhook-post.ts'

const LOOPBACK = '127.0.0.1'
const TIMEOUT_MS = 200

type Heard = { request: IncomingMessage; body: string }

let server: http.Server
let port: number
let heard: Heard[]
let respond: (request: IncomingMessage, response: ServerResponse) => void
let resolve: ReturnType<typeof vi.fn<(host: string) => Promise<string[]>>>

/** Sends over plain HTTP to a server on this machine, which counts as public here; the rest is as it is in use. */
function poster(
  isPublic: (address: string) => boolean = (address) => address === LOOPBACK,
) {
  return new WebhookPoster({
    resolve,
    isPublic,
    timeoutMs: TIMEOUT_MS,
    send: (options) => http.request({ ...options, protocol: 'http:' }),
  })
}

function post(url = `https://app.example:${port}/hook?a=1`) {
  return poster().post(url, { 'webhook-id': 'm1' }, '{"é":1}')
}

beforeEach(async () => {
  heard = []
  respond = (_request, response) => response.writeHead(204).end()
  resolve = vi.fn(async () => [LOOPBACK])
  server = http.createServer(async (request, response) => {
    const parts: Buffer[] = []
    for await (const part of request) parts.push(Buffer.from(part))
    heard.push({ request, body: Buffer.concat(parts).toString('utf8') })
    respond(request, response)
  })
  await new Promise<void>((done) => server.listen(0, LOOPBACK, done))
  port = (server.address() as AddressInfo).port
})

afterEach(async () => {
  server.closeAllConnections()
  await new Promise((done) => server.close(done))
})

describe('sending a message to an app', () => {
  it('posts it as JSON to the address its name was looked up to', async () => {
    expect(await post()).toEqual({ status: 204, problem: null })
    expect(heard).toHaveLength(1)
    const [{ request, body } = {} as Heard] = heard
    expect(request).toMatchObject({ method: 'POST', url: '/hook?a=1' })
    expect(request.headers).toMatchObject({
      host: `app.example:${port}`,
      'content-type': 'application/json',
      'content-length': '8',
      'user-agent': 'Lemonify-Webhooks/1',
      'webhook-id': 'm1',
    })
    expect(body).toBe('{"é":1}')
    expect(resolve).toHaveBeenCalledTimes(1)
  })

  it('counts every answer but a 2xx as not taken, and follows none elsewhere', async () => {
    for (const status of [302, 400, 410, 500]) {
      respond = (_request, response) =>
        response
          .writeHead(status, { location: 'https://elsewhere.test/' })
          .end()
      expect(await post()).toEqual({
        status,
        problem: `It answered ${status}.`,
      })
    }
    expect(heard).toHaveLength(4)
  })

  it('does not wait longer than it may', async () => {
    respond = () => undefined
    expect(await post()).toEqual({
      status: null,
      problem: 'It took too long to answer.',
    })
  })

  it('needs only the start of the answer, however long the rest is', async () => {
    respond = (_request, response) => {
      response.writeHead(200)
      const more = setInterval(() => response.write('x'.repeat(65_536)), 1)
      response.on('close', () => clearInterval(more))
    }
    expect(await post()).toEqual({ status: 200, problem: null })
  })

  it('says only that it could not connect when nothing is there', async () => {
    server.closeAllConnections()
    await new Promise((done) => server.close(done))
    expect(await post()).toEqual({
      status: null,
      problem: 'No secure connection could be made to it.',
    })
  })
})

describe('an address inside a network of our own', () => {
  const INSIDE = {
    status: null,
    problem: 'Its address is not on the public internet.',
  }

  it.each([
    'https://127.0.0.1/',
    'https://2130706433/',
    'https://0x7f.1/',
    'https://[::1]/',
    'https://[::ffff:127.0.0.1]/',
    'https://169.254.169.254/latest/meta-data',
  ])('is never sent to: %s', async (url) => {
    const { isPublicAddress } = await import('./public-address.ts')
    expect(await poster(isPublicAddress).post(url, {}, '{}')).toEqual(INSIDE)
    expect(resolve).not.toHaveBeenCalled()
  })

  it('is never sent to by a name that leads there, even among public ones', async () => {
    resolve.mockResolvedValue([LOOPBACK, '10.0.0.1'])
    expect(await post()).toEqual(INSIDE)
    expect(heard).toEqual([])
  })

  it('is never reached by a name that changes after it was checked: it is looked up once', async () => {
    resolve.mockResolvedValueOnce([LOOPBACK]).mockResolvedValue(['10.0.0.1'])
    expect((await post()).status).toBe(204)
    expect(resolve).toHaveBeenCalledTimes(1)
  })

  it('is refused for anything but https', async () => {
    expect(await post(`http://app.example:${port}/`)).toEqual({
      status: null,
      problem: 'Its address does not start with https://.',
    })
  })

  it('does not wait longer for a name than for an answer', async () => {
    resolve.mockReturnValue(new Promise(() => undefined))
    expect(await post()).toEqual({
      status: null,
      problem: 'It took too long to answer.',
    })
  })

  it('says when a name leads nowhere', async () => {
    const nowhere = { status: null, problem: 'Its name was not found.' }
    resolve.mockRejectedValueOnce(new Error('ENOTFOUND'))
    expect(await post()).toEqual(nowhere)
    resolve.mockResolvedValueOnce([])
    expect(await post()).toEqual(nowhere)
  })
})

describe('checking an address before it is kept', () => {
  it('finds the same problems without sending anything', async () => {
    expect(await poster().problemWith('https://app.example/')).toBeNull()
    resolve.mockResolvedValue(['10.0.0.1'])
    expect(await poster().problemWith('https://app.example/')).toBe(
      'Its address is not on the public internet.',
    )
    expect(heard).toEqual([])
  })
})
