import { useQuery } from '@tanstack/react-query'

import { API_PREFIX } from '@/features/api/api-address'
import { apiReferenceQuery } from '@/features/api-docs/api-document-query'
import { API_GUIDE } from '@/features/api-docs/api-guide'
import { ApiGuide } from '@/features/api-docs/api-guide-view'
import { ApiEndpoints, groupId } from '@/features/api-docs/api-reference-view'

const DOCUMENT_URL = `${API_PREFIX}/openapi.json`
const LINK =
  'underline underline-offset-2 hover:text-foreground focus-visible:outline-2'
const NAV_LINK = 'no-underline hover:underline focus-visible:outline-2'

function PageContents(): React.JSX.Element {
  const { data } = useQuery(apiReferenceQuery)
  return (
    <nav
      aria-label="On this page"
      className="sticky top-6 hidden max-h-[calc(100svh-3rem)] w-52 shrink-0 self-start overflow-y-auto lg:block"
    >
      <ul className="flex flex-col gap-1.5 text-caption text-muted-foreground">
        {API_GUIDE.map(({ id, title }) => (
          <li key={id}>
            <a className={NAV_LINK} href={`#${id}`}>
              {title}
            </a>
          </li>
        ))}
        <li>
          <a className={NAV_LINK} href="#endpoints">
            Endpoints
          </a>
          <ul className="flex flex-col gap-1.5 pt-1.5 pl-3">
            {data?.groups.map(({ tag }) => (
              <li key={tag}>
                <a className={NAV_LINK} href={`#${groupId(tag)}`}>
                  {tag}
                </a>
              </li>
            ))}
            {data !== undefined && (
              <li>
                <a className={NAV_LINK} href="#shapes">
                  Shapes
                </a>
              </li>
            )}
          </ul>
        </li>
      </ul>
    </nav>
  )
}

/** How to use the API: the guide, then every endpoint. Anyone can read it. */
export function DevelopersPage(): React.JSX.Element {
  return (
    <div className="mx-auto flex w-full max-w-5xl gap-10 px-4 py-10">
      <PageContents />
      <main className="flex min-w-0 flex-1 flex-col gap-10">
        <header className="flex flex-col gap-2">
          <h1 className="text-title-lg font-medium">The Lemonify API</h1>
          <p className="text-body-md text-muted-foreground">
            Everything the website does, your own apps and scripts can do. The
            same is written for programs in the{' '}
            <a className={LINK} href={DOCUMENT_URL}>
              OpenAPI document
            </a>
            .{' '}
            <a className={LINK} href="/">
              Open Lemonify
            </a>
          </p>
        </header>
        <ApiGuide />
        <ApiEndpoints />
      </main>
    </div>
  )
}
