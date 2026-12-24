import { beforeEach, describe, expect, it, vi } from 'vitest'

import { createQueryClient } from '@/features/app/query-client'
import {
  documentPreviewQuery,
  documentThumbnailsQuery,
  heldPreview,
  previewMadeAgain,
} from '@/features/documents/document-picture-queries'
import { waitForJob } from '@/features/jobs/follow-job'
import type { JobView } from '@/features/jobs/job-view'
import { StepViewPart } from '@/features/overlay/step-view'
import { createSharpStep } from '@/features/pipeline/pipeline'
import {
  requestPreview,
  requestThumbnails,
} from '@/features/render/renders-client'
import { JobKind, JobState } from '@/server/jobs/job-types'
import { resetStores } from '@/store/reset-stores'
import { useUiStore } from '@/store/ui-store'
import {
  DOCUMENT_ID,
  documentView,
  loadDocumentIntoEditor,
} from '@/test/document-fixtures'
import { givePreview } from '@/test/server-picture-fixtures'

vi.mock('@/features/render/renders-client', () => ({
  requestPreview: vi.fn(),
  requestThumbnails: vi.fn(),
}))
vi.mock('@/features/jobs/follow-job', () => ({ waitForJob: vi.fn() }))

function job(
  kind: JobKind,
  state: JobState,
  result: JobView['result'] = null,
  error: string | null = null,
): JobView {
  return {
    id: `${kind}-job`,
    kind,
    state,
    progress: 1,
    ranOnCpu: false,
    result,
    error,
    documentId: 'd1',
    workflowRunId: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    startedAt: null,
    finishedAt: null,
  }
}

function ready(key: string, width = 500, height = 400): JobView {
  return job(JobKind.Preview, JobState.Done, {
    kind: JobKind.Preview,
    key,
    width,
    height,
    pendingStepIds: ['s2'],
    waitingLayerIds: [],
    outOfDateDepthIds: [],
    problems: [{ stepId: 's3', message: 'Needs width.' }],
  })
}

const EXTRACT = createSharpStep('extract')
const BLUR = createSharpStep('blur')

let client = createQueryClient()

function preview() {
  return client.fetchQuery(documentPreviewQuery(DOCUMENT_ID, 0))
}

beforeEach(() => {
  resetStores()
  vi.resetAllMocks()
  client = createQueryClient()
  loadDocumentIntoEditor(documentView([BLUR, EXTRACT]))
  vi.mocked(requestPreview).mockResolvedValue(
    job(JobKind.Preview, JobState.Waiting),
  )
  vi.mocked(requestThumbnails).mockResolvedValue(
    job(JobKind.Thumbnail, JobState.Waiting),
  )
})

describe('the picture the server makes for the canvas', () => {
  it('says its size, and the steps that wait for the AI or are not set up', async () => {
    vi.mocked(waitForJob).mockResolvedValue(ready('k1', 4000, 3000))

    expect(await preview()).toEqual({
      key: 'k1',
      size: { width: 4000, height: 3000 },
      pendingStepIds: ['s2'],
      waitingLayerIds: [],
      outOfDateDepthIds: [],
      problems: [{ stepId: 's3', message: 'Needs width.' }],
    })
  })

  it('is the picture before the selected step when a tool draws on it, and says which it is', async () => {
    useUiStore.getState().selectStep(DOCUMENT_ID, EXTRACT.id)
    vi.mocked(waitForJob).mockResolvedValue(ready('k'))

    expect(await preview()).toMatchObject({
      view: { stepId: EXTRACT.id, part: StepViewPart.Tool },
    })
    expect(requestPreview).toHaveBeenCalledWith({
      documentId: DOCUMENT_ID,
      beforeStepId: EXTRACT.id,
    })
  })

  it('is the picture the step leaves when its result is chosen', async () => {
    useUiStore.getState().selectStep(DOCUMENT_ID, EXTRACT.id)
    useUiStore.getState().setStepView(DOCUMENT_ID, StepViewPart.Output)
    vi.mocked(waitForJob).mockResolvedValue(ready('k'))

    expect(await preview()).toMatchObject({
      view: { stepId: EXTRACT.id, part: StepViewPart.Output },
    })
    expect(requestPreview).toHaveBeenCalledWith({
      documentId: DOCUMENT_ID,
      throughStepId: EXTRACT.id,
    })
  })

  it('is the whole document when the selected step has no such tool', async () => {
    useUiStore.getState().selectStep(DOCUMENT_ID, BLUR.id)
    vi.mocked(waitForJob).mockResolvedValue(ready('k'))

    expect((await preview()).view).toBeUndefined()
    expect(requestPreview).toHaveBeenCalledWith({ documentId: DOCUMENT_ID })
  })

  it('fails with the reason the server gives, once', async () => {
    vi.mocked(waitForJob).mockResolvedValue(
      job(JobKind.Preview, JobState.Failed, null, 'The image is damaged.'),
    )

    await expect(preview()).rejects.toThrow('The image is damaged.')
    expect(requestPreview).toHaveBeenCalledTimes(1)
  })
})

describe('making it again after an AI step', () => {
  it('gives the new picture', async () => {
    givePreview(client, DOCUMENT_ID, { key: 'old' })
    vi.mocked(waitForJob).mockResolvedValue(ready('new'))

    expect(await previewMadeAgain(client, DOCUMENT_ID)).toMatchObject({
      key: 'new',
    })
  })

  it('gives nothing when it fails, and keeps the last picture', async () => {
    givePreview(client, DOCUMENT_ID, { key: 'old' })
    vi.mocked(waitForJob).mockResolvedValue(
      job(JobKind.Preview, JobState.Failed, null, 'Broken.'),
    )

    expect(await previewMadeAgain(client, DOCUMENT_ID)).toBeUndefined()
    expect(heldPreview(client, DOCUMENT_ID)?.key).toBe('old')
  })

  it('begins again when the page that showed it closes', async () => {
    givePreview(client, DOCUMENT_ID, { key: 'old' })
    vi.mocked(waitForJob)
      .mockReturnValueOnce(new Promise(() => undefined))
      .mockResolvedValueOnce(ready('new'))
    const made = previewMadeAgain(client, DOCUMENT_ID)
    await vi.waitFor(() => expect(waitForJob).toHaveBeenCalledTimes(1))

    await client.cancelQueries({
      queryKey: documentPreviewQuery(DOCUMENT_ID).queryKey,
    })

    expect(await made).toMatchObject({ key: 'new' })
  })
})

describe('the small pictures the server makes of the steps', () => {
  function made(
    thumbnails: ReadonlyArray<{ stepId: string; key: string; before?: true }>,
  ): JobView {
    return job(JobKind.Thumbnail, JobState.Done, {
      kind: JobKind.Thumbnail,
      thumbnails: [...thumbnails],
      tiles: [],
    })
  }

  it('are of every step, and before each step a tool draws on', async () => {
    const thumbnails = [
      { stepId: EXTRACT.id, key: 'after' },
      { stepId: EXTRACT.id, key: 'before', before: true as const },
    ]
    vi.mocked(waitForJob).mockResolvedValue(made(thumbnails))

    expect(
      await client.fetchQuery(documentThumbnailsQuery(DOCUMENT_ID, undefined)),
    ).toEqual({ thumbnails, tiles: [] })
    expect(requestThumbnails).toHaveBeenCalledWith({
      documentId: DOCUMENT_ID,
      beforeStepIds: [EXTRACT.id],
    })
  })

  it('are only what the engine leaves to the server while one draws (decisions 12 and 36)', async () => {
    const ask = { stepIds: ['m'], beforeStepIds: [], tileStepIds: ['m'] }
    vi.mocked(waitForJob).mockResolvedValue(made([{ stepId: 'm', key: 'k' }]))

    await client.fetchQuery(documentThumbnailsQuery(DOCUMENT_ID, ask))

    expect(requestThumbnails).toHaveBeenCalledWith({
      documentId: DOCUMENT_ID,
      ...ask,
    })
  })
})
