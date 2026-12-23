import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  createDocument,
  createDocumentsFromImages,
  getDocument,
  listDocuments,
} from '@/features/documents/documents-client'
import {
  addWorkflowImages,
  getWorkflow,
  listWorkflows,
  runWorkflow,
} from '@/features/workflows/workflows-client'
import { RunState } from '@/features/workflows/workflow-run'
import type { RunView } from '@/features/workflows/workflow-run'
import { RefusedBecause } from '@/features/sources/deleted-images'
import type { DeletedImages } from '@/features/sources/deleted-images'
import { resetStores } from '@/store/reset-stores'
import { summaryOf } from '@/features/documents/document'
import { documentView, documentPage } from '@/test/document-fixtures'
import { deleteImages, libraryImage, setLibrary } from '@/test/images-client'
import { renderApp } from '@/test/render-app'
import { workflowView, workflowPage } from '@/test/workflow-fixtures'

vi.mock(
  '@/features/sources/images-client',
  () => import('@/test/images-client'),
)
vi.mock('@/features/auth/auth-client', () => ({ signOut: vi.fn() }))
vi.mock('@/features/documents/documents-client', () => ({
  listDocuments: vi.fn(),
  getDocument: vi.fn(),
  createDocument: vi.fn(),
  createDocumentsFromImages: vi.fn(),
  updateDocument: vi.fn(),
  deleteDocument: vi.fn(),
}))
vi.mock('@/features/workflows/workflows-client', () => ({
  listWorkflows: vi.fn(),
  getWorkflow: vi.fn(),
  addWorkflowImages: vi.fn(),
  changeWorkflow: vi.fn(),
  runWorkflow: vi.fn(),
  listRuns: vi.fn(),
  updateWorkflow: vi.fn(),
  deleteWorkflow: vi.fn(),
  freeWorkflowName: vi.fn(),
}))
vi.mock('@/features/render/render-functions', () => ({
  requestPreview: vi.fn().mockReturnValue(new Promise(() => undefined)),
  requestThumbnails: vi.fn().mockReturnValue(new Promise(() => undefined)),
  requestAiStep: vi.fn(),
}))
vi.mock('@/features/jobs/follow-job', () => ({
  waitForJob: vi.fn().mockReturnValue(new Promise(() => undefined)),
}))
vi.mock('@/features/jobs/jobs-client', () => ({ cancelJob: vi.fn() }))

const CAT = libraryImage('cat', 'cat.png')
const DOG = libraryImage('dog', 'dog.png')
const OWL = libraryImage('owl', 'owl.png')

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
    sourceIds: ['cat', 'dog'],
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

beforeEach(() => {
  resetStores()
  vi.mocked(listDocuments).mockResolvedValue(documentPage())
  vi.mocked(listWorkflows).mockResolvedValue(
    workflowPage(THUMBNAILS, WATERMARK),
  )
  setLibrary(CAT, DOG, OWL)
})

afterEach(() => {
  vi.resetAllMocks()
})

function refusedToDelete(id: string, deleted: number): DeletedImages {
  return {
    deleted,
    refused: 1,
    refusals: [
      {
        id,
        fileName: `${id}.png`,
        because: RefusedBecause.InUse,
        reason: 'In use.',
      },
    ],
  }
}

async function confirmDelete(
  user: ReturnType<typeof userEvent.setup>,
): Promise<void> {
  await user.click(within(details()).getByRole('button', { name: 'Delete' }))
  await user.click(
    within(await screen.findByRole('alertdialog')).getByRole('button', {
      name: 'Delete',
    }),
  )
}

describe('deleting from the library page', () => {
  it('asks first, deletes the selected images, and names each one that was kept and why', async () => {
    deleteImages.mockImplementation(async () => {
      setLibrary(CAT, OWL)
      return {
        deleted: 1,
        refused: 1,
        refusals: [
          {
            id: 'cat',
            fileName: 'cat.png',
            because: RefusedBecause.InUse,
            reason:
              'This image is used by the workflow "Thumbnails". Remove it from there first.',
          },
        ],
      }
    })
    const user = await openWith('cat.png', 'dog.png')

    await user.click(within(details()).getByRole('button', { name: 'Delete' }))
    const confirm = await screen.findByRole('alertdialog', {
      name: 'Delete 2 images?',
    })
    expect(confirm).toHaveTextContent('This cannot be undone.')
    await user.click(within(confirm).getByRole('button', { name: 'Delete' }))

    expect(deleteImages).toHaveBeenCalledWith({ ids: ['cat', 'dog'] })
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

  it('says why, and selects it again, when an image taken off the screen comes back', async () => {
    let answer: () => void = () => undefined
    deleteImages.mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = () => {
            setLibrary(CAT, DOG)
            resolve(refusedToDelete('dog', 1))
          }
        }),
    )
    const user = await openWith('dog.png', 'owl.png')
    await confirmDelete(user)
    await waitFor(() => {
      expect(
        screen.queryByRole('button', { name: 'Select dog.png' }),
      ).not.toBeInTheDocument()
    })

    act(() => answer())

    expect(await within(details()).findByRole('alert')).toHaveTextContent(
      'dog.png was not deleted: In use.',
    )
    expect(
      within(details()).getByRole('heading', { name: 'dog.png' }),
    ).toBeVisible()
  })

  it('says why when the only image there is could not be deleted', async () => {
    setLibrary(CAT)
    deleteImages.mockResolvedValue(refusedToDelete('cat', 0))
    const user = await openWith('cat.png')
    await within(details()).findByText('Nothing uses this image.')
    await confirmDelete(user)

    expect(await within(details()).findByRole('alert')).toHaveTextContent(
      'cat.png was not deleted: In use.',
    )
    expect(
      await screen.findByRole('button', { name: 'Select cat.png' }),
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

    expect(deleteImages).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Select dog.png' })).toBeVisible()
  })

  it('says why the delete failed and keeps every image', async () => {
    deleteImages.mockRejectedValue(new Error('Offline.'))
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
    expect(
      await screen.findByRole('button', { name: 'Select owl.png' }),
    ).toBeVisible()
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
    vi.mocked(createDocumentsFromImages).mockResolvedValue([
      summaryOf(made.dog),
      summaryOf(made.owl),
    ])
    const user = await openWith('dog.png', 'owl.png')
    expect(
      within(details()).queryByRole('button', { name: 'Open as new document' }),
    ).not.toBeInTheDocument()

    await user.click(
      within(details()).getByRole('button', { name: 'Open as new documents' }),
    )

    expect(createDocumentsFromImages).toHaveBeenCalledExactlyOnceWith({
      ids: ['dog', 'owl'],
    })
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

  it('says why none could be made', async () => {
    vi.mocked(createDocumentsFromImages).mockRejectedValue(
      new Error('Choose at most 100 images.'),
    )
    const user = await openWith('dog.png', 'owl.png')

    await user.click(
      within(details()).getByRole('button', { name: 'Open as new documents' }),
    )

    expect(await within(details()).findByRole('alert')).toHaveTextContent(
      'Choose at most 100 images.',
    )
    expect(within(details()).queryByRole('status')).toBeNull()
  })
})

describe('what the last action said', () => {
  it('goes when another image is chosen, and stays while the refused images stay selected', async () => {
    deleteImages.mockResolvedValue({
      deleted: 0,
      refused: 1,
      refusals: [
        {
          id: 'dog',
          fileName: 'dog.png',
          because: RefusedBecause.InUse,
          reason: 'In use.',
        },
      ],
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
    vi.mocked(addWorkflowImages).mockResolvedValue({
      ...latest,
      revision: 8,
      inputs: ['cat', 'other', 'dog', 'owl'],
    })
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
      expect(addWorkflowImages).toHaveBeenCalledWith('flow-2', 7, {
        ids: ['dog', 'owl'],
      })
    })
    expect(getWorkflow).toHaveBeenCalledWith('flow-2')
    expect(await within(details()).findByRole('status')).toHaveTextContent(
      'Added 2 images to Watermark.',
    )
    expect(
      screen.queryByRole('dialog', { name: 'Add to workflow' }),
    ).not.toBeInTheDocument()
  })

  it('changes nothing when the workflow has the images already', async () => {
    vi.mocked(getWorkflow).mockResolvedValue(THUMBNAILS)
    vi.mocked(addWorkflowImages).mockResolvedValue(THUMBNAILS)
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
  })

  it('stays open and says why the images could not be added', async () => {
    vi.mocked(getWorkflow).mockResolvedValue(THUMBNAILS)
    vi.mocked(addWorkflowImages).mockRejectedValue(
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
  it('starts a run of the chosen workflow on them', async () => {
    vi.mocked(runWorkflow).mockResolvedValue(run('run-1'))
    const user = await openWith('cat.png', 'dog.png')

    await user.click(
      within(details()).getByRole('button', { name: 'Run workflow on these…' }),
    )
    const dialog = await screen.findByRole('dialog', { name: 'Run a workflow' })
    await user.click(within(dialog).getByRole('button', { name: 'Run' }))

    await waitFor(() => {
      expect(runWorkflow).toHaveBeenCalledWith('flow-1', {
        ids: ['cat', 'dog'],
      })
    })
    const notice = await within(details()).findByRole('status')
    expect(notice).toHaveTextContent('Started a run of Thumbnails on 2 images.')
    expect(
      within(notice).getByRole('link', { name: 'Open Thumbnails' }),
    ).toHaveAttribute('href', '/workflows/flow-1')
  })

  it('stays open and says why when the workflow does not have the images', async () => {
    vi.mocked(runWorkflow).mockRejectedValue(
      new Error('This workflow does not have all of these images.'),
    )
    const user = await openWith('owl.png')

    await user.click(
      within(details()).getByRole('button', { name: 'Run workflow on these…' }),
    )
    const dialog = await screen.findByRole('dialog', { name: 'Run a workflow' })

    await user.click(within(dialog).getByRole('button', { name: 'Run' }))

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'This workflow does not have all of these images.',
    )
  })
})
