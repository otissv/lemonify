import { beforeEach, describe, expect, it } from 'vitest'

import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import { createGroupStep } from '@/features/pipeline/pipeline'
import type { WorkflowDefinition } from '@/features/workflows/workflow'
import { workflowDefinition } from '@/test/workflow-fixtures'
import { MemoryDocumentDao } from '../dao/memory/document-dao'
import { MemorySourceDao } from '../dao/memory/source-dao'
import { MemoryStore } from '../dao/memory/store'
import { MemoryWorkflowDao } from '../dao/memory/workflow-dao'
import { RunState } from '@/features/workflows/workflow-run'
import { LimitError, NotFoundError, ValidationError } from '../errors'
import {
  FakeImageInspector,
  FixedClock,
  MemorySourceStore,
  RecordingActivity,
  RecordingPreviewCopies,
  RecordingNewPictures,
  RecordingPublisher,
  SequenceIds,
  bytesOf,
  sha256,
} from '../testing/fakes'
import { SourceService, cleanFileName } from './source-service'
import { pipelineOf } from '@/test/pipelines'
import { PreviewCopyOf } from '../jobs/job-types'
import { RefusedBecause } from '@/features/sources/deleted-images'
import type { DeletedImages } from '@/features/sources/deleted-images'
import { MAX_NAMED_ITEMS, MAX_REFUSALS_SHOWN } from '@/features/lists/selection'
import type { Actor } from '../domain/actor'
import type { SearchService } from './search-service'

const ANN = { userId: 'ann', name: 'Ann' }
const BEA = { userId: 'bea', name: 'Bea' }
const HOUR = 3_600_000

let memory: MemoryStore
let store: MemorySourceStore
let inspector: FakeImageInspector
let clock: FixedClock
let workflows: MemoryWorkflowDao
let changes: RecordingPublisher
let activity: RecordingActivity
let previewCopies: RecordingPreviewCopies
let newPictures: RecordingNewPictures
let service: SourceService

/** Stands in for the search service, whose own tests cover a search and the whole library. */
async function chosen(
  _actor: Actor,
  selection: Parameters<SearchService['chosen']>[1],
): Promise<string[]> {
  return 'ids' in selection ? [...new Set(selection.ids)] : []
}

function remove(
  ids: string[],
  { actor = ANN, from = service } = {},
): Promise<DeletedImages> {
  return from.delete(actor, { ids })
}

const MISSING = 'That image does not exist.'

beforeEach(() => {
  memory = new MemoryStore()
  workflows = new MemoryWorkflowDao(memory)
  changes = new RecordingPublisher()
  activity = new RecordingActivity()
  previewCopies = new RecordingPreviewCopies()
  newPictures = new RecordingNewPictures()
  store = new MemorySourceStore()
  inspector = new FakeImageInspector()
  clock = new FixedClock()
  service = new SourceService({
    sources: new MemorySourceDao(memory),
    documents: new MemoryDocumentDao(memory),
    workflows,
    search: { chosen },
    store,
    inspector,
    clock,
    ids: new SequenceIds('src'),
    maxUploadBytes: 100,
    changes,
    activity,
    previewCopies,
    newPictures: [newPictures],
  })
})

describe('SourceService.upload', () => {
  it('stores the file under its hash and records the Source from what the file is', async () => {
    inspector.info = { mediaType: 'image/webp', width: 30, height: 40 }
    const source = await service.upload(ANN, bytesOf('hello'), 'photo.png')
    expect(source).toMatchObject({
      id: 'src-1',
      ownerId: 'ann',
      contentHash: sha256('hello'),
      fileName: 'photo.png',
      mediaType: 'image/webp',
      bytes: 5,
      width: 30,
      height: 40,
    })
    expect(store.files.has(sha256('hello'))).toBe(true)
    expect(store.staged.size).toBe(0)
  })

  it('returns the same Source when the same image is uploaded again', async () => {
    const first = await service.upload(ANN, bytesOf('hello'), 'a.png')
    const second = await service.upload(ANN, bytesOf('hello'), 'b.png')
    expect(second.id).toBe(first.id)
    expect((await service.list(ANN)).items).toHaveLength(1)
  })

  it('gives each User their own Source for the same image, sharing one file', async () => {
    const a = await service.upload(ANN, bytesOf('hello'), 'a.png')
    const b = await service.upload(BEA, bytesOf('hello'), 'a.png')
    expect(a.id).not.toBe(b.id)
    expect(store.files.size).toBe(1)
  })

  it('refuses something that is not an image and leaves nothing behind', async () => {
    inspector.refused.add(sha256('nope'))
    await expect(service.upload(ANN, bytesOf('nope'), 'x.png')).rejects.toThrow(
      ValidationError,
    )
    expect(store.files.size).toBe(0)
    expect(store.staged.size).toBe(0)
    expect((await service.list(ANN)).items).toEqual([])
  })

  it('refuses an upload over the size limit', async () => {
    await expect(
      service.upload(ANN, bytesOf('x'.repeat(101)), 'big.png'),
    ).rejects.toThrow(LimitError)
    expect(store.staged.size).toBe(0)
  })

  it('cleans the file name it was given', () => {
    expect(cleanFileName('../../etc/passwd')).toBe('passwd')
    expect(cleanFileName('C:\\Users\\ann\\cat.png')).toBe('cat.png')
    expect(cleanFileName('  ')).toBe('image')
    expect(cleanFileName('..')).toBe('image')
    expect(cleanFileName('a\u0000b\u0007c.png')).toBe('abc.png')
    expect(cleanFileName('x'.repeat(500))).toHaveLength(200)
  })
})

describe('SourceService reads', () => {
  it('lists and opens only the User’s own Sources', async () => {
    const source = await service.upload(ANN, bytesOf('hello'), 'a.png')
    expect((await service.list(BEA)).items).toEqual([])
    await expect(service.get(BEA, source.id)).rejects.toThrow(NotFoundError)
    await expect(service.open(BEA, source.id)).rejects.toThrow(NotFoundError)
    await expect(service.pathOf(BEA, source.id)).rejects.toThrow(NotFoundError)
    const opened = await service.open(ANN, source.id)
    expect(opened).toMatchObject({
      mediaType: 'image/png',
      fileName: 'a.png',
      bytes: 5,
    })
    expect(await service.pathOf(ANN, source.id)).toBe(
      `memory://${sha256('hello')}`,
    )
  })

  it('says a missing Source does not exist, as it does for another User’s', async () => {
    await expect(service.get(ANN, 'nope')).rejects.toThrow(
      'That image does not exist.',
    )
  })
})

describe('SourceService.delete', () => {
  it('forgets an unused Source and leaves its file for the sweep', async () => {
    const source = await service.upload(ANN, bytesOf('hello'), 'a.png')
    expect(await remove([source.id])).toEqual({
      deleted: 1,
      refused: 0,
      refusals: [],
    })
    expect((await service.list(ANN)).items).toEqual([])
    expect(store.files.has(sha256('hello'))).toBe(true)
  })

  it('refuses a Source another User owns, as if it did not exist', async () => {
    const source = await service.upload(ANN, bytesOf('hello'), 'a.png')
    expect(await remove([source.id], { actor: BEA })).toEqual({
      deleted: 0,
      refused: 1,
      refusals: [
        {
          id: source.id,
          fileName: null,
          because: RefusedBecause.Missing,
          reason: MISSING,
        },
      ],
    })
    expect((await service.list(ANN)).items).toHaveLength(1)
  })
})

function useInDocument(
  id: string,
  name: string,
  sourceIds: string[],
  ownerId = 'ann',
): void {
  memory.documents.set(id, {
    id,
    ownerId,
    name,
    pipeline: pipelineOf(),
    revision: 0,
    detailsRevision: 0,
    historyCursor: 0,
    createdAt: '',
    updatedAt: '',
  })
  memory.operands.set(id, new Set(sourceIds))
}

async function addWorkflow(
  id: string,
  name: string,
  change: (definition: WorkflowDefinition) => WorkflowDefinition,
  updatedAt = '2026-01-01T00:00:00.000Z',
): Promise<void> {
  await workflows.insert({
    id,
    ownerId: 'ann',
    name,
    definition: change(workflowDefinition()),
    revision: 0,
    detailsRevision: 0,
    historyCursor: 0,
    createdAt: updatedAt,
    updatedAt,
  })
}

function withInputs(sourceIds: string[]) {
  return (definition: WorkflowDefinition): WorkflowDefinition => ({
    ...definition,
    inputs: sourceIds,
  })
}

function withGroupedPixelLayer(sourceId: string) {
  return (definition: WorkflowDefinition): WorkflowDefinition => ({
    ...definition,
    pipeline: {
      ...definition.pipeline,
      steps: [
        ...definition.pipeline.steps,
        createGroupStep([createPixelLayerStep(sourceId)]),
      ],
    },
  })
}

describe('SourceService.usage', () => {
  it('lists each document and workflow that uses the image now, with its name', async () => {
    const source = await service.upload(ANN, bytesOf('hello'), 'a.png')
    useInDocument('doc', 'Poster', [source.id])
    await addWorkflow('w-input', 'Thumbnails', withInputs([source.id]))
    await addWorkflow('w-layer', 'Watermark', withGroupedPixelLayer(source.id))
    await addWorkflow('w-other', 'Other', withInputs([]))

    expect(await service.usage(ANN, source.id)).toEqual([
      { kind: 'document', id: 'doc', name: 'Poster' },
      { kind: 'workflow', id: 'w-input', name: 'Thumbnails' },
      { kind: 'workflow', id: 'w-layer', name: 'Watermark' },
    ])
  })

  it('is empty for an image nothing uses', async () => {
    const source = await service.upload(ANN, bytesOf('hello'), 'a.png')
    await addWorkflow('w', 'Flow', withInputs([]))

    expect(await service.usage(ANN, source.id)).toEqual([])
  })

  it('does not count a past run that kept its own copy of a workflow', async () => {
    const source = await service.upload(ANN, bytesOf('hello'), 'a.png')
    await addWorkflow('w', 'Flow', withInputs([]))
    await workflows.insertRun({
      id: 'run',
      workflowId: 'w',
      ownerId: 'ann',
      definition: withInputs([source.id])(workflowDefinition()),
      used: { documents: {}, workflows: {} },
      state: RunState.Done,
      createdAt: '',
      finishedAt: '',
    })

    expect(await service.usage(ANN, source.id)).toEqual([])
    await remove([source.id])
    expect((await service.list(ANN)).items).toEqual([])
  })

  it('refuses another User’s image, as if it did not exist', async () => {
    const source = await service.upload(ANN, bytesOf('hello'), 'a.png')
    await expect(service.usage(BEA, source.id)).rejects.toThrow(NotFoundError)
    await expect(service.usage(ANN, 'nope')).rejects.toThrow(
      'That image does not exist.',
    )
  })
})

describe('SourceService.delete of images in use', () => {
  it('refuses while a workflow has it as an input image, naming the workflow', async () => {
    const source = await service.upload(ANN, bytesOf('hello'), 'a.png')
    await addWorkflow('w', 'Thumbnails', withInputs([source.id]))

    expect(await remove([source.id])).toEqual({
      deleted: 0,
      refused: 1,
      refusals: [
        {
          id: source.id,
          fileName: 'a.png',
          because: RefusedBecause.InUse,
          reason:
            'This image is used by the workflow "Thumbnails". Remove it from there first.',
        },
      ],
    })
    expect((await service.list(ANN)).items).toHaveLength(1)
  })

  it('refuses while a workflow’s pipeline draws it, at any depth', async () => {
    const source = await service.upload(ANN, bytesOf('hello'), 'a.png')
    await addWorkflow('w', 'Watermark', withGroupedPixelLayer(source.id))
    expect(await remove([source.id])).toMatchObject({ deleted: 0, refused: 1 })
  })

  it('names every document and workflow that uses it', async () => {
    const source = await service.upload(ANN, bytesOf('hello'), 'a.png')
    useInDocument('doc', 'Poster', [source.id])
    await addWorkflow('w', 'Thumbnails', withInputs([source.id]))

    const { refusals } = await remove([source.id])
    expect(refusals[0]?.reason).toBe(
      'This image is used by the document "Poster" and the workflow "Thumbnails". Remove it from those first.',
    )
  })

  it('deletes every unused image and says why each other one was left', async () => {
    const used = await service.upload(ANN, bytesOf('used'), 'used.png')
    const free = await service.upload(ANN, bytesOf('free'), 'free.png')
    const spare = await service.upload(ANN, bytesOf('spare'), 'spare.png')
    const theirs = await service.upload(BEA, bytesOf('theirs'), 'theirs.png')
    useInDocument('doc', 'Poster', [used.id])

    const result = await remove([used.id, free.id, theirs.id, spare.id])
    expect(result).toMatchObject({
      deleted: 2,
      refused: 2,
      refusals: [
        { id: used.id, because: RefusedBecause.InUse },
        { id: theirs.id, because: RefusedBecause.Missing },
      ],
    })
    expect((await service.list(ANN)).items.map(({ id }) => id)).toEqual([
      used.id,
    ])
    expect((await service.list(BEA)).items).toHaveLength(1)
    expect(activity.recorded).toEqual([
      {
        userId: 'ann',
        event: {
          action: 'deleted',
          kind: 'image',
          count: 2,
          ids: expect.arrayContaining([free.id, spare.id]),
        },
      },
    ])
  })

  it('keeps no trace of one image deleted on its own', async () => {
    const source = await service.upload(ANN, bytesOf('hello'), 'a.png')
    await remove([source.id])
    expect(activity.recorded).toEqual([])
  })

  it('counts every refusal and describes the first 100', async () => {
    const ids = Array.from({ length: 150 }, (_, index) => `id-${index}`)
    const { refused, refusals } = await remove(ids)
    expect(refused).toBe(150)
    expect(refusals).toHaveLength(MAX_REFUSALS_SHOWN)
  })

  it('refuses to delete nothing, more than 1,000 by name, and a mix of names and all', async () => {
    const many = Array.from(
      { length: MAX_NAMED_ITEMS + 1 },
      (_, index) => `id-${index}`,
    )
    for (const input of [
      { ids: [] },
      { ids: many },
      { ids: ['a'], all: true },
      {},
    ]) {
      await expect(service.delete(ANN, input)).rejects.toThrow(ValidationError)
    }
  })

  it('stops at an error that is not a refusal, rather than reporting it as one', async () => {
    class UnreachableSources extends MemorySourceDao {
      override deleteUnused(): Promise<never> {
        return Promise.reject(new Error('The database is down.'))
      }
    }
    const broken = new SourceService({
      sources: new UnreachableSources(memory),
      documents: new MemoryDocumentDao(memory),
      workflows,
      search: { chosen },
      store,
      inspector,
      clock,
      ids: new SequenceIds('src'),
      maxUploadBytes: 100,
      changes,
      activity,
      previewCopies,
      newPictures: [newPictures],
    })
    await expect(remove(['src-1'], { from: broken })).rejects.toThrow(
      'The database is down.',
    )
  })
})

describe('SourceService telling the open tabs', () => {
  const CHANGED = { type: 'sources.changed' }

  it('says the library changed when a new image is uploaded, and not for the same image again', async () => {
    await service.upload(ANN, bytesOf('hello'), 'a.png')
    expect(changes.eventsFor('ann')).toEqual([CHANGED])

    await service.upload(ANN, bytesOf('hello'), 'b.png')
    expect(changes.eventsFor('ann')).toEqual([CHANGED])
    expect(changes.eventsFor('bea')).toEqual([])
  })

  it('asks for the preview copy of each image uploaded, also when the same image comes again', async () => {
    const source = await service.upload(ANN, bytesOf('hello'), 'a.png')
    await service.upload(ANN, bytesOf('hello'), 'b.png')
    const copy = {
      userId: 'ann',
      image: { of: PreviewCopyOf.Source, sourceId: source.id },
    }
    expect(previewCopies.requests).toEqual([copy, copy])
  })

  it('has a new image worked out in the background, for search by meaning and its caption, and not the same image again (AI tools decisions 80 and 88)', async () => {
    const source = await service.upload(ANN, bytesOf('hello'), 'a.png')
    await service.upload(ANN, bytesOf('hello'), 'b.png')
    expect(newPictures.requests).toEqual([
      { userId: 'ann', sourceId: source.id },
    ])
  })

  it('asks for no preview copy when an upload is refused', async () => {
    inspector.refused.add(sha256('hello'))
    await expect(
      service.upload(ANN, bytesOf('hello'), 'a.png'),
    ).rejects.toBeInstanceOf(ValidationError)
    expect(previewCopies.requests).toEqual([])
    expect(newPictures.requests).toEqual([])
  })

  it('says nothing when an upload is refused', async () => {
    inspector.refused.add(sha256('hello'))
    await expect(
      service.upload(ANN, bytesOf('hello'), 'a.png'),
    ).rejects.toThrow()
    expect(changes.sent).toEqual([])
  })

  it('says the library changed when an image is deleted, and not when the delete is refused', async () => {
    const free = await service.upload(ANN, bytesOf('free'), 'free.png')
    const used = await service.upload(ANN, bytesOf('used'), 'used.png')
    useInDocument('doc', 'Poster', [used.id])
    changes.clear()

    await remove([used.id])
    expect(changes.sent).toEqual([])

    await remove([free.id])
    expect(changes.eventsFor('ann')).toEqual([CHANGED])
  })

  it('says it once for a delete of several images, and not at all when none was deleted', async () => {
    const one = await service.upload(ANN, bytesOf('one'), 'one.png')
    const two = await service.upload(ANN, bytesOf('two'), 'two.png')
    const used = await service.upload(ANN, bytesOf('used'), 'used.png')
    useInDocument('doc', 'Poster', [used.id])
    changes.clear()

    await remove([used.id])
    expect(changes.sent).toEqual([])

    await remove([one.id, two.id, used.id])
    expect(changes.eventsFor('ann')).toEqual([CHANGED])
  })
})

describe('SourceService.sweepOrphans', () => {
  it('removes old files no Source points at, and keeps referenced and recent ones', async () => {
    const kept = await service.upload(ANN, bytesOf('kept'), 'k.png')
    await service.upload(ANN, bytesOf('gone'), 'g.png')
    const goneHash = sha256('gone')
    const recentHash = sha256('recent')
    await remove(['src-2'])
    store.files.set(recentHash, Buffer.from('recent'))
    const now = clock.now().getTime()
    store.modified.set(sha256('kept'), now - 2 * HOUR)
    store.modified.set(goneHash, now - 2 * HOUR)
    store.modified.set(recentHash, now - 60_000)

    expect(await service.sweepOrphans(HOUR)).toBe(1)
    expect(store.files.has(goneHash)).toBe(false)
    expect(store.files.has(sha256('kept'))).toBe(true)
    expect(store.files.has(recentHash)).toBe(true)
    expect(kept.id).toBe('src-1')
  })
})
