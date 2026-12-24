import { MutationObserver } from '@tanstack/react-query'
import type { MutationObserverOptions } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { createQueryClient } from '@/features/app/query-client'
import { reconcilePipeline } from '@/features/pipeline/pipeline-sync'
import { imageUsageQuery } from '@/features/sources/images-queries'
import {
  addWorkflowImagesOptions,
  createWorkflowOptions,
  workflowFromDocumentOptions,
} from '@/features/workflows/new-workflow-mutations'
import {
  addWorkflowImages,
  createWorkflow,
  createWorkflowFromDocument,
  getWorkflow,
} from '@/features/workflows/workflows-client'
import { workflowListQuery } from '@/features/workflows/workflows-queries'
import { usePipelineStore, workflowSession } from '@/store/pipeline-store'
import { resetStores } from '@/store/reset-stores'
import { workflowPage, workflowView } from '@/test/workflow-fixtures'

vi.mock('@/features/workflows/workflows-client', () => ({
  addWorkflowImages: vi.fn(),
  createWorkflow: vi.fn(),
  createWorkflowFromDocument: vi.fn(),
  getWorkflow: vi.fn(),
  listWorkflows: vi.fn(),
}))
vi.mock('@/features/pipeline/pipeline-sync', () => ({
  reconcilePipeline: vi.fn(),
}))

const OLD = workflowView('old', 'Old')
const MADE = workflowView('new', 'New')
const LIST = workflowListQuery({ sort: 'newest' }).queryKey
const USAGE = imageUsageQuery('image').queryKey

let client = createQueryClient()

function run<TData, TAsk>(
  options: MutationObserverOptions<TData, Error, TAsk>,
  ask: TAsk,
): Promise<TData> {
  return new MutationObserver(client, options).mutate(ask)
}

function listed(): string[] | undefined {
  return client.getQueryData(LIST)?.items.map(({ id }) => id)
}

beforeEach(() => {
  vi.resetAllMocks()
  resetStores()
  client = createQueryClient()
  client.setQueryData(LIST, workflowPage(OLD))
  client.setQueryData(USAGE, [])
})

describe('making a workflow', () => {
  it('puts it in the lists and the editor from the answer', async () => {
    vi.mocked(createWorkflow).mockResolvedValue(MADE)

    await run(createWorkflowOptions(client), { name: 'New' })

    expect(createWorkflow).toHaveBeenCalledWith({ name: 'New' })
    expect(listed()).toEqual(['new', 'old'])
    expect(workflowSession(usePipelineStore.getState(), 'new')).toBeDefined()
  })

  it('from a document does the same, and changes nothing when it is refused', async () => {
    const ask = {
      documentId: 'doc',
      inputLayer: 'new' as const,
      images: 'keep' as const,
      name: 'New',
    }
    vi.mocked(createWorkflowFromDocument).mockRejectedValueOnce(
      new Error('No such document.'),
    )
    const options = workflowFromDocumentOptions(client)
    await expect(run(options, ask)).rejects.toThrow('No such document.')
    expect(listed()).toEqual(['old'])

    vi.mocked(createWorkflowFromDocument).mockResolvedValue(MADE)
    await run(options, ask)
    expect(listed()).toEqual(['new', 'old'])
  })
})

describe('adding images to a workflow', () => {
  const ask = { workflowId: 'old', images: { ids: ['image'] } }

  it('adds them to the workflow as the server has it now, and says how many were new', async () => {
    vi.mocked(getWorkflow).mockResolvedValue({ ...OLD, revision: 7 })
    const saved = { ...OLD, revision: 8, inputs: ['image'] }
    vi.mocked(addWorkflowImages).mockResolvedValue(saved)

    expect(await run(addWorkflowImagesOptions(client), ask)).toEqual({
      saved,
      added: 1,
    })
    expect(addWorkflowImages).toHaveBeenCalledWith('old', 7, ask.images)
    expect(reconcilePipeline).toHaveBeenCalledWith('old', saved)
    expect(client.getQueryState(USAGE)?.isInvalidated).toBe(true)
  })

  it('has nothing read again when it had them all', async () => {
    vi.mocked(getWorkflow).mockResolvedValue(OLD)
    vi.mocked(addWorkflowImages).mockResolvedValue(OLD)

    const { added } = await run(addWorkflowImagesOptions(client), ask)

    expect(added).toBe(0)
    expect(reconcilePipeline).not.toHaveBeenCalled()
    expect(client.getQueryState(USAGE)?.isInvalidated).toBe(false)
  })
})
