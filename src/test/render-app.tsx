import { QueryClientProvider } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import {
  RouterProvider,
  createMemoryHistory,
  createRootRouteWithContext,
  createRoute,
  createRouter,
  retainSearchParams,
} from '@tanstack/react-router'
import type { AnyRouter } from '@tanstack/react-router'

import { emptyAppData, loadAppData } from '@/features/app/load-app-data'
import { createQueryClient } from '@/features/app/query-client'
import { RootLayout } from '@/features/app/root-layout'
import { guardSession } from '@/features/app/session-guard'
import { DocumentPage } from '@/features/documents/document-page'
import { HomePage, RECENT_IMAGES } from '@/features/app/home-page'
import { DOCUMENT_LIST } from '@/features/documents/document-list-options'
import {
  loadDocumentList,
  openSavedDocumentList,
} from '@/features/documents/document-list-route'
import { listsInAddress, namesInAddress } from '@/features/lists/list-params'
import { LibraryPage } from '@/features/library/library-page'
import { LibrarySearchSchema } from '@/features/library/library-search'
import { LutsPage } from '@/features/luts/luts-page'
import { AI_CATALOGUES, AI_TOOLS_OFFERED } from '@/test/document-fixtures'
import { WorkflowPage } from '@/features/workflows/workflow-page'
import type { Actor } from '@/server/domain/actor'

export const TEST_ACTOR: Actor = { userId: 'user-1', name: 'Ann' }

let sessionActor: Actor | null = TEST_ACTOR

const rootRoute = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  validateSearch: listsInAddress(DOCUMENT_LIST),
  search: {
    middlewares: [retainSearchParams(namesInAddress(DOCUMENT_LIST))],
  },
  beforeLoad: ({ location }) => {
    guardSession(sessionActor, location.pathname)
    return { actor: sessionActor }
  },
  loader: ({ context }) =>
    context.actor === null ? emptyAppData() : loadAppData(),
  component: RootLayout,
})

const signInRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/sign-in',
  component: () => <h1>Sign in page</h1>,
})

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  loader: ({ context }) => context.queryClient.prefetchQuery(RECENT_IMAGES),
  component: HomePage,
})

const libraryRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/library',
  validateSearch: LibrarySearchSchema,
  component: LibraryPage,
})

const lutsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/luts',
  component: LutsPage,
})

const documentRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/documents/$id',
  beforeLoad: ({ params, location }) =>
    openSavedDocumentList(params.id, location.search),
  loader: ({ context, location }) =>
    loadDocumentList(context.queryClient, location.search),
  component: DocumentRoutePage,
})

function DocumentRoutePage(): React.JSX.Element {
  const { id } = documentRoute.useParams()
  return (
    <DocumentPage id={id} tools={AI_TOOLS_OFFERED} catalogues={AI_CATALOGUES} />
  )
}

const workflowRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/workflows/$id',
  component: WorkflowRoutePage,
})

function WorkflowRoutePage(): React.JSX.Element {
  const { id } = workflowRoute.useParams()
  return <WorkflowPage id={id} aiTools={[]} />
}

/** Renders the app layout and pages in a memory router, like the real route tree. */
export async function renderApp(
  path = '/',
  actor: Actor | null = TEST_ACTOR,
): Promise<{ router: AnyRouter; queryClient: QueryClient }> {
  sessionActor = actor
  const queryClient = createQueryClient()
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      indexRoute,
      libraryRoute,
      lutsRoute,
      documentRoute,
      workflowRoute,
      signInRoute,
    ]),
    context: { queryClient },
    history: createMemoryHistory({ initialEntries: [path] }),
  })
  await router.load()
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return { router, queryClient }
}
