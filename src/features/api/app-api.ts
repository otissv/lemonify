import { createIsomorphicFn } from '@tanstack/react-start'

import { createApiClient } from '@/features/api/api-client'
import { API_PREFIX } from '@/features/api/api-address'
import { TAB_ID } from '@/features/realtime/tab-id'
import { TAB_HEADER } from '@/features/realtime/realtime-events'

/** While a page is made on the server the API answers in the same process, so the host is never looked up. */
const OWN_HOST = 'http://localhost'

const apiUrl = createIsomorphicFn()
  .server((): string => OWN_HOST + API_PREFIX)
  .client((): string => window.location.origin + API_PREFIX)

/** Asks as the person whose page is being made, or, in the browser, as this tab. */
const send = createIsomorphicFn()
  .server(async (request: Request): Promise<Response> => {
    const { answerOwnRequest } = await import('@/server/http/own-request')
    return answerOwnRequest(request)
  })
  .client((request: Request): Promise<Response> => {
    request.headers.set(TAB_HEADER, TAB_ID)
    return fetch(request)
  })

/** The API as the website calls it. */
export const appApi = createApiClient({ url: apiUrl, fetch: send })
