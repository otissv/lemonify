import { screen, waitFor, within } from '@testing-library/react'
import { workflowView, workflowPage } from '@/test/workflow-fixtures'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { DocumentSummary } from '@/features/documents/document'
import { listDocuments } from '@/features/documents/documents-client'
import { listSources } from '@/features/sources/source-functions'
import {
  freeWorkflowName,
  listWorkflows,
} from '@/features/workflows/workflows-client'
import type { WorkflowView } from '@/features/workflows/workflow-view'

import { documentView, documentPage } from '@/test/document-fixtures'
import { renderApp } from '@/test/render-app'
import { resetStores } from '@/store/reset-stores'

vi.mock('@/features/documents/documents-client', () => ({
  listDocuments: vi.fn(),
  getDocument: vi.fn(),
  createDocument: vi.fn(),
  deleteDocument: vi.fn(),
  changeDocument: vi.fn(),
  undoDocument: vi.fn(),
  redoDocument: vi.fn(),
  updateDocument: vi.fn(),
}))
vi.mock('@/features/documents/upload-source', () => ({
  uploadSource: vi.fn(),
}))
vi.mock('@/features/sources/source-functions', () => ({
  listSources: vi.fn(),
  deleteSource: vi.fn(),
}))
vi.mock('@/features/workflows/workflows-client', () => ({
  listWorkflows: vi.fn(),
  createWorkflow: vi.fn(),
  updateWorkflow: vi.fn(),
  deleteWorkflow: vi.fn(),
  freeWorkflowName: vi.fn(),
}))

const MINUTE = 60_000

function minutesAgo(minutes: number): string {
  return new Date(Date.now() - minutes * MINUTE).toISOString()
}

function documentSummary(
  index: number,
  updatedAt: string,
  fileName = `photo-${index}.png`,
): DocumentSummary {
  const id = `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`
  const { source } = documentView([], id, fileName)
  return {
    id,
    name: `Photo ${index}`,
    source,
    revision: 0,
    detailsRevision: 0,
    updatedAt,
  }
}

function flowView(index: number, updatedAt: string): WorkflowView {
  return {
    ...workflowView(
      `10000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
      `Flow ${index}`,
    ),
    createdAt: updatedAt,
    updatedAt,
  }
}

function page(): HTMLElement {
  return screen.getByRole('main')
}

describe('HomePage', () => {
  beforeEach(() => {
    resetStores()
    vi.mocked(listDocuments).mockResolvedValue(documentPage())
    vi.mocked(listWorkflows).mockResolvedValue(workflowPage())
    vi.mocked(freeWorkflowName).mockResolvedValue('Workflow 1')
    vi.mocked(listSources).mockResolvedValue([])
  })

  afterEach(() => {
    vi.resetAllMocks()
  })

  it('welcomes you with the app name, a subtitle and the sections', async () => {
    await renderApp()

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Lemonify' }),
    ).toBeInTheDocument()
    expect(within(page()).getByText('Edit and process images')).toBeVisible()
    expect(
      within(page())
        .getAllByRole('heading', { level: 2 })
        .map((heading) => heading.textContent),
    ).toEqual(['Start', 'Recent'])
  })

  describe('links', () => {
    it('are blue and never underlined, in Start and Recent alike', async () => {
      vi.mocked(listDocuments).mockResolvedValue(
        documentPage(documentSummary(1, minutesAgo(5), 'a.png')),
      )
      await renderApp()
      const start = await screen.findByRole('list', { name: 'Start' })
      const recent = await screen.findByRole('list', { name: 'Recent images' })
      const actions = within(start).getAllByRole('button')
      const links = [
        ...within(start).getAllByRole('link'),
        ...within(recent).getAllByRole('link'),
      ]

      expect(actions).toHaveLength(3)
      for (const element of [...actions, ...links]) {
        expect(element).toHaveClass('text-link')
        expect(element.className).not.toMatch(/underline/)
      }
    })
  })

  describe('start', () => {
    it('offers to open an image, with the file chooser behind it', async () => {
      const user = userEvent.setup()
      await renderApp()
      const input = await screen.findByLabelText('Choose an image')
      const click = vi.spyOn(input as HTMLInputElement, 'click')

      await user.click(
        within(page()).getByRole('button', { name: 'Open image…' }),
      )

      expect(click).toHaveBeenCalledTimes(1)
    })

    it('opens the library to open an image from it', async () => {
      const user = userEvent.setup()
      await renderApp()

      await user.click(
        within(page()).getByRole('button', { name: 'Open library image…' }),
      )

      expect(
        await screen.findByRole('dialog', { name: 'Open library image' }),
      ).toBeInTheDocument()
    })

    it('links to the library page', async () => {
      const user = userEvent.setup()
      const { router } = await renderApp()

      const link = within(page()).getByRole('link', { name: 'Library' })
      expect(link).toHaveAttribute('href', '/library')
      await user.click(link)

      await waitFor(() => {
        expect(router.state.location.pathname).toBe('/library')
      })
    })

    it('links to the LUTs page', async () => {
      const user = userEvent.setup()
      const { router } = await renderApp()

      const link = within(page()).getByRole('link', { name: 'LUTs' })
      expect(link).toHaveAttribute('href', '/luts')
      await user.click(link)

      await waitFor(() => {
        expect(router.state.location.pathname).toBe('/luts')
      })
    })

    it('opens the dialog to add a workflow', async () => {
      const user = userEvent.setup()
      await renderApp()

      await user.click(
        within(page()).getByRole('button', { name: 'New workflow…' }),
      )

      expect(
        await screen.findByRole('dialog', { name: 'Add workflow' }),
      ).toBeInTheDocument()
    })

    it('has exactly one file chooser and one picker for the whole app', async () => {
      await renderApp()

      expect(await screen.findAllByLabelText('Choose an image')).toHaveLength(1)
    })
  })

  describe('recent', () => {
    it('says so when there are no images yet', async () => {
      await renderApp()

      expect(await screen.findByText('No recent images yet.')).toBeVisible()
      expect(
        within(page()).queryByRole('list', { name: 'Recent images' }),
      ).not.toBeInTheDocument()
    })

    it('lists the newest changed first, each linking to its document, with its file and age', async () => {
      const older = documentSummary(1, minutesAgo(120), 'old.png')
      const newer = documentSummary(2, minutesAgo(5), 'new.png')
      vi.mocked(listDocuments).mockResolvedValue(documentPage(newer, older))
      await renderApp()

      const list = await screen.findByRole('list', { name: 'Recent images' })
      const links = within(list).getAllByRole('link')

      expect(links.map((link) => link.getAttribute('href'))).toEqual([
        `/documents/${newer.id}`,
        `/documents/${older.id}`,
      ])
      expect(links[0]).toHaveTextContent('Photo 2')
      expect(links[0]).toHaveTextContent('new.png')
      expect(links[0]).toHaveTextContent('5 minutes ago')
      expect(links[1]).toHaveTextContent('2 hours ago')
    })

    it('asks for the eight changed last', async () => {
      vi.mocked(listDocuments).mockResolvedValue(
        documentPage(
          ...Array.from({ length: 8 }, (_, index) =>
            documentSummary(index + 1, minutesAgo(index + 1)),
          ),
        ),
      )
      await renderApp()

      const list = await screen.findByRole('list', { name: 'Recent images' })

      expect(within(list).getAllByRole('link')).toHaveLength(8)
      expect(listDocuments).toHaveBeenCalledWith(
        { q: '', sort: 'changed', limit: 8 },
        expect.anything(),
      )
    })
  })

  describe('workflows', () => {
    it('is not shown when there are none', async () => {
      await renderApp()
      await screen.findByText('No recent images yet.')

      expect(
        within(page()).queryByRole('heading', { name: 'Workflows' }),
      ).not.toBeInTheDocument()
    })

    it('asks for the five changed last, each linking to its workflow', async () => {
      vi.mocked(listWorkflows).mockResolvedValue(
        workflowPage(
          ...Array.from({ length: 5 }, (_, index) =>
            flowView(7 - index, minutesAgo((index + 1) * 10)),
          ),
        ),
      )
      await renderApp()

      const list = await screen.findByRole('list', { name: 'Recent workflows' })
      const links = within(list).getAllByRole('link')

      expect(links.map((link) => link.textContent)).toEqual([
        expect.stringContaining('Flow 7'),
        expect.stringContaining('Flow 6'),
        expect.stringContaining('Flow 5'),
        expect.stringContaining('Flow 4'),
        expect.stringContaining('Flow 3'),
      ])
      expect(listWorkflows).toHaveBeenCalledWith(
        expect.objectContaining({ sort: 'changed', limit: 5 }),
        expect.anything(),
      )
      expect(links[0]).toHaveAttribute(
        'href',
        '/workflows/10000000-0000-4000-8000-000000000007',
      )
    })
  })
})
