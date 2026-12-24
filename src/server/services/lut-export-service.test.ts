import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { buffer, text } from 'node:stream/consumers'

import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { parseCube } from '@/features/luts/cube-file'
import { lutFromHald } from '@/features/luts/hald'
import { STANDARD_CATALOGUE } from '../tools/standard-catalogue'
import { identityLut } from '@/features/luts/lut'
import type { Lut } from '@/features/luts/lut'
import { applyLut, LutInput } from '@/features/luts/lut-lookup'
import { createLutStep, LUT_GONE } from '@/features/luts/lut-step'
import { createSharpStep } from '@/features/pipeline/pipeline'
import type { PipelineStep } from '@/features/pipeline/pipeline'
import { documentRecord } from '../dao/contract/library-dao.contract'
import { MemoryDocumentDao } from '../dao/memory/document-dao'
import { MemoryLutDao } from '../dao/memory/lut-dao'
import { MemoryResultDao } from '../dao/memory/result-dao'
import { MemorySourceDao } from '../dao/memory/source-dao'
import { MemoryStore } from '../dao/memory/store'
import { MemoryWorkflowDao } from '../dao/memory/workflow-dao'
import { NotFoundError, ValidationError } from '../errors'
import { DocumentPlanner } from '../render/document-planner'
import {
  FixedClock,
  MemoryResultStore,
  MemorySourceStore,
  RecordingPreviewCopies,
  RecordingActivity,
  RecordingPublisher,
  SequenceIds,
} from '../testing/fakes'
import { EngineTargetKind, SharpImageEngine } from '../tools/image-engine'
import { FileRenderStore } from '../tools/render-store'
import { testSourceStore } from '../testing/test-source-store'
import { LutExportService } from './lut-export-service'
import { LutService } from './lut-service'
import { ResultService } from './result-service'
import { pipelineOf } from '@/test/pipelines'

const ANN = { userId: 'ann', name: 'Ann' }
const BEA = { userId: 'bea', name: 'Bea' }

let root: string
let documents: MemoryDocumentDao
let luts: LutService
let service: LutExportService

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'lut-export-'))
  const memory = new MemoryStore()
  documents = new MemoryDocumentDao(memory)
  const workflows = new MemoryWorkflowDao(memory)
  const lutDao = new MemoryLutDao(memory)
  const lutStore = testSourceStore(path.join(root, 'luts'))
  const shared = {
    clock: new FixedClock(),
    changes: new RecordingPublisher(),
    activity: new RecordingActivity(),
    catalogue: STANDARD_CATALOGUE,
  }
  luts = new LutService({
    ...shared,
    luts: lutDao,
    documents,
    workflows,
    store: lutStore,
    ids: new SequenceIds('lut'),
    maxUploadBytes: 100_000_000,
  })
  const planner = new DocumentPlanner({
    luts: lutDao,
    lutStore,
    documents,
    workflows,
    sources: new MemorySourceDao(memory),
    sourceStore: new MemorySourceStore(),
    renders: new FileRenderStore(
      path.join(root, 'renders'),
      Number.MAX_SAFE_INTEGER,
    ),
    results: new ResultService({
      ...shared,
      results: new MemoryResultDao(),
      store: new MemoryResultStore(),
      ids: new SequenceIds('res'),
      maxBytesPerUser: Number.MAX_SAFE_INTEGER,
      previewCopies: new RecordingPreviewCopies(),
    }),
  })
  service = new LutExportService({
    documents,
    planner,
    luts,
  })
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

async function document(...steps: PipelineStep[]): Promise<string> {
  const record = documentRecord({
    pipeline: pipelineOf(...steps),
    name: 'Poster',
  })
  await documents.insert(record, [])
  return record.id
}

function expectColours(
  lut: Lut,
  expected: (red: number, green: number, blue: number) => number[],
  within = 1 / 255,
): void {
  const identity = identityLut(lut.size)
  for (let at = 0; at < lut.values.length; at += 3) {
    const [red = 0, green = 0, blue = 0] = identity.values.subarray(at, at + 3)
    for (const [channel, value] of expected(red, green, blue).entries())
      expect(
        Math.abs((lut.values[at + channel] ?? 0) - value),
      ).toBeLessThanOrEqual(within)
  }
}

describe('exporting a document as a LUT', () => {
  it('gives the identity, 33 points a side, for a document with no colour steps, and keeps it in the library', async () => {
    const exported = await service.export(ANN, await document(), {})

    expect(exported.leftOut).toEqual([])
    expect(exported.lut).toMatchObject({ name: 'Poster', size: 33 })
    expect((await luts.list(ANN)).total).toBe(1)
    expectColours(
      await luts.load(ANN, exported.lut.id),
      (r, g, b) => [r, g, b],
      1e-6,
    )
  })

  it('gives at every grid point the colour the colour steps give, in order', async () => {
    const id = await document(
      createSharpStep('negate'),
      createSharpStep('linear', { a: 0.5, b: 0 }),
    )

    const { lut } = await service.export(ANN, id, { grid: 17 })

    expect(lut.size).toBe(17)
    expectColours(
      await luts.load(ANN, lut.id),
      (r, g, b) => [(1 - r) / 2, (1 - g) / 2, (1 - b) / 2],
      1e-6,
    )
  })

  it('holds a LUT step, and leaves out and lists what it cannot hold', async () => {
    const swap = identityLut(2)
    for (let at = 0; at < swap.values.length; at += 3) {
      const [red = 0, green = 0, blue = 0] = swap.values.subarray(at, at + 3)
      swap.values.set([blue, red, green], at)
    }
    const { lut: kept } = await luts.add(ANN, swap, 'swap')
    const blur = createSharpStep('blur', { sigma: 5 })
    const gone = createLutStep('missing')
    const id = await document(createLutStep(kept.id), blur, gone)

    const exported = await service.export(ANN, id, { grid: 17 })

    expect(exported.leftOut.map(({ stepId }) => stepId)).toEqual([
      blur.id,
      gone.id,
    ])
    expect(exported.leftOut[1]).toEqual({
      stepId: gone.id,
      name: 'LUT',
      reason: LUT_GONE,
    })
    expectColours(await luts.load(ANN, exported.lut.id), (r, g, b) => [b, r, g])
  })

  it('works a Hald export out on the square grid nearest the one asked for', async () => {
    const { lut } = await service.export(ANN, await document(), {
      grid: 33,
      format: 'hald',
    })
    expect(lut.size).toBe(36)

    const file = await luts.file(ANN, lut.id, { format: 'hald' })

    expect(file).toMatchObject({
      fileName: 'Poster.png',
      mediaType: 'image/png',
    })
    const { data, info } = await sharp(await buffer(file.stream))
      .toColourspace('rgb16')
      .raw({ depth: 'ushort' })
      .toBuffer({ resolveWithObject: true })
    const read = lutFromHald({
      ...info,
      data: new Uint16Array(data.buffer, data.byteOffset, data.byteLength / 2),
    })
    expectColours(read, (r, g, b) => [r, g, b], 1e-4)
  })

  it.each([
    { grid: 65, format: 'cube', size: 65 },
    { grid: 65, format: 'hald', size: 64 },
    { grid: 17, format: 'hald', size: 16 },
  ])('exports a $format on a grid of $grid', async ({ grid, format, size }) => {
    const id = await document(createSharpStep('negate'))

    const { lut } = await service.export(ANN, id, { grid, format })

    expect(lut.size).toBe(size)
    expectColours(await luts.load(ANN, lut.id), (r, g, b) => [
      1 - r,
      1 - g,
      1 - b,
    ])
  })

  it.each([
    createSharpStep('greyscale'),
    createSharpStep('threshold', { threshold: 128 }),
    createSharpStep('tint', { colour: '#2f80c0' }),
    createSharpStep('modulate', { saturation: 0.5 }),
    createSharpStep('gamma', { gamma: 1.8, gammaOut: 2.4 }),
    createSharpStep('linear', { a: [1, 0.5, 2], b: [0, 10, -10] }),
    createSharpStep('recomb', {
      matrix: [
        [0, 0, 1],
        [0, 1, 0],
        [1, 0, 0],
      ],
    }),
  ])('holds a $op step', async (step) => {
    const { lut, leftOut } = await service.export(ANN, await document(step), {
      grid: 17,
    })

    expect(leftOut).toEqual([])
    expect((await luts.load(ANN, lut.id)).values).not.toEqual(
      identityLut(17).values,
    )
  })

  it('bakes stacked steps in floating point, keeping what leaves 0 to 1 until the end', async () => {
    const id = await document(
      createSharpStep('linear', { a: 0.02, b: 0 }),
      createSharpStep('linear', { a: 200, b: 0 }),
      createSharpStep('linear', { a: 0.25, b: 0 }),
    )

    const { lut } = await service.export(ANN, id, { grid: 65 })

    expectColours(await luts.load(ANN, lut.id), (r, g, b) => [r, g, b], 1e-6)
  })

  it('gives the identity for a gamma undone by its gamma out, where 8-bit steps lose the shadows', async () => {
    const { lut } = await service.export(
      ANN,
      await document(createSharpStep('gamma')),
      {},
    )
    expectColours(await luts.load(ANN, lut.id), (r, g, b) => [r, g, b], 1e-6)
  })

  it('leaves out a step whose options a LUT cannot hold, and says so', async () => {
    const step = createSharpStep('linear', {
      a: [1, 1, 1, 0.5],
      b: [0, 0, 0, 0],
    })

    const { lut, leftOut } = await service.export(ANN, await document(step), {})

    expect(leftOut).toEqual([
      {
        stepId: step.id,
        name: 'Linear',
        reason: 'A LUT cannot hold it with these options.',
      },
    ])
    expectColours(await luts.load(ANN, lut.id), (r, g, b) => [r, g, b], 1e-6)
  })

  it('reads a tint written in any way Sharp reads a colour', async () => {
    const [written, hex] = await Promise.all(
      ['rgb(47, 128, 192)', '#2f80c0'].map(async (colour) => {
        const step = createSharpStep('tint', { colour })
        const { lut, leftOut } = await service.export(
          ANN,
          await document(step),
          { grid: 17 },
        )
        expect(leftOut).toEqual([])
        return luts.load(ANN, lut.id)
      }),
    )
    expect(written?.values).toEqual(hex?.values)
  })

  it.each([
    [createSharpStep('negate'), createSharpStep('linear', { a: 0.6, b: 30 })],
    [
      createSharpStep('greyscale'),
      createSharpStep('tint', { colour: '#c08040' }),
    ],
    [
      createSharpStep('modulate', {
        brightness: 1.1,
        saturation: 1.3,
        hue: 20,
      }),
    ],
    [
      {
        ...createSharpStep('linear', { a: 1.4, b: -20 }),
        blend: { mode: 'overlay' as const, opacity: 60 },
      },
    ],
    [createSharpStep('gamma', { gamma: 1.8, gammaOut: 2.2 })],
    [createSharpStep('gamma')],
    [
      createSharpStep('recomb', {
        matrix: [
          [0.4, 0.7, 0.2],
          [0.3, 0.6, 0.1],
          [-0.2, 0.5, 0.9],
        ],
      }),
    ],
  ])('gives a picture the colours the document draws', async (...steps) => {
    const width = 64
    const height = 64
    const pixels = Buffer.alloc(width * height * 3)
    for (let at = 0; at < width * height; at += 1) {
      const x = at % width
      const y = Math.floor(at / width)
      pixels.set([x * 4, y * 4, ((x + y) * 2) % 256], at * 3)
    }
    const input = path.join(root, 'colours.png')
    const output = path.join(root, 'drawn.png')
    await sharp(pixels, { raw: { width, height, channels: 3 } })
      .png()
      .toFile(input)
    await new SharpImageEngine().render({
      input: { kind: 'file', path: input },
      steps,
      target: { kind: EngineTargetKind.Intermediate },
      output,
    })
    const drawn = await sharp(output).ensureAlpha().raw().toBuffer()
    const before = await sharp(input).ensureAlpha().raw().toBuffer()

    const { lut } = await service.export(ANN, await document(...steps), {})
    const table = await luts.load(ANN, lut.id)
    const looked = applyLut(before, table, LutInput.Srgb)

    let apart = 0
    for (const [index, value] of looked.entries())
      apart += Math.abs(value - (drawn[index] ?? 0))
    expect(apart / looked.length).toBeLessThanOrEqual(3)
  })

  it('writes the LUT as a cube file', async () => {
    const { lut } = await service.export(ANN, await document(), { grid: 17 })

    const file = await luts.file(ANN, lut.id, { format: 'cube' })

    expect(file.fileName).toBe('Poster.cube')
    expect(parseCube(await text(file.stream)).size).toBe(17)
  })

  it('refuses a Hald file of a LUT whose grid is not square', async () => {
    const { lut: kept } = await luts.add(ANN, identityLut(3), 'odd')
    await expect(luts.file(ANN, kept.id, { format: 'hald' })).rejects.toThrow(
      ValidationError,
    )
  })

  it('exports only the owner’s documents, and refuses a grid it does not offer', async () => {
    const id = await document()
    await expect(service.export(BEA, id, {})).rejects.toThrow(NotFoundError)
    await expect(service.export(ANN, id, { grid: 20 })).rejects.toThrow(
      ValidationError,
    )
    expect((await luts.list(ANN)).total).toBe(0)
  })
})
