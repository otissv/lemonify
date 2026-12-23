import type { AnyContractRouter } from '@orpc/contract'
import { isContractProcedure } from '@orpc/contract'

import { endpointMetaSchema } from '@/features/api/endpoint'
import type { EndpointMeta } from '@/features/api/endpoint'

export type Address = EndpointMeta & {
  method: string
  path: string
}

/** What an endpoint says of itself beside its address; refused when it was not made with `endpoint()`, so none is served without its rules. */
export function endpointMetaOf(meta: unknown): EndpointMeta {
  const parsed = endpointMetaSchema.safeParse(meta)
  if (parsed.success) return parsed.data
  throw new Error('An endpoint must be made with endpoint().', {
    cause: parsed.error,
  })
}

/** The method, path and rules of every endpoint in a contract. */
export function addressesOf(contract: AnyContractRouter): Address[] {
  if (isContractProcedure(contract)) {
    const { route, meta } = contract['~orpc']
    const { method, path } = route
    if (method === undefined || path === undefined) {
      throw new Error('An endpoint must have a method and a path.')
    }
    return [{ method, path, ...endpointMetaOf(meta) }]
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

/** The endpoints there are at an address, one for each method; none when nothing is there. */
export function endpointsAt(
  addresses: ReadonlyArray<Address>,
  path: string,
): Address[] {
  return addresses.filter((address) => isAt(address.path, path))
}
