import sharp from 'sharp'
import { beforeEach, describe, expect, it } from 'vitest'

import { writeCube } from '@/features/luts/cube-file'
import { lutToHald } from '@/features/luts/hald'
import { identityLut } from '@/features/luts/lut'
import { createLutStep } from '@/features/luts/lut-step'
import { createGroupStep } from '@/features/pipeline/pipeline'
import { documentRecord } from '../dao/contract/library-dao.contract'
import { MemoryDocumentDao } from '../dao/memory/document-dao'
import { MemoryLutDao } from '../dao/memory/lut-dao'
import { MemoryStore } from '../dao/memory/store'
import { MemoryWorkflowDao } from '../dao/memory/workflow-dao'
import {
  ConflictError,
  LimitError,
  NotFoundError,
  ValidationError,
} from '../errors'
import {
  FixedClock,
  MemorySourceStore,
  RecordingPublisher,
  SequenceIds,
  bytesOf,
} from '../testing/fakes'
import { pipelineOf } from '@/test/pipelines'
import { LutService } from './lut-service'

const ANN = { userId: 'ann', name: 'Ann' }
const BEA = { userId: 'bea', name: 'Bea' }
const HOUR = 3_600_000
const CUBE = writeCube(identityLut(2), 'identity')

let memory: MemoryStore
let documents: MemoryDocumentDao
let store: MemorySourceStore
let changes: RecordingPublisher
let clock: FixedClock
let service: LutService

beforeEach(() => {
  memory = new MemoryStore()
  documents = new MemoryDocumentDao(memory)
  store = new MemorySourceStore()
  changes = new RecordingPublisher()
  clock = new FixedClock()
  service = new LutService({
    luts: new MemoryLutDao(memory),
    documents,
    workflows: new MemoryWorkflowDao(memory),
    store,
    clock,
    ids: new SequenceIds('lut'),
    maxUploadBytes: 100_000,
    changes,
  })
})

async function* one(bytes: Uint8Array): AsyncIterable<Uint8Array> {
  yield bytes
}

async function haldPng(level: number): Promise<Uint8Array> {
  const image = lutToHald(identityLut(level * level))
  return sharp(image.data, {
    raw: { width: image.width, height: image.height, channels: 3 },
  })
    .toColourspace('rgb16')
    .png()
    .toBuffer()
}

async function useIn(lutId: string): Promise<void> {
  const pipeline = pipelineOf(createGroupStep([createLutStep(lutId)]))
  await documents.insert(documentRecord({ pipeline, name: 'Poster' }), [])
}

describe('LutService.import', () => {
  it('adds a cube LUT, named after its file, and tells the tabs', async () => {
    const lut = await service.import(ANN, bytesOf(CUBE), 'dir/Warm film.cube')

    expect(lut).toMatchObject({
      id: 'lut-1',
      ownerId: 'ann',
      name: 'Warm film',
      dimension: 3,
      size: 2,
    })
    expect(await service.load(ANN, lut.id)).toEqual(identityLut(2))
    expect(changes.eventsFor('ann')).toEqual([{ type: 'luts.changed' }])
  })

  it('reads a 16-bit Hald PNG at full precision', async () => {
    const lut = await service.import(ANN, one(await haldPng(4)), 'hald.png')

    expect(lut).toMatchObject({ dimension: 3, size: 16, name: 'hald' })
    const loaded = await service.load(ANN, lut.id)
    for (const [index, value] of loaded.values.entries()) {
      expect(value).toBeCloseTo(identityLut(16).values[index] ?? -1, 4)
    }
  })

  it('keeps the same LUT added twice as one', async () => {
    await service.import(ANN, bytesOf(CUBE), 'a.cube')
    const again = await service.import(ANN, bytesOf(CUBE), 'b.cube')

    expect(again.id).toBe('lut-1')
    expect(await service.list(ANN)).toHaveLength(1)
    expect(changes.eventsFor('ann')).toHaveLength(1)
  })

  it.each([
    ['text that is not a LUT', bytesOf('hello'), 'Line 1'],
    ['an empty file', bytesOf(''), 'LUT_3D_SIZE'],
    ['bytes that are not text', one(Uint8Array.from([0xff, 0xfe, 0])), 'text'],
    [
      'a broken PNG',
      one(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
      'PNG',
    ],
  ])('refuses %s with a plain message', async (_name, body, message) => {
    const imported = service.import(ANN, body, 'bad.cube')

    await expect(imported).rejects.toThrow(ValidationError)
    await expect(imported).rejects.toThrow(message)
    expect(await service.list(ANN)).toEqual([])
    expect(store.files.size).toBe(0)
  })

  it('refuses a PNG that is not a Hald image', async () => {
    const png = await sharp({
      create: { width: 30, height: 20, channels: 3, background: '#000' },
    })
      .png()
      .toBuffer()

    await expect(service.import(ANN, one(png), 'photo.png')).rejects.toThrow(
      'Hald PNG',
    )
  })

  it('refuses a file over the upload limit', async () => {
    await expect(
      service.import(ANN, one(new Uint8Array(100_001)), 'big.cube'),
    ).rejects.toThrow(LimitError)
  })
})

describe('LutService usage and delete', () => {
  it('names what uses a LUT and refuses to delete it', async () => {
    const lut = await service.import(ANN, bytesOf(CUBE), 'a.cube')
    await useIn(lut.id)

    expect(await service.usage(ANN, lut.id)).toEqual([
      { kind: 'document', id: 'doc-1', name: 'Poster' },
    ])
    await expect(service.delete(ANN, lut.id)).rejects.toThrow(ConflictError)
    await expect(service.delete(ANN, lut.id)).rejects.toThrow('"Poster"')
  })

  it('keeps each User to their own LUTs', async () => {
    const lut = await service.import(ANN, bytesOf(CUBE), 'a.cube')

    for (const refused of [
      service.get(BEA, lut.id),
      service.load(BEA, lut.id),
      service.open(BEA, lut.id),
      service.usage(BEA, lut.id),
      service.delete(BEA, lut.id),
    ]) {
      await expect(refused).rejects.toThrow(NotFoundError)
    }
  })

  it('deletes several, saying why each other one stays', async () => {
    const used = await service.import(ANN, bytesOf(CUBE), 'a.cube')
    const free = await service.import(
      ANN,
      bytesOf(writeCube(identityLut(3), 't')),
      'b.cube',
    )
    await useIn(used.id)
    changes.clear()

    const result = await service.deleteMany(ANN, [used.id, free.id, 'none'])

    expect(result.deleted).toEqual([free.id])
    expect(result.refused.map(({ id, kind }) => [id, kind])).toEqual([
      [used.id, 'conflict'],
      ['none', 'not-found'],
    ])
    expect(changes.eventsFor('ann')).toEqual([{ type: 'luts.changed' }])
    await expect(service.deleteMany(ANN, [])).rejects.toThrow(ValidationError)
  })

  it('removes the file of a deleted LUT at the next sweep', async () => {
    const lut = await service.import(ANN, bytesOf(CUBE), 'a.cube')
    await service.delete(ANN, lut.id)
    clock.advance(2 * HOUR)

    expect(await service.sweepOrphans(HOUR)).toBe(1)
    expect(store.files.size).toBe(0)
  })
})
