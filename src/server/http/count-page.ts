import type { AnsweredRequest } from '../metrics/request-metrics.ts'
import { PAGE_ROUTE, isPage } from './page-route-name.ts'

const FAILED_STATUS = 500

/** Makes a page and counts it, also when it could not be made; what counts its own requests is only passed on. */
export async function countPage<T extends { response: Response }>(
  { method, url }: Request,
  count: (answered: AnsweredRequest) => Promise<void>,
  makePage: () => Promise<T>,
): Promise<T> {
  if (!isPage(new URL(url).pathname)) return makePage()
  const started = performance.now()
  const answered = (status: number): Promise<void> =>
    count({
      method,
      route: PAGE_ROUTE,
      status,
      ms: performance.now() - started,
    })
  let page: T
  try {
    page = await makePage()
  } catch (error) {
    const status = error instanceof Response ? error.status : FAILED_STATUS
    // Why there is no page says more than why it could not be counted.
    await answered(status).catch(() => undefined)
    throw error
  }
  await answered(page.response.status)
  return page
}
