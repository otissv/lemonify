import { lookup } from 'node:dns/promises'
import type { ClientRequest, IncomingMessage } from 'node:http'
import https from 'node:https'
import type { RequestOptions } from 'node:https'
import { isIP } from 'node:net'

import { isPublicAddress } from './public-address.ts'

const TIMEOUT_MS = 10_000
const USER_AGENT = 'Lemonify-Webhooks/1'

export const NOT_PUBLIC = 'Its address is not on the public internet.'
const NOT_HTTPS = 'Its address does not start with https://.'
const NOT_FOUND = 'Its name was not found.'
const TOO_SLOW = 'It took too long to answer.'
const NOT_REACHED = 'No secure connection could be made to it.'

export type PostOutcome = {
  /** Null when there was no answer. */
  status: number | null
  /** Why it was not taken, for the person whose webhook it is; null when it was. */
  problem: string | null
}

/** Sends messages to apps, wherever they are. */
export interface WebhookPost {
  post(
    url: string,
    headers: Readonly<Record<string, string>>,
    body: string,
  ): Promise<PostOutcome>
  /** What stops an address from being sent to now; null when nothing does. */
  problemWith(url: string): Promise<string | null>
}

type WebhookPosterOptions = {
  /** Every address a name leads to. */
  resolve?: (host: string) => Promise<string[]>
  isPublic?: (address: string) => boolean
  send?: (options: RequestOptions) => ClientRequest
  timeoutMs?: number
}

type Destination = { url: URL; address: string }

async function resolveAll(host: string): Promise<string[]> {
  const found = await lookup(host, { all: true, verbatim: true })
  return found.map(({ address }) => address)
}

/** What `work` gives, or a failure as soon as the signal ends: a name can take longer to look up than a message may. */
async function before<T>(signal: AbortSignal, work: Promise<T>): Promise<T> {
  const ended = new Promise<never>((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), {
      once: true,
    })
  })
  return Promise.race([work, ended])
}

/** An address in a URL, without the brackets IPv6 has there. */
function hostOf({ hostname }: URL): string {
  return hostname.replace(/^\[|\]$/g, '')
}

function outcomeOf(status: number): PostOutcome {
  const isTaken = status >= 200 && status < 300
  return { status, problem: isTaken ? null : `It answered ${status}.` }
}

/**
 * Posts to addresses that people give, which could name a machine beside this
 * one. Every address a name leads to must be on the internet; the request goes
 * to the very address that was checked, so the name cannot lead elsewhere a
 * moment later; and an answer that sends it on is not followed.
 */
export class WebhookPoster implements WebhookPost {
  readonly #resolve: (host: string) => Promise<string[]>
  readonly #isPublic: (address: string) => boolean
  readonly #send: (options: RequestOptions) => ClientRequest
  readonly #timeoutMs: number

  constructor({
    resolve = resolveAll,
    isPublic = isPublicAddress,
    send = https.request,
    timeoutMs = TIMEOUT_MS,
  }: WebhookPosterOptions = {}) {
    this.#resolve = resolve
    this.#isPublic = isPublic
    this.#send = send
    this.#timeoutMs = timeoutMs
  }

  async problemWith(url: string): Promise<string | null> {
    const signal = AbortSignal.timeout(this.#timeoutMs)
    const found = await this.#destinationOf(url, signal)
    return typeof found === 'string' ? found : null
  }

  async post(
    url: string,
    headers: Readonly<Record<string, string>>,
    body: string,
  ): Promise<PostOutcome> {
    const signal = AbortSignal.timeout(this.#timeoutMs)
    const found = await this.#destinationOf(url, signal)
    if (typeof found === 'string') return { status: null, problem: found }
    try {
      return outcomeOf(await this.#request(found, headers, body, signal))
    } catch {
      return { status: null, problem: signal.aborted ? TOO_SLOW : NOT_REACHED }
    }
  }

  /** Where to send to, or what is wrong with it. */
  async #destinationOf(
    address: string,
    signal: AbortSignal,
  ): Promise<Destination | string> {
    const url = URL.parse(address)
    if (url?.protocol !== 'https:') return NOT_HTTPS
    const host = hostOf(url)
    const addresses =
      isIP(host) === 0
        ? await before(signal, this.#resolve(host)).catch(() => [])
        : [host]
    if (signal.aborted) return TOO_SLOW
    const [first] = addresses
    if (first === undefined) return NOT_FOUND
    if (!addresses.every((each) => this.#isPublic(each))) return NOT_PUBLIC
    return { url, address: first }
  }

  /** Gives the status, and lets go of the rest of the answer. */
  #request(
    { url, address }: Destination,
    headers: Readonly<Record<string, string>>,
    body: string,
    signal: AbortSignal,
  ): Promise<number> {
    const family = isIP(address)
    return new Promise((resolve, reject) => {
      const request = this.#send({
        method: 'POST',
        hostname: hostOf(url),
        port: url.port,
        path: `${url.pathname}${url.search}`,
        agent: false,
        signal,
        lookup: (_host, options, found) =>
          options.all === true
            ? found(null, [{ address, family }])
            : found(null, address, family),
        headers: {
          ...headers,
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
          'User-Agent': USER_AGENT,
        },
      })
      request.once('response', (response: IncomingMessage) => {
        resolve(response.statusCode ?? 0)
        response.destroy()
      })
      request.on('error', reject)
      request.end(body)
    })
  }
}
