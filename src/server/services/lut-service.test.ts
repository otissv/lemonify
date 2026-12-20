import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { writeCube } from '@/features/luts/cube-file'
import { lutToHald } from '@/features/luts/hald'
import { encodeLut, identityLut } from '@/features/luts/lut'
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
import { seedStandardLuts } from '../dao/memory/standard-luts'
import { STANDARD_CATALOGUE } from '../tools/standard-catalogue'
import { catalogueFixture, entryFixture } from '@/test/standard-catalogue'
import { LutService, STANDARD_LUT_PAGE } from './lut-service'

const ANN = { userId: 'ann', name: 'Ann' }
const BEA = { userId: 'bea', name: 'Bea' }
const HOUR = 3_600_000
const CUBE = writeCube(identityLut(2), 'identity')
const SAMPLE = path.join(tmpdir(), `lut-preview-sample-${process.pid}.png`)
const SAMPLE_COLOUR = { r: 200, g: 100, b: 50 }

beforeAll(async () => {
  await sharp({
    create: { width: 4, height: 4, channels: 3, background: SAMPLE_COLOUR },
  })
    .png()
    .toFile(SAMPLE)
})

afterAll(async () => {
  await rm(SAMPLE, { force: true })
})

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
    previewSample: SAMPLE,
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
    previewSample: SAMPLE,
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

describe('LutService.standardPage over many', () => {
  it(`gives ${STANDARD_LUT_PAGE} at a time until the last`, async () => {
    seedStandardLuts(memory)
    const names: string[] = []
    let after: string | undefined
    do {
      const page = await service.standardPage({ category: 'cinematic' }, after)
      expect(page.luts.length).toBeLessThanOrEqual(STANDARD_LUT_PAGE)
      for (const { name } of page.luts) names.push(name)
      after = page.next ?? undefined
    } while (after !== undefined)

    const all = (await service.standard()).filter(
      ({ category }) => category === 'cinematic',
    )
    expect(names).toEqual(all.map(({ name }) => name))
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

    expect((await service.standard()).map((lut) => lut.id)).toEqual([id])
    expect(await service.list(ANN)).toEqual([])
  })

  it('pages a category, naming where the next page starts', async () => {
    await ship()
    const shelf = { category: 'cinematic' }

    expect(await service.standardPage(shelf)).toEqual({
      luts: await service.standard(),
      next: null,
    })
    expect(await service.standardPage(shelf, 'Fry')).toEqual({
      luts: [],
      next: null,
    })
  })

  it('lists one category or subcategory when asked', async () => {
    await ship()

    expect(
      await service.standard({ category: 'cinematic', subcategory: 'warm' }),
    ).toHaveLength(1)
    expect(await service.standard({ category: 'cinematic' })).toHaveLength(1)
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

    await expect(service.delete(ANN, id)).rejects.toThrow(ConflictError)
    const result = await service.deleteMany(ANN, [id])
    expect(result.refused).toEqual([
      { id, kind: 'conflict', reason: 'Standard LUTs cannot be deleted.' },
    ])
    expect(await service.standard()).toHaveLength(1)
    expect(changes.eventsFor('ann')).toEqual([])
  })

  it('gives the standard LUT when the same LUT is imported', async () => {
    const id = await ship()

    const lut = await service.import(
      ANN,
      bytesOf(writeCube(SHIPPED, 'copy')),
      'copy.cube',
    )

    expect(lut.id).toBe(id)
    expect(await service.list(ANN)).toEqual([])
    expect(changes.eventsFor('ann')).toEqual([])
  })

  it('writes the credit into the cube file of a standard LUT only', async () => {
    const id = await ship()
    const own = await service.import(ANN, bytesOf(CUBE), 'a.cube')

    const shipped = await service.file(ANN, id, 'cube')
    const mine = await service.file(ANN, own.id, 'cube')

    expect(String(shipped.bytes)).toMatch(/^# Based on a LUT by Q-DDL /m)
    expect(String(shipped.bytes)).toMatch(/^# Licensed under CC BY 4\.0 /m)
    expect(String(mine.bytes)).not.toContain('Q-DDL')
  })

  it('keeps its file through the sweep', async () => {
    await ship()
    clock.advance(2 * HOUR)

    expect(await service.sweepOrphans(HOUR)).toBe(0)
  })
})

describe('LutService.preview', () => {
  async function colourOf(webp: Buffer): Promise<number[]> {
    const data = await sharp(webp).removeAlpha().raw().toBuffer()
    return [...data.subarray(0, 3)]
  }

  it('shows the sample picture through the LUT', async () => {
    const inverted = identityLut(2)
    inverted.values = inverted.values.map((value) => 1 - value)
    const lut = await service.add(ANN, inverted, 'Invert')

    const shown = await colourOf(await service.preview(ANN, lut.id))

    for (const [channel, value] of [55, 155, 205].entries()) {
      expect(Math.abs((shown[channel] ?? 0) - value)).toBeLessThanOrEqual(3)
    }
  })

  it('shows only a LUT the User can use', async () => {
    const lut = await service.import(ANN, bytesOf(CUBE), 'a.cube')

    await expect(service.preview(BEA, lut.id)).rejects.toThrow(NotFoundError)
  })
})
