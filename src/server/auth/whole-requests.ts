import { z } from 'zod'

import { withRequestWhole } from '@/features/agents/agent-request'

const JSON_TYPE = 'application/json'
const LOCATION = 'location'

/** What Better Auth answers a page's own request with when the browser should go on to another page. */
const goesOnSchema = z.looseObject({
  redirect: z.literal(true),
  url: z.string(),
})

function isJson({ headers }: Response): boolean {
  return headers.get('content-type')?.startsWith(JSON_TYPE) === true
}

/**
 * The same answer, with an agent's request whole in the address of whichever
 * of our pages it goes on to. A sign-in can say where twice, in its headers
 * and in its body, which is what the page follows.
 */
export async function withWholeRequests(
  response: Response,
  siteUrl: string,
): Promise<Response> {
  return withWholeBody(withWholeLocation(response, siteUrl), siteUrl)
}

function withWholeLocation(response: Response, siteUrl: string): Response {
  const location = response.headers.get(LOCATION)
  if (location === null) return response
  const answer = new Response(response.body, response)
  answer.headers.set(LOCATION, withRequestWhole(location, siteUrl))
  return answer
}

async function withWholeBody(
  response: Response,
  siteUrl: string,
): Promise<Response> {
  if (!response.ok || !isJson(response)) return response
  const goesOn = goesOnSchema.safeParse(await response.clone().json())
  if (!goesOn.success) return response
  const url = withRequestWhole(goesOn.data.url, siteUrl)
  const headers = new Headers(response.headers)
  headers.delete('content-length')
  const { status } = response
  return Response.json({ ...goesOn.data, url }, { status, headers })
}
