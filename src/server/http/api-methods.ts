import type { AppResponse } from './client-error.ts'

/** The methods an API route can be asked for; the framework answers HEAD and OPTIONS itself. */
export const ROUTE_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const

export type RouteMethod = (typeof ROUTE_METHODS)[number]

type RouteHandler<TParams> = (context: {
  request: Request
  params: TParams
}) => Promise<Response>

const NOT_FOUND = 404
const NOTHING_HERE = 'There is nothing at this address.'

/** Handlers that answer every method 404, for API addresses no route has. */
export function notFoundRoute<TParams>(): Record<
  RouteMethod,
  RouteHandler<TParams>
> {
  const missing: RouteHandler<TParams> = async () => {
    const body: AppResponse<never> = { data: [], error: NOTHING_HERE }
    return Response.json(body, { status: NOT_FOUND })
  }
  return {
    GET: missing,
    POST: missing,
    PUT: missing,
    PATCH: missing,
    DELETE: missing,
  }
}
