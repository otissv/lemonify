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

import { createQueryClient } from '@/features/app/query-client'
import { RootLayout } from '@/features/app/root-layout'
import { ROOT_LISTS } from '@/features/app/root-lists'
import { guardSession } from '@/features/app/session-guard'
import { DocumentPage } from '@/features/documents/document-page'
import {
  HomePage,
  RECENT_IMAGES,
  RECENT_WORKFLOWS,
} from '@/features/app/home-page'
import {
  loadDocumentList,
  openSavedDocumentList,
} from '@/features/documents/document-list-route'
import type { Me } from '@/features/auth/auth-view'
import { exportFormatsQuery } from '@/features/export/export-formats-query'
import { ExportFormat } from '@/features/export/export-settings'
import { keybindingsQuery } from '@/features/keybindings/keybindings-queries'
import { listsInAddress, namesInAddress } from '@/features/lists/list-params'
import { LibraryPage } from '@/features/library/library-page'
import { loadLibrary, openSavedLibrary } from '@/features/library/library-route'
import { librarySearch } from '@/features/library/library-search'
import { LutsPage } from '@/features/luts/luts-page'
import { loadLuts, lutsSearch, openSavedLuts } from '@/features/luts/luts-route'
import { AI_CATALOGUES, AI_TOOLS_OFFERED } from '@/test/document-fixtures'
import {
  loadWorkflowList,
  openSavedWorkflowList,
} from '@/features/workflows/workflow-list-route'
import { WorkflowPage } from '@/features/workflows/workflow-page'

export const TEST_ACTOR: Me = {
  id: 'user-1',
  name: 'Ann',
  email: 'ann@example.com',
}

let sessionActor: Me | null = TEST_ACTOR

const rootRoute = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  validateSearch: listsInAddress(...ROOT_LISTS),
  search: {
    middlewares: [retainSearchParams(ROOT_LISTS.flatMap(namesInAddress))],
  },
  beforeLoad: ({ location }) => {
    guardSession(sessionActor, location.pathname)
    return { actor: sessionActor }
  },
  loader: async ({ context: { actor, queryClient } }) => {
    if (actor !== null) await queryClient.prefetchQuery(keybindingsQuery)
  },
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
  loader: async ({ context: { queryClient } }) => {
    await Promise.all([
      queryClient.prefetchQuery(RECENT_IMAGES),
      queryClient.prefetchQuery(RECENT_WORKFLOWS),
    ])
  },
  component: HomePage,
})

const libraryRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/library',
  validateSearch: librarySearch,
  beforeLoad: ({ location }) => openSavedLibrary(location.search),
  loader: ({ context, location }) =>
    loadLibrary(context.queryClient, location.search),
  component: LibraryPage,
})

const lutsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/luts',
  validateSearch: lutsSearch,
  beforeLoad: ({ location }) => openSavedLuts(location.search),
  loader: ({ context, location }) =>
    loadLuts(context.queryClient, location.search),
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
  beforeLoad: ({ params, location }) =>
    openSavedWorkflowList(params.id, location.search),
  loader: ({ context, location }) =>
    loadWorkflowList(context.queryClient, location.search),
  component: WorkflowRoutePage,
})

function WorkflowRoutePage(): React.JSX.Element {
  const { id } = workflowRoute.useParams()
  return <WorkflowPage id={id} aiTools={[]} />
}

/** Renders the app layout and pages in a memory router, like the real route tree. */
export async function renderApp(
  path = '/',
  actor: Me | null = TEST_ACTOR,
): Promise<{ router: AnyRouter; queryClient: QueryClient }> {
  sessionActor = actor
  const queryClient = createQueryClient()
  queryClient.setQueryData(
    exportFormatsQuery.queryKey,
    Object.values(ExportFormat),
  )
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
