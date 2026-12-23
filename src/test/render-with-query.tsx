import { QueryClientProvider } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import type { RenderResult } from '@testing-library/react'

import { createQueryClient } from '@/features/app/query-client'

/** Renders a component that reads or changes server data, without the rest of the app. */
export function renderWithQuery(
  ui: React.ReactElement,
): RenderResult & { queryClient: QueryClient } {
  const queryClient = createQueryClient()
  return {
    ...render(
      <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>,
    ),
    queryClient,
  }
}
