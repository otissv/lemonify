import { readFileSync } from 'node:fs'

import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { apiDocumentSchema } from '@/features/api-docs/api-document-contract'
import { API_GUIDE } from '@/features/api-docs/api-guide'
import { DevelopersPage } from '@/features/api-docs/developers-page'
import { appApi } from '@/features/api/app-api'
import { renderWithQuery } from '@/test/render-with-query'

vi.mock('@/features/api/app-api', () => ({
  appApi: { apiDocument: { get: vi.fn() } },
}))

const read = vi.mocked(appApi.apiDocument.get)
const document = apiDocumentSchema.parse(
  JSON.parse(readFileSync('docs/api/openapi.v1.json', 'utf8')),
)

beforeEach(() => {
  read.mockReset()
})

describe('DevelopersPage', () => {
  it('has the whole guide before the endpoints are read', () => {
    read.mockReturnValue(new Promise(() => undefined))
    renderWithQuery(<DevelopersPage />)
    for (const { title } of API_GUIDE) {
      expect(screen.getByRole('heading', { name: title })).toBeInTheDocument()
    }
    expect(
      screen.getByRole('row', { name: /read_only_key/ }),
    ).toHaveTextContent('403')
    expect(screen.getByRole('status')).toHaveTextContent('Loading')
  })

  it('shows each endpoint with who may use it, what it takes and all it answers', async () => {
    read.mockResolvedValue(document)
    renderWithQuery(<DevelopersPage />)
    const group = await screen.findByRole('region', { name: 'API keys' })
    const summary = within(group).getByText('POST /api-keys')
    expect(within(group).queryByText('Who may use it')).not.toBeInTheDocument()
    await userEvent.click(summary)
    expect(
      await within(group).findByText(/Only you, signed in/),
    ).toBeInTheDocument()
    expect(group).toHaveTextContent('access: "read" | "full"')
    expect(group).toHaveTextContent('person_only')
  })

  it('links the shapes an endpoint names to where they are described', async () => {
    read.mockResolvedValue(document)
    renderWithQuery(<DevelopersPage />)
    const group = await screen.findByRole('region', { name: 'Documents' })
    await userEvent.click(
      within(group).getByText('POST /documents/{id}/changes'),
    )
    const link = await within(group).findByRole('link', {
      name: 'DocumentChange',
    })
    expect(link).toHaveAttribute('href', '#shape-DocumentChange')
    expect(
      window.document.getElementById('shape-DocumentChange'),
    ).not.toBeNull()
  })

  it('still has the guide when the endpoints cannot be loaded', async () => {
    read.mockRejectedValue(new Error('down'))
    renderWithQuery(<DevelopersPage />)
    expect(await screen.findByRole('alert')).toHaveTextContent('down')
    expect(
      screen.getByRole('heading', { name: 'Signing in' }),
    ).toBeInTheDocument()
  })
})
