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
import {
  ConflictError,
  LimitError,
  NotFoundError,
  ValidationError,
} from '../errors'
import {
  FakeImageInspector,
  FixedClock,
  MemorySourceStore,
  RecordingPreviewCopies,
  RecordingNewPictures,
  RecordingPublisher,
  SequenceIds,
  bytesOf,
  sha256,
} from '../testing/fakes'
import {
  MAX_SOURCES_PER_DELETE,
  SourceService,
  cleanFileName,
} from './source-service'
import { pipelineOf } from '@/test/pipelines'
import { PreviewCopyOf } from '../jobs/job-types'

const ANN = { userId: 'ann', name: 'Ann' }
const BEA = { userId: 'bea', name: 'Bea' }
const HOUR = 3_600_000

let memory: MemoryStore
let store: MemorySourceStore
let inspector: FakeImageInspector
let clock: FixedClock
let workflows: MemoryWorkflowDao
let changes: RecordingPublisher
let previewCopies: RecordingPreviewCopies
let newPictures: RecordingNewPictures
let service: SourceService

beforeEach(() => {
  memory = new MemoryStore()
  workflows = new MemoryWorkflowDao(memory)
  changes = new RecordingPublisher()
  previewCopies = new RecordingPreviewCopies()
  newPictures = new RecordingNewPictures()
  store = new MemorySourceStore()
  inspector = new FakeImageInspector()
  clock = new FixedClock()
  service = new SourceService({
    sources: new MemorySourceDao(memory),
    documents: new MemoryDocumentDao(memory),
    workflows,
    store,
    inspector,
    clock,
    ids: new SequenceIds('src'),
    maxUploadBytes: 100,
    changes,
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
    expect(await service.list(ANN)).toHaveLength(1)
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
    expect(await service.list(ANN)).toEqual([])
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
    expect(await service.list(BEA)).toEqual([])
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
    await service.delete(ANN, source.id)
    expect(await service.list(ANN)).toEqual([])
    expect(store.files.has(sha256('hello'))).toBe(true)
  })

  it('refuses a Source another User owns, as if it did not exist', async () => {
    const source = await service.upload(ANN, bytesOf('hello'), 'a.png')
    await expect(service.delete(BEA, source.id)).rejects.toThrow(NotFoundError)
  })

  it('refuses while a Document uses it', async () => {
    const source = await service.upload(ANN, bytesOf('hello'), 'a.png')
    memory.documents.set('doc', {
      id: 'doc',
      ownerId: 'ann',
      name: 'n',
      pipeline: pipelineOf(),
      revision: 0,
      detailsRevision: 0,
      historyCursor: 0,
      createdAt: '',
      updatedAt: '',
    })
    memory.operands.set('doc', new Set([source.id]))
    await expect(service.delete(ANN, source.id)).rejects.toThrow(ConflictError)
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
    await service.delete(ANN, source.id)
    expect(await service.list(ANN)).toEqual([])
  })

  it('refuses another User’s image, as if it did not exist', async () => {
    const source = await service.upload(ANN, bytesOf('hello'), 'a.png')
    await expect(service.usage(BEA, source.id)).rejects.toThrow(NotFoundError)
    await expect(service.usage(ANN, 'nope')).rejects.toThrow(
      'That image does not exist.',
    )
  })
})

describe('SourceService.delete while a workflow uses it', () => {
  it('refuses while a workflow has it as an input image, naming the workflow', async () => {
    const source = await service.upload(ANN, bytesOf('hello'), 'a.png')
    await addWorkflow('w', 'Thumbnails', withInputs([source.id]))

    const refusal = service.delete(ANN, source.id)
    await expect(refusal).rejects.toBeInstanceOf(ConflictError)
    await expect(refusal).rejects.toThrow(
      'This image is used by the workflow "Thumbnails". Remove it from there first.',
    )
    expect(await service.list(ANN)).toHaveLength(1)
  })

  it('refuses while a workflow’s pipeline draws it, at any depth', async () => {
    const source = await service.upload(ANN, bytesOf('hello'), 'a.png')
    await addWorkflow('w', 'Watermark', withGroupedPixelLayer(source.id))

    await expect(service.delete(ANN, source.id)).rejects.toThrow(ConflictError)
  })

  it('names every document and workflow that uses it', async () => {
    const source = await service.upload(ANN, bytesOf('hello'), 'a.png')
    useInDocument('doc', 'Poster', [source.id])
    await addWorkflow('w', 'Thumbnails', withInputs([source.id]))

    await expect(service.delete(ANN, source.id)).rejects.toThrow(
      'This image is used by the document "Poster" and the workflow "Thumbnails". Remove it from those first.',
    )
  })
})

describe('SourceService.deleteMany', () => {
  it('deletes every unused image and says why each other one was refused', async () => {
    const used = await service.upload(ANN, bytesOf('used'), 'used.png')
    const free = await service.upload(ANN, bytesOf('free'), 'free.png')
    const spare = await service.upload(ANN, bytesOf('spare'), 'spare.png')
    const theirs = await service.upload(BEA, bytesOf('theirs'), 'theirs.png')
    useInDocument('doc', 'Poster', [used.id])

    const result = await service.deleteMany(ANN, [
      used.id,
      free.id,
      theirs.id,
      spare.id,
    ])

    expect(result).toEqual({
      deleted: [free.id, spare.id],
      refused: [
        {
          id: used.id,
          kind: 'conflict',
          reason:
            'This image is used by the document "Poster". Remove it from there first.',
        },
        {
          id: theirs.id,
          kind: 'not-found',
          reason: 'That image does not exist.',
        },
      ],
    })
    expect((await service.list(ANN)).map(({ id }) => id)).toEqual([used.id])
    expect(await service.list(BEA)).toHaveLength(1)
  })

  it('deletes an image named twice once', async () => {
    const source = await service.upload(ANN, bytesOf('hello'), 'a.png')

    expect(await service.deleteMany(ANN, [source.id, source.id])).toEqual({
      deleted: [source.id],
      refused: [],
    })
  })

  it('refuses an empty list, and one longer than the limit', async () => {
    await expect(service.deleteMany(ANN, [])).rejects.toThrow(ValidationError)
    const many = Array.from(
      { length: MAX_SOURCES_PER_DELETE + 1 },
      (_, index) => `id-${index}`,
    )
    await expect(service.deleteMany(ANN, many)).rejects.toThrow(ValidationError)
  })

  it('stops at an error that is not a refusal, rather than reporting it as one', async () => {
    const source = await service.upload(ANN, bytesOf('hello'), 'a.png')
    class UnreachableDocuments extends MemoryDocumentDao {
      override listBySource(): Promise<never> {
        return Promise.reject(new Error('The database is down.'))
      }
    }
    const broken = new SourceService({
      sources: new MemorySourceDao(memory),
      documents: new UnreachableDocuments(memory),
      workflows,
      store,
      inspector,
      clock,
      ids: new SequenceIds('src'),
      maxUploadBytes: 100,
      changes,
      previewCopies,
      newPictures: [newPictures],
    })

    await expect(broken.deleteMany(ANN, [source.id])).rejects.toThrow(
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

    await expect(service.delete(ANN, used.id)).rejects.toThrow(ConflictError)
    expect(changes.sent).toEqual([])

    await service.delete(ANN, free.id)
    expect(changes.eventsFor('ann')).toEqual([CHANGED])
  })

  it('says it once for a delete of several images, and not at all when none was deleted', async () => {
    const one = await service.upload(ANN, bytesOf('one'), 'one.png')
    const two = await service.upload(ANN, bytesOf('two'), 'two.png')
    const used = await service.upload(ANN, bytesOf('used'), 'used.png')
    useInDocument('doc', 'Poster', [used.id])
    changes.clear()

    await service.deleteMany(ANN, [used.id])
    expect(changes.sent).toEqual([])

    await service.deleteMany(ANN, [one.id, two.id, used.id])
    expect(changes.eventsFor('ann')).toEqual([CHANGED])
  })
})

describe('SourceService.delete racing a workflow change', () => {
  it('names the workflow when it was given the image after the check, as the database refuses the delete', async () => {
    const source = await service.upload(ANN, bytesOf('hello'), 'a.png')
    class LateWorkflows extends MemoryWorkflowDao {
      #calls = 0
      override async listBySource(sourceId: string) {
        this.#calls += 1
        if (this.#calls === 1) {
          await this.insert({
            id: 'w',
            ownerId: 'ann',
            name: 'Thumbnails',
            definition: withInputs([sourceId])(workflowDefinition()),
            revision: 0,
            detailsRevision: 0,
            historyCursor: 0,
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z',
          })
          return []
        }
        return super.listBySource(sourceId)
      }
    }
    const racing = new SourceService({
      sources: new MemorySourceDao(memory),
      documents: new MemoryDocumentDao(memory),
      workflows: new LateWorkflows(memory),
      store,
      inspector,
      clock,
      ids: new SequenceIds('src'),
      maxUploadBytes: 100,
      changes,
      previewCopies,
      newPictures: [newPictures],
    })

    await expect(racing.delete(ANN, source.id)).rejects.toThrow(
      new ConflictError(
        'This image is used by the workflow "Thumbnails". Remove it from there first.',
      ),
    )
    expect(await service.list(ANN)).toHaveLength(1)
  })
})

describe('SourceService.sweepOrphans', () => {
  it('removes old files no Source points at, and keeps referenced and recent ones', async () => {
    const kept = await service.upload(ANN, bytesOf('kept'), 'k.png')
    await service.upload(ANN, bytesOf('gone'), 'g.png')
    const goneHash = sha256('gone')
    const recentHash = sha256('recent')
    await service.delete(ANN, 'src-2')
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
