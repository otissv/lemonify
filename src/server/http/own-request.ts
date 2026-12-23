import '@tanstack/react-start/server-only'

import { getRequestHeaders, getRequestIP } from '@tanstack/react-start/server'

import { getRuntime } from './runtime.ts'

const UNKNOWN_ADDRESS = 'unknown'
/** Who is asking, which is all that a page being made passes on. */
const PASSED_ON = 'cookie'

/** Answers what a page asks of the API while the server makes it, for the person whose page it is. */
export async function answerOwnRequest(request: Request): Promise<Response> {
  const { api } = await getRuntime()
  const headers = new Headers(request.headers)
  const cookie = getRequestHeaders().get(PASSED_ON)
  if (cookie !== null) headers.set(PASSED_ON, cookie)
  return api.handle(
    new Request(request, { headers }),
    getRequestIP() ?? UNKNOWN_ADDRESS,
  )
}
