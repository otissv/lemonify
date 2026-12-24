import { text } from 'node:stream/consumers'
import sharp from 'sharp'
import { beforeEach, describe, expect, it } from 'vitest'

import { DEFAULT_PAGE_SIZE } from '@/features/lists/list-query'
import { LutRefusedBecause } from '@/features/luts/deleted-luts'
import { writeCube } from '@/features/luts/cube-file'
import { lutToHald } from '@/features/luts/hald'
import { encodeLut, identityLut } from '@/features/luts/lut'
import { createLutStep } from '@/features/luts/lut-step'
import { createGroupStep } from '@/features/pipeline/pipeline'
import { documentRecord } from '../dao/contract/library-dao.contract'
import { MemoryDocumentDao } from '../dao/memory/document-dao'
import { MemoryLutDao } from '../dao/memory/lut-dao'
import { MemoryRecipeDao } from '../dao/memory/recipe-dao'
import { MemoryStore } from '../dao/memory/store'
import { MemoryWorkflowDao } from '../dao/memory/workflow-dao'
import { LimitError, NotFoundError, ValidationError } from '../errors'
import {
  FixedClock,
  MemorySourceStore,
  RecordingActivity,
  RecordingPublisher,
  SequenceIds,
  bytesOf,
} from '../testing/fakes'
import { pipelineOf } from '@/test/pipelines'
import { seedStandardLuts } from '../dao/memory/standard-luts'
import { STANDARD_CATALOGUE } from '../tools/standard-catalogue'
import { catalogueFixture, entryFixture } from '@/test/standard-catalogue'
import { LutService } from './lut-service'

const ANN = { userId: 'ann', name: 'Ann' }
const BEA = { userId: 'bea', name: 'Bea' }
const HOUR = 3_600_000
const CUBE = writeCube(identityLut(2), 'identity')
let memory: MemoryStore
let documents: MemoryDocumentDao
let store: MemorySourceStore
let changes: RecordingPublisher
let activity: RecordingActivity
let clock: FixedClock
let service: LutService

beforeEach(() => {
  memory = new MemoryStore()
  documents = new MemoryDocumentDao(memory)
  store = new MemorySourceStore()
  changes = new RecordingPublisher()
  activity = new RecordingActivity()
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
    activity,
    catalogue: STANDARD_CATALOGUE,
  })
})

/** A service whose catalogue holds only the LUT the tests ship. */
function shippingFry(): LutService {
  return new LutService({
    luts: new MemoryLutDao(memory),
    documents,
    workflows: new MemoryWorkflowDao(memory),
    store,
    clock,
    ids: new SequenceIds('lut'),
    maxUploadBytes: 100_000,
    changes,
    activity,
    catalogue: catalogueFixture({
      luts: [entryFixture({ id: 'standard-fry', name: 'Fry' })],
    }),
  })
}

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
    const { lut } = await service.import(
      ANN,
      bytesOf(CUBE),
      'dir/Warm film.cube',
    )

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
    const { lut } = await service.import(ANN, one(await haldPng(4)), 'hald.png')

    expect(lut).toMatchObject({ dimension: 3, size: 16, name: 'hald' })
    const loaded = await service.load(ANN, lut.id)
    for (const [index, value] of loaded.values.entries()) {
      expect(value).toBeCloseTo(identityLut(16).values[index] ?? -1, 4)
    }
  })

  it('adds nothing when the name and the colours are those of a LUT already there', async () => {
    const first = await service.import(ANN, bytesOf(CUBE), 'a.cube')
    const again = await service.import(ANN, bytesOf(CUBE), 'a.cube')

    expect(first.created).toBe(true)
    expect(again).toEqual({ lut: first.lut, created: false })
    expect((await service.list(ANN)).total).toBe(1)
    expect(changes.eventsFor('ann')).toHaveLength(1)
  })

  it('adds a LUT with the colours of another under its own name, and deleting one leaves the other', async () => {
    const { lut: first } = await service.import(ANN, bytesOf(CUBE), 'a.cube')
    const { lut: copy } = await service.import(ANN, bytesOf(CUBE), 'b.cube')

    expect(copy).toMatchObject({
      id: 'lut-2',
      name: 'b',
      contentHash: first.contentHash,
    })
    await service.delete(ANN, { ids: [first.id] })
    clock.advance(2 * HOUR)
    expect(await service.sweepOrphans(HOUR)).toBe(0)
    expect(await service.load(ANN, copy.id)).toEqual(identityLut(2))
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
    expect((await service.list(ANN)).total).toBe(0)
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
    const { lut } = await service.import(ANN, bytesOf(CUBE), 'a.cube')
    await useIn(lut.id)

    expect(await service.usage(ANN, lut.id)).toEqual([
      { kind: 'document', id: 'doc-1', name: 'Poster' },
    ])
    const { deleted, refusals } = await service.delete(ANN, { ids: [lut.id] })
    expect(deleted).toBe(0)
    expect(refusals).toEqual([
      {
        id: lut.id,
        name: 'a',
        because: LutRefusedBecause.InUse,
        reason: expect.stringContaining('"Poster"'),
      },
    ])
    expect((await service.list(ANN)).total).toBe(1)
  })

  it('keeps each User to their own LUTs', async () => {
    const { lut } = await service.import(ANN, bytesOf(CUBE), 'a.cube')

    for (const refused of [
      service.get(BEA, lut.id),
      service.load(BEA, lut.id),
      service.file(BEA, lut.id),
      service.usage(BEA, lut.id),
    ]) {
      await expect(refused).rejects.toThrow(NotFoundError)
    }
    expect(await service.delete(BEA, { ids: [lut.id] })).toMatchObject({
      deleted: 0,
      refusals: [{ name: null, because: LutRefusedBecause.Missing }],
    })
    expect(await service.lookUp(BEA, { ids: lut.id })).toEqual([])
    expect((await service.list(ANN)).total).toBe(1)
  })

  it('keeps a LUT the recipe of another uses, and names that one', async () => {
    const { lut: used } = await service.import(ANN, bytesOf(CUBE), 'used.cube')
    const { lut: warm } = await service.import(ANN, bytesOf(CUBE), 'warm.cube')
    const step = createLutStep(used.id)
    await new MemoryRecipeDao(memory).applyChange({
      lutId: warm.id,
      ownerId: 'ann',
      expectedRevision: 0,
      steps: [step],
      patch: {
        forward: { type: 'add-step', step, index: 0 },
        inverse: { type: 'remove-step', stepId: step.id },
      },
      maxEntries: 100,
      now: '2026-01-01T00:00:00.000Z',
    })

    expect(await service.usage(ANN, used.id)).toEqual([
      { kind: 'lut', id: warm.id, name: 'warm' },
    ])
    const { refusals } = await service.delete(ANN, { ids: [used.id] })
    expect(refusals[0]?.reason).toContain('the recipe of the LUT "warm"')
    expect(
      await service.delete(ANN, { ids: [used.id, warm.id] }),
    ).toMatchObject({ deleted: 2, refused: 0 })
  })

  it('deletes several, saying why each other one stays', async () => {
    const { lut: used } = await service.import(ANN, bytesOf(CUBE), 'a.cube')
    const { lut: free } = await service.import(
      ANN,
      bytesOf(writeCube(identityLut(3), 't')),
      'b.cube',
    )
    await useIn(used.id)
    changes.clear()

    const result = await service.delete(ANN, {
      ids: [used.id, free.id, 'none', free.id],
    })

    expect(result).toMatchObject({ deleted: 1, refused: 2 })
    expect(activity.recorded).toEqual([])
    expect(result.refusals.map(({ id, because }) => [id, because])).toEqual([
      [used.id, LutRefusedBecause.InUse],
      ['none', LutRefusedBecause.Missing],
    ])
    expect(changes.eventsFor('ann')).toEqual([{ type: 'luts.changed' }])
    await expect(service.delete(ANN, { ids: [] })).rejects.toThrow(
      ValidationError,
    )
  })

  it('deletes all a search finds, unless they are not as many as were seen', async () => {
    const { lut: kept } = await service.import(
      ANN,
      bytesOf(CUBE),
      'warm film.cube',
    )
    for (const [size, name] of [
      [3, 'warm.cube'],
      [4, 'cold.cube'],
    ] as const) {
      const cube = writeCube(identityLut(size), 't')
      await service.import(ANN, bytesOf(cube), name)
    }
    const warm = { all: true, q: 'warm', except: [kept.id] }

    await expect(
      service.delete(ANN, { ...warm, count: 2 }),
    ).rejects.toMatchObject({ code: 'selection_changed' })
    expect((await service.list(ANN)).total).toBe(3)

    expect(await service.delete(ANN, { ...warm, count: 1 })).toMatchObject({
      deleted: 1,
      refused: 0,
    })
    const { items } = await service.list(ANN, { sort: 'name' })
    expect(items.map(({ name }) => name)).toEqual(['cold', 'warm film'])
  })

  it('keeps in the activity that several were deleted together', async () => {
    const { lut: first } = await service.import(ANN, bytesOf(CUBE), 'a.cube')
    const { lut: second } = await service.import(
      ANN,
      bytesOf(writeCube(identityLut(3), 't')),
      'b.cube',
    )
    const ids = [first.id, second.id]
    await service.delete(ANN, { ids })
    expect(activity.recorded).toMatchObject([
      { userId: 'ann', event: { action: 'deleted', kind: 'lut', count: 2 } },
    ])
  })

  it('removes the file of a deleted LUT at the next sweep', async () => {
    const { lut } = await service.import(ANN, bytesOf(CUBE), 'a.cube')
    await service.delete(ANN, { ids: [lut.id] })
    clock.advance(2 * HOUR)

    expect(await service.sweepOrphans(HOUR)).toBe(1)
    expect(store.files.size).toBe(0)
  })
})

describe('LutService.standard over many', () => {
  it('gives a page at a time until the last', async () => {
    seedStandardLuts(memory)
    const names: string[] = []
    let after: string | undefined
    let total = 0
    do {
      const page = await service.standard({ category: 'cinematic', after })
      expect(page.items.length).toBeLessThanOrEqual(DEFAULT_PAGE_SIZE)
      for (const { name } of page.items) names.push(name)
      after = page.next ?? undefined
      total = page.total
    } while (after !== undefined)

    expect(names).toHaveLength(total)
    expect(new Set(names).size).toBe(total)
  })

  it('refuses a cursor of another category', async () => {
    seedStandardLuts(memory)
    const { next } = await service.standard({ category: 'cinematic', limit: 1 })

    await expect(
      service.standard({ category: 'color-moods', after: next }),
    ).rejects.toMatchObject({ code: 'invalid_cursor' })
  })
})

describe('LutService standard LUTs', () => {
  const SHIPPED = identityLut(5)

  beforeEach(() => {
    service = shippingFry()
  })

  async function ship(): Promise<string> {
    const staged = await store.stage(one(encodeLut(SHIPPED)), 100_000)
    await staged.commit()
    memory.luts.set('standard-fry', {
      id: 'standard-fry',
      ownerId: null,
      category: 'cinematic',
      subcategory: 'warm',
      description: 'Warm colours.',
      contentHash: staged.contentHash,
      name: 'Fry',
      dimension: 3,
      size: 5,
      bytes: staged.bytes,
      createdAt: '2026-01-01T00:00:00.000Z',
    })
    return 'standard-fry'
  }

  it('lists them for everyone, apart from each library', async () => {
    const id = await ship()

    const { items } = await service.standard()
    expect(items.map((lut) => lut.id)).toEqual([id])
    expect((await service.list(ANN)).total).toBe(0)
  })

  it('lists one category or subcategory when asked', async () => {
    await ship()

    const category = 'cinematic'
    expect(
      await service.standard({ category, subcategory: 'warm' }),
    ).toMatchObject({ total: 1 })
    expect(await service.standard({ category })).toMatchObject({ total: 1 })
  })

  it.each([
    [{ category: 'nope' }, /not a category.*cinematic/],
    [{ category: 'cinematic', subcategory: 'cool' }, /not a subcategory.*warm/],
    [{ subcategory: 'nope' }, /not a subcategory/],
  ])('refuses the shelf %o, naming the ones there are', async (shelf, why) => {
    await expect(service.standard(shelf)).rejects.toThrow(why)
    await expect(service.standard(shelf)).rejects.toThrow(ValidationError)
  })

  it('names the categories that hold LUTs', () => {
    expect(service.categories()).toEqual([
      {
        id: 'cinematic',
        label: 'Cinematic',
        subcategories: [{ id: 'warm', label: 'Warm' }],
      },
    ])
  })

  it('lets every User read and use one', async () => {
    const id = await ship()

    for (const actor of [ANN, BEA]) {
      expect((await service.get(actor, id)).name).toBe('Fry')
      expect(await service.load(actor, id)).toEqual(SHIPPED)
      expect(await service.usage(actor, id)).toEqual([])
    }
  })

  it('refuses to delete one', async () => {
    const id = await ship()

    const { refusals } = await service.delete(ANN, { ids: [id] })
    expect(refusals).toEqual([
      {
        id,
        name: 'Fry',
        because: LutRefusedBecause.Standard,
        reason: 'Standard LUTs cannot be deleted.',
      },
    ])
    await service.delete(ANN, { all: true })
    expect((await service.standard()).total).toBe(1)
    expect(changes.eventsFor('ann')).toEqual([])
  })

  it('adds a LUT with a standard one’s colours to the library, under its own name', async () => {
    const id = await ship()

    for (const name of ['copy', 'Fry']) {
      const { lut, created } = await service.import(
        ANN,
        bytesOf(writeCube(SHIPPED, 'copy')),
        `${name}.cube`,
      )
      expect(created).toBe(true)
      expect(lut).toMatchObject({ name, ownerId: 'ann' })
      expect(lut.id).not.toBe(id)
    }
    expect((await service.list(ANN)).total).toBe(2)
  })

  it('says which LUTs of a document file ship here, by id and colours', async () => {
    const id = await ship()
    const { contentHash } = await service.get(ANN, id)
    const { lut } = await service.import(ANN, bytesOf(CUBE), 'a.cube')

    expect(await service.isShipped(id, contentHash)).toBe(true)
    expect(await service.isShipped(id, 'other')).toBe(false)
    expect(await service.isShipped(lut.id, lut.contentHash)).toBe(false)
    expect(await service.isShipped('none', contentHash)).toBe(false)
  })

  it('writes the credit into the cube file of a standard LUT only', async () => {
    const id = await ship()
    const { lut: own } = await service.import(ANN, bytesOf(CUBE), 'a.cube')

    const shipped = await service.file(ANN, id, { format: 'cube' })
    const mine = await service.file(ANN, own.id, { format: 'cube' })

    const credited = await text(shipped.stream)
    expect(credited).toMatch(/^# Based on a LUT by Q-DDL /m)
    expect(credited).toMatch(/^# Licensed under CC BY 4\.0 /m)
    expect(await text(mine.stream)).not.toContain('Q-DDL')
  })

  it('keeps its file through the sweep', async () => {
    await ship()
    clock.advance(2 * HOUR)

    expect(await service.sweepOrphans(HOUR)).toBe(0)
  })
})
