import { APPROVE_AGENT_PATH } from '@/features/agents/agent-addresses'
import { SIGN_IN_PATH } from '@/features/app/page-paths'

/** The name an agent's request has in the address of our own pages. */
export const REQUEST_NAME = 'request'
const SIGNATURE_NAME = 'sig'
const OWN_PAGES: ReadonlySet<string> = new Set([
  SIGN_IN_PATH,
  APPROVE_AGENT_PATH,
])
const OWN_COMPUTER: ReadonlySet<string> = new Set([
  'localhost',
  '127.0.0.1',
  '[::1]',
])
const MILLISECONDS = 1000

/**
 * Better Auth signs an agent's request and spreads it over the address of our
 * page, some names more than once. The router writes such an address anew,
 * which would break the signature, so the request goes under one name, whole.
 * Any other address is left as it is.
 */
export function withRequestWhole(address: string, siteUrl: string): string {
  const url = new URL(address, siteUrl)
  const isOurs = url.origin === new URL(siteUrl).origin
  if (!isOurs || !OWN_PAGES.has(url.pathname)) return address
  if (!url.searchParams.has(SIGNATURE_NAME)) return address
  return addressWithRequest(url.pathname, url.search.slice(1))
}

export function addressWithRequest(path: string, request: string): string {
  return `${path}?${new URLSearchParams({ [REQUEST_NAME]: request })}`
}

/** The agent's request in the address of a page, if there is one. */
export function requestIn(search: Record<string, unknown>): string | undefined {
  const request = search[REQUEST_NAME]
  return typeof request === 'string' && request !== '' ? request : undefined
}

/** What an agent asked for. The signature is checked where it is answered; one changed on the way is refused there. */
export type AgentRequest = {
  /** The address the agent is known by. */
  address: URL
  /** Where the answer goes. */
  returnsTo: URL
  scopes: string[]
  /** The person has until then to answer. */
  expiresAt: Date
}

/** Null when it is not a request at all. */
export function readRequest(request: string): AgentRequest | null {
  const values = new URLSearchParams(request)
  const address = URL.parse(values.get('client_id') ?? '')
  const returnsTo = URL.parse(values.get('redirect_uri') ?? '')
  const expires = Number(values.get('exp'))
  if (address === null || returnsTo === null || !(expires > 0)) return null
  const scopes = (values.get('scope') ?? '').split(' ').filter(Boolean)
  const expiresAt = new Date(expires * MILLISECONDS)
  return { address, returnsTo, scopes, expiresAt }
}

/** A request that can still be answered. */
export function isOpen(
  request: AgentRequest | null,
  now = new Date(),
): request is AgentRequest {
  return request !== null && now < request.expiresAt
}

/** Whether the answer goes to a program on the person's own computer, which any program there could be. */
export function returnsToOwnComputer({ protocol, hostname }: URL): boolean {
  const isWeb = protocol === 'https:' || protocol === 'http:'
  return !isWeb || OWN_COMPUTER.has(hostname)
}

/** Where the answer goes, in the words the person can check: a host, or the kind of link that opens an app. */
export function placeOf({ host, protocol }: URL): string {
  return host === '' ? protocol : host
}
