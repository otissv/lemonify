// @vitest-environment node
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import type { Stroke } from '@/features/painting/stroke'
import { canvasOfSize } from '@/features/pipeline/canvas'
import { DEFAULT_LAYER_SETTINGS } from '@/features/pipeline/layer'

import { storedStroke } from '../painting/stroke-records.ts'
import type { StrokeRecord } from '../painting/stroke-records.ts'
import { EngineTargetKind, SharpImageEngine } from './image-engine.ts'
import type { EngineLayer, EngineStep } from './image-engine.ts'
import { FilePaintCheckpoints } from './paint-checkpoints.ts'
import { CHECKPOINT_EVERY } from '@/features/painting/stroke-groups'

import { checkpointKey } from './paint-renderer.ts'
import type { PaintStroke } from './paint-renderer.ts'
import { FileRenderStore, RenderKind } from './render-store.ts'

const CANVAS = canvasOfSize(40, 30)

let directory = ''

beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'lemonify-engine-paint-'))
})

afterEach(async () => {
  await rm(directory, { recursive: true, force: true })
})

function strokes(count: number): PaintStroke[] {
  const chain: PaintStroke[] = []
  let parent: StrokeRecord | null = null
  for (let index = 0; index < count; index += 1) {
    const stroke: Stroke = {
      id: `00000000-0000-4000-8000-${index.toString().padStart(12, '0')}`,
      tool: index % 4 === 3 ? 'eraser' : 'paint',
      ...(index % 4 === 3
        ? {}
        : { colour: index % 2 === 0 ? '#3366cc' : '#cc6633' }),
      brush: { size: 5, hardness: 50, opacity: 90, flow: 70, spacing: 20 },
      points: [
        [index, 2, 1],
        [40 - index, 28, 0.5],
      ],
      clip: [
        [0, 0],
        [40, 0],
        [40, 30],
        [0, 30],
      ],
    } as Stroke
    parent = storedStroke(stroke, parent)
    chain.push({ stroke: parent.stroke, digest: parent.digest })
  }
  return chain
}

function paintedLayer(painting: PaintStroke[]): EngineLayer {
  return { kind: 'layer', painting, ...DEFAULT_LAYER_SETTINGS }
}

async function pixels(
  engine: SharpImageEngine,
  steps: ReadonlyArray<EngineStep>,
  name: string,
): Promise<Buffer> {
  const output = path.join(directory, name)
  await engine.render({
    input: { kind: 'canvas', canvas: CANVAS },
    steps,
    target: { kind: EngineTargetKind.Intermediate },
    output,
  })
  return sharp(output).ensureAlpha().raw().toBuffer()
}

describe('SharpImageEngine with a painted layer', () => {
  it('gives the same picture from its checkpoints as from drawing every stroke, and keeps checkpoints as it goes', async () => {
    const store = new FileRenderStore(
      path.join(directory, 'cache'),
      Number.MAX_SAFE_INTEGER,
    )
    const kept = new SharpImageEngine(new FilePaintCheckpoints(store))
    const painting = strokes(CHECKPOINT_EVERY * 2 + 1)
    const steps = [paintedLayer(painting)]

    const replayed = await pixels(new SharpImageEngine(), steps, 'replayed.png')
    const first = await pixels(kept, steps, 'first.png')
    const resumed = await pixels(kept, steps, 'resumed.png')

    expect(first.equals(replayed)).toBe(true)
    expect(resumed.equals(replayed)).toBe(true)
    const last = painting[CHECKPOINT_EVERY * 2 - 1]
    expect(last).toBeDefined()
    if (last === undefined) return
    expect(
      await store.find(
        RenderKind.PaintCheckpoint,
        checkpointKey(last, { x: 1, y: 1 }, ''),
      ),
    ).toBeDefined()
  })

  it('gives the same erased image from its checkpoints as from drawing every stroke', async () => {
    const image = path.join(directory, 'image.png')
    await sharp({
      create: { width: 20, height: 16, channels: 4, background: '#22aa44' },
    })
      .png()
      .toFile(image)
    const store = new FileRenderStore(
      path.join(directory, 'cache'),
      Number.MAX_SAFE_INTEGER,
    )
    const kept = new SharpImageEngine(new FilePaintCheckpoints(store))
    const steps = [
      { ...paintedLayer(strokes(CHECKPOINT_EVERY + 2)), path: image },
    ]

    const replayed = await pixels(new SharpImageEngine(), steps, 'replayed.png')
    const first = await pixels(kept, steps, 'first.png')
    const resumed = await pixels(kept, steps, 'resumed.png')

    expect(first.equals(replayed)).toBe(true)
    expect(resumed.equals(replayed)).toBe(true)
  })

  it('draws a painted layer inside an embedded document layer', async () => {
    const painting = strokes(3)
    const inside: EngineStep = {
      kind: 'embedded-document',
      input: { kind: 'canvas', canvas: CANVAS },
      steps: [paintedLayer(painting)],
      ...DEFAULT_LAYER_SETTINGS,
    }

    const blank = await pixels(new SharpImageEngine(), [], 'blank.png')
    const nested = await pixels(new SharpImageEngine(), [inside], 'nested.png')

    expect(nested.equals(blank)).toBe(false)
  })
})
