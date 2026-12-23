import type { AnyContractRouter } from '@orpc/contract'
import { isContractProcedure } from '@orpc/contract'

import type { RequestKind } from '@/features/api/request-kind'

export type Address = {
  method: string
  path: string
  kind: RequestKind
  /** Whether what it answers never changes. */
  isImmutable: boolean
}

const KINDS: ReadonlySet<unknown> = new Set<RequestKind>([
  'default',
  'queue',
  'ai',
  'picture',
  'upload',
])

function isRequestKind(value: unknown): value is RequestKind {
  return KINDS.has(value)
}

/** The method, path and kind of every endpoint in a contract. */
export function addressesOf(contract: AnyContractRouter): Address[] {
  if (isContractProcedure(contract)) {
    const { route, meta } = contract['~orpc']
    const { method, path } = route
    const kind: unknown = 'kind' in meta ? meta.kind : undefined
    if (method === undefined || path === undefined || !isRequestKind(kind)) {
      throw new Error('An endpoint must be made with endpoint().')
    }
    const isImmutable = 'isImmutable' in meta && meta.isImmutable === true
    return [{ method, path, kind, isImmutable }]
  }
  return Object.values(contract).flatMap(addressesOf)
}

/** Whether an address such as `/documents/abc` is one of `/documents/{id}`. */
export function isAt(pattern: string, path: string): boolean {
  const expected = pattern.split('/')
  const given = path.split('/')
  return (
    expected.length === given.length &&
    expected.every((part, index) =>
      part.startsWith('{') ? given[index] !== '' : part === given[index],
    )
  )
}

/** The endpoints the contract has at an address, one for each method; none when nothing is there. */
export function endpointsAt(
  contract: AnyContractRouter,
  path: string,
): Address[] {
  return addressesOf(contract).filter((address) => isAt(address.path, path))
}
