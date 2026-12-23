import { QueryClientProvider } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import type { RenderResult } from '@testing-library/react'

import { createQueryClient } from '@/features/app/query-client'

/** Renders a component that reads or changes server data, without the rest of the app. `seed` puts in what a page has read before it shows the component. */
export function renderWithQuery(
  ui: React.ReactNode,
  seed?: (client: QueryClient) => void,
): RenderResult & { queryClient: QueryClient } {
  const queryClient = createQueryClient()
  seed?.(queryClient)

  function provided(content: React.ReactNode): React.JSX.Element {
    return (
      <QueryClientProvider client={queryClient}>{content}</QueryClientProvider>
    )
  }

  const rendered = render(provided(ui))
  return {
    ...rendered,
    rerender: (next) => rendered.rerender(provided(next)),
    queryClient,
  }
}
