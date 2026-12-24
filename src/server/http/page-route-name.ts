import { MCP_PATH } from '@/features/agents/agent-addresses'

import { isSystemPath } from './system-routes.ts'

/** What pages are called in the metrics, all together: a person's address of one names their document. */
export const PAGE_ROUTE = 'page'

const COUNTED_ELSEWHERE = ['/api/', '/.well-known/']

/** Whether a request is for a page of the website, and not for one of the addresses that count their own requests. */
export function isPage(pathname: string): boolean {
  return (
    pathname !== MCP_PATH &&
    !isSystemPath(pathname) &&
    !COUNTED_ELSEWHERE.some((prefix) => pathname.startsWith(prefix))
  )
}
