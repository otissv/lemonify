import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { SourceSummary } from '@/features/documents/document'
import {
  createDocument,
  getDocument,
  listDocuments,
} from '@/features/documents/documents-client'
import {
  deleteSources,
  getSourceUsage,
  listSources,
} from '@/features/sources/source-functions'
import {
  changeWorkflow,
  getWorkflow,
  listWorkflows,
  runWorkflow,
} from '@/features/workflows/workflow-functions'
import { RunState } from '@/server/dao/workflow-dao'
import type { RunView } from '@/server/services/workflow-service'
import { resetStores } from '@/store/reset-stores'
import { filterByQuery } from '@/features/app/sidebar-search'
import {
  searchLibrary,
  searchWaiting,
  similarImages,
} from '@/features/sources/search-functions'
import { MatchedBy } from '@/features/sources/search-match'
import { documentView, documentPage } from '@/test/document-fixtures'
import { renderApp } from '@/test/render-app'
import { workflowView } from '@/test/workflow-fixtures'

vi.mock('@/features/auth/auth-client', () => ({ signOut: vi.fn() }))
vi.mock('@/features/documents/documents-client', () => ({
  listDocuments: vi.fn(),
  getDocument: vi.fn(),
  createDocument: vi.fn(),
}))
vi.mock('@/features/sources/source-functions', () => ({
  listSources: vi.fn(),
  deleteSource: vi.fn(),
  deleteSources: vi.fn(),
  getSourceUsage: vi.fn(),
}))
vi.mock('@/features/sources/caption-functions', () => ({
  imageCaption: vi.fn(async ({ data }: { data: { id: string } }) => ({
    sourceId: data.id,
    state: 'waiting',
    text: null,
    writtenBy: null,
  })),
  writeImageCaption: vi.fn(),
}))
vi.mock('@/features/sources/text-functions', () => ({
  imageText: vi.fn(async ({ data }: { data: { id: string } }) => ({
    sourceId: data.id,
    state: 'waiting',
    text: null,
  })),
  textScript: vi.fn(),
  setTextScript: vi.fn(),
}))
vi.mock('@/features/sources/search-functions', () => ({
  searchLibrary: vi.fn(),
  similarImages: vi.fn(),
  searchWaiting: vi.fn(),
}))
vi.mock('@/features/workflows/workflow-functions', () => ({
  listWorkflows: vi.fn(),
  getWorkflow: vi.fn(),
  changeWorkflow: vi.fn(),
  runWorkflow: vi.fn(),
  listWorkflowRuns: vi.fn(),
}))
vi.mock('@/features/render/render-functions', () => ({
  requestPreview: vi.fn().mockReturnValue(new Promise(() => undefined)),
  requestThumbnails: vi.fn().mockReturnValue(new Promise(() => undefined)),
  requestAiStep: vi.fn(),
}))
vi.mock('@/features/jobs/follow-job', () => ({
  waitForJob: vi.fn().mockReturnValue(new Promise(() => undefined)),
}))
vi.mock('@/features/jobs/job-functions', () => ({ cancelJob: vi.fn() }))

function source(id: string, fileName: string): SourceSummary {
  return {
    id,
    fileName,
    mediaType: 'image/png',
    bytes: 10,
    width: 4,
    height: 3,
  }
}

const CAT = source('cat', 'cat.png')
const DOG = source('dog', 'dog.png')
const OWL = source('owl', 'owl.png')

const THUMBNAILS = {
  ...workflowView('flow-1', 'Thumbnails'),
  inputs: ['cat', 'dog'],
}
const WATERMARK = { ...workflowView('flow-2', 'Watermark'), inputs: ['cat'] }

function details(): HTMLElement {
  return screen.getByRole('region', { name: 'Image properties' })
}

async function openWith(
  ...names: string[]
): Promise<ReturnType<typeof userEvent.setup>> {
  const user = userEvent.setup()
  const { router } = await renderApp('/library')
  routerRef.current = router
  const [first, ...rest] = names
  await user.click(
    await screen.findByRole('button', { name: `Select ${first}` }),
  )
  for (const name of rest) {
    await user.keyboard('{Control>}')
    await user.click(screen.getByRole('button', { name: `Select ${name}` }))
    await user.keyboard('{/Control}')
  }
  return user
}

const routerRef: {
  current: Awaited<ReturnType<typeof renderApp>>['router'] | undefined
} = {
  current: undefined,
}

function run(id: string): RunView {
  return {
    id,
    workflowId: 'flow-1',
    state: RunState.Running,
    sourceIds: ['cat'],
    items: [],
    jobs: {
      total: 1,
      waiting: 1,
      running: 0,
      done: 0,
      failed: 0,
      cancelled: 0,
    },
    errors: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    finishedAt: null,
  } as unknown as RunView
}

/** The server's search as far as file names go, over the library the server lists, with no meaning matches. */
function nameSearch() {
  return async ({ data }: { data: { q: string } }) => ({
    matches: filterByQuery(await listSources(), data.q, ({ fileName }) => [
      fileName,
    ]).map((found) => ({ source: found, by: MatchedBy.Name, score: null })),
    waiting: 0,
    notice: null,
  })
}

beforeEach(() => {
  resetStores()
  vi.mocked(searchWaiting).mockResolvedValue(0)
  vi.mocked(searchLibrary).mockImplementation(nameSearch())
  vi.mocked(similarImages).mockResolvedValue({
    matches: [],
    waiting: 0,
    notice: null,
  })
  vi.mocked(listDocuments).mockResolvedValue(documentPage())
  vi.mocked(listWorkflows).mockResolvedValue([THUMBNAILS, WATERMARK])
  vi.mocked(listSources).mockResolvedValue([CAT, DOG, OWL])
  vi.mocked(getSourceUsage).mockResolvedValue([])
})

afterEach(() => {
  vi.resetAllMocks()
})

describe('deleting from the library page', () => {
  it('asks first, deletes the selected images, and names each one that was kept and why', async () => {
    vi.mocked(deleteSources).mockResolvedValue({
      deleted: ['dog'],
      refused: [
        {
          id: 'cat',
          kind: 'conflict',
          reason:
            'This image is used by the workflow "Thumbnails". Remove it from there first.',
        },
      ],
    })
    const user = await openWith('cat.png', 'dog.png')

    await user.click(within(details()).getByRole('button', { name: 'Delete' }))
    const confirm = await screen.findByRole('alertdialog', {
      name: 'Delete 2 images?',
    })
    expect(confirm).toHaveTextContent('This cannot be undone.')
    await user.click(within(confirm).getByRole('button', { name: 'Delete' }))

    expect(deleteSources).toHaveBeenCalledWith({
      data: { ids: ['cat', 'dog'] },
    })
    expect(await within(details()).findByRole('alert')).toHaveTextContent(
      'cat.png was not deleted: This image is used by the workflow "Thumbnails". Remove it from there first.',
    )
    await waitFor(() => {
      expect(
        screen.queryByRole('button', { name: 'Select dog.png' }),
      ).not.toBeInTheDocument()
    })
    expect(
      within(details()).getByRole('heading', { name: 'cat.png' }),
    ).toBeVisible()
  })

  it('deletes nothing when the question is cancelled', async () => {
    const user = await openWith('dog.png')
    await within(details()).findByText('Nothing uses this image.')

    await user.click(within(details()).getByRole('button', { name: 'Delete' }))
    await user.click(
      within(
        await screen.findByRole('alertdialog', { name: 'Delete dog.png?' }),
      ).getByRole('button', { name: 'Cancel' }),
    )

    expect(deleteSources).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Select dog.png' })).toBeVisible()
  })

  it('says why the delete failed and keeps every image', async () => {
    vi.mocked(deleteSources).mockRejectedValue(new Error('Offline.'))
    const user = await openWith('dog.png', 'owl.png')

    await user.click(within(details()).getByRole('button', { name: 'Delete' }))
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'Delete',
      }),
    )

    expect(await within(details()).findByRole('alert')).toHaveTextContent(
      'Offline.',
    )
    expect(screen.getByRole('button', { name: 'Select owl.png' })).toBeVisible()
  })
})

describe('opening an image as a new document', () => {
  it('makes a document of the selected image and opens it', async () => {
    const opened = documentView(
      [],
      '00000000-0000-4000-8000-000000000042',
      'dog.png',
    )
    vi.mocked(createDocument).mockResolvedValue(opened)
    vi.mocked(getDocument).mockResolvedValue(opened)
    const user = await openWith('dog.png')

    await user.click(
      within(details()).getByRole('button', { name: 'Open as new document' }),
    )

    expect(createDocument).toHaveBeenCalledWith({ sourceId: 'dog' })
    await waitFor(() => {
      expect(routerRef.current?.state.location.pathname).toBe(
        `/documents/${opened.id}`,
      )
    })
  })

  it('makes one new document of each of several images, stays on the page, and links to each', async () => {
    const made = {
      dog: documentView([], '00000000-0000-4000-8000-000000000051', 'dog'),
      owl: documentView([], '00000000-0000-4000-8000-000000000052', 'owl'),
    }
    vi.mocked(createDocument).mockImplementation(async (data) =>
      'sourceId' in data && data.sourceId === 'dog' ? made.dog : made.owl,
    )
    const user = await openWith('dog.png', 'owl.png')
    expect(
      within(details()).queryByRole('button', { name: 'Open as new document' }),
    ).not.toBeInTheDocument()

    await user.click(
      within(details()).getByRole('button', { name: 'Open as new documents' }),
    )

    expect(vi.mocked(createDocument).mock.calls).toEqual([
      [{ sourceId: 'dog' }],
      [{ sourceId: 'owl' }],
    ])
    expect(await within(details()).findByRole('status')).toHaveTextContent(
      'Made 2 new documents.',
    )
    const links = within(
      within(details()).getByRole('list', { name: 'New documents' }),
    ).getAllByRole('link')
    expect(links.map((link) => link.textContent)).toEqual([
      'Open dog',
      'Open owl',
    ])
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      `/documents/${made.dog.id}`,
      `/documents/${made.owl.id}`,
    ])
    expect(routerRef.current?.state.location.pathname).toBe('/library')
  })

  it('says which images it could not make a document of, and keeps the ones it made', async () => {
    const dog = documentView([], '00000000-0000-4000-8000-000000000051', 'dog')
    vi.mocked(createDocument).mockImplementation(async (data) => {
      if ('sourceId' in data && data.sourceId === 'owl') {
        throw new Error('That image does not exist.')
      }
      return dog
    })
    const user = await openWith('dog.png', 'owl.png')

    await user.click(
      within(details()).getByRole('button', { name: 'Open as new documents' }),
    )

    expect(await within(details()).findByRole('alert')).toHaveTextContent(
      'owl.png was not opened: That image does not exist.',
    )
    expect(within(details()).getByRole('status')).toHaveTextContent(
      'Made 1 new document.',
    )
    expect(
      within(details()).getByRole('link', { name: 'Open dog' }),
    ).toHaveAttribute('href', `/documents/${dog.id}`)
  })
})

describe('what the last action said', () => {
  it('goes when another image is chosen, and stays while the refused images stay selected', async () => {
    vi.mocked(deleteSources).mockResolvedValue({
      deleted: [],
      refused: [{ id: 'dog', kind: 'conflict', reason: 'In use.' }],
    })
    const user = await openWith('dog.png')
    await within(details()).findByText('Nothing uses this image.')
    await user.click(within(details()).getByRole('button', { name: 'Delete' }))
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'Delete',
      }),
    )
    expect(await within(details()).findByRole('alert')).toHaveTextContent(
      'dog.png was not deleted: In use.',
    )

    await user.click(screen.getByRole('button', { name: 'Select owl.png' }))

    expect(within(details()).queryByRole('alert')).not.toBeInTheDocument()
  })
})

describe('adding images to a workflow', () => {
  it('adds the selected images to the chosen workflow’s input images, from its latest version', async () => {
    const latest = { ...WATERMARK, revision: 7, inputs: ['cat', 'other'] }
    vi.mocked(getWorkflow).mockResolvedValue(latest)
    vi.mocked(changeWorkflow).mockResolvedValue({ ...latest, revision: 8 })
    const user = await openWith('dog.png', 'owl.png')

    await user.click(
      within(details()).getByRole('button', { name: 'Add to workflow…' }),
    )
    const dialog = await screen.findByRole('dialog', {
      name: 'Add to workflow',
    })
    await user.selectOptions(
      within(dialog).getByRole('combobox', { name: 'Workflow' }),
      'Watermark',
    )
    await user.click(within(dialog).getByRole('button', { name: 'Add' }))

    await waitFor(() => {
      expect(changeWorkflow).toHaveBeenCalledWith({
        data: {
          id: 'flow-2',
          revision: 7,
          change: {
            type: 'set-inputs',
            sourceIds: ['cat', 'other', 'dog', 'owl'],
          },
        },
      })
    })
    expect(getWorkflow).toHaveBeenCalledWith({ data: { id: 'flow-2' } })
    expect(await within(details()).findByRole('status')).toHaveTextContent(
      'Added 2 images to Watermark.',
    )
    expect(
      screen.queryByRole('dialog', { name: 'Add to workflow' }),
    ).not.toBeInTheDocument()
  })

  it('changes nothing when the workflow has the images already', async () => {
    vi.mocked(getWorkflow).mockResolvedValue(THUMBNAILS)
    const user = await openWith('cat.png')

    await user.click(
      within(details()).getByRole('button', { name: 'Add to workflow…' }),
    )
    const dialog = await screen.findByRole('dialog', {
      name: 'Add to workflow',
    })
    await user.click(within(dialog).getByRole('button', { name: 'Add' }))

    expect(await within(details()).findByRole('status')).toHaveTextContent(
      'Thumbnails has these images already.',
    )
    expect(changeWorkflow).not.toHaveBeenCalled()
  })

  it('stays open and says why the images could not be added', async () => {
    vi.mocked(getWorkflow).mockResolvedValue(THUMBNAILS)
    vi.mocked(changeWorkflow).mockRejectedValue(
      new Error('This workflow was changed somewhere else.'),
    )
    const user = await openWith('owl.png')

    await user.click(
      within(details()).getByRole('button', { name: 'Add to workflow…' }),
    )
    const dialog = await screen.findByRole('dialog', {
      name: 'Add to workflow',
    })
    await user.click(within(dialog).getByRole('button', { name: 'Add' }))

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'This workflow was changed somewhere else.',
    )
  })
})

describe('running a workflow on the selected images', () => {
  it('offers only the workflows that have every selected image as an input image, and starts a run on them', async () => {
    vi.mocked(runWorkflow).mockResolvedValue(run('run-1'))
    const user = await openWith('cat.png', 'dog.png')

    await user.click(
      within(details()).getByRole('button', { name: 'Run workflow on these…' }),
    )
    const dialog = await screen.findByRole('dialog', { name: 'Run a workflow' })
    const choice = within(dialog).getByRole('combobox', { name: 'Workflow' })
    expect(
      within(choice)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['Thumbnails'])
    await user.click(within(dialog).getByRole('button', { name: 'Run' }))

    await waitFor(() => {
      expect(runWorkflow).toHaveBeenCalledWith({
        data: { id: 'flow-1', sourceIds: ['cat', 'dog'] },
      })
    })
    const notice = await within(details()).findByRole('status')
    expect(notice).toHaveTextContent('Started a run of Thumbnails on 2 images.')
    expect(
      within(notice).getByRole('link', { name: 'Open Thumbnails' }),
    ).toHaveAttribute('href', '/workflows/flow-1')
  })

  it('says so when no workflow has the images, and cannot run', async () => {
    const user = await openWith('owl.png')

    await user.click(
      within(details()).getByRole('button', { name: 'Run workflow on these…' }),
    )
    const dialog = await screen.findByRole('dialog', { name: 'Run a workflow' })

    expect(dialog).toHaveTextContent(
      'No workflow has all of these as input images. Add them to one with Add to workflow… first.',
    )
    expect(within(dialog).getByRole('button', { name: 'Run' })).toBeDisabled()
  })
})
