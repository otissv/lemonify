import '@tanstack/react-start/server-only'

import { getRuntime } from './runtime.ts'

/** What this server did and what waits in the queue, for a monitoring program with the token. */
export async function handleMetrics({
  request,
}: {
  request: Request
}): Promise<Response> {
  const { report } = await getRuntime()
  return report.answer(request)
}
