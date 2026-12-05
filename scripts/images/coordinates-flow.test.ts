// @vitest-environment node
import path from 'node:path'

import sharp from 'sharp'
import { describe, expect, it } from 'vitest'

import {
  canvasToLayer,
  layerCoordinates,
  layerFrame,
} from '../../src/features/painting/layer-space.ts'
import type { LayerCoordinates } from '../../src/features/painting/layer-space.ts'
import { DEFAULT_LAYER_SETTINGS } from '../../src/features/pipeline/layer.ts'
import { cli, flow, makeImage, setUpFlowFolders } from './flow-test-kit.ts'

setUpFlowFolders()

type Doc = {
  document: { id: string; pipeline: { steps: Array<{ id: string }> } }
}

const CANVAS = { width: 64, height: 48 }
const PLACED = { scale: 50, rotation: 90, x: 5, y: 3 }

async function placedLayer(): Promise<{ documentId: string; layerId: string }> {
  const { source } = await cli<{ source: { id: string } }>(
    'source',
    'add',
    await makeImage('base.png', CANVAS),
  )
  const { document } = await cli<Doc>('document', 'create', source.id)
  const layerId = document.pipeline.steps[0]?.id ?? ''
  await cli(
    'document',
    'step',
    'set',
    document.id,
    layerId,
    '--settings',
    JSON.stringify(PLACED),
  )
  return { documentId: document.id, layerId }
}

async function pixel(file: string, x: number, y: number): Promise<number[]> {
  const { data, info } = await sharp(file)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  const start = (y * info.width + x) * info.channels
  return [...data.subarray(start, start + info.channels)]
}

describe('layer coordinates through the CLI (agent painting section 1)', () => {
  it("prints the canvas size, the layer's placement and both sets of corners, as the core works them out", async () => {
    const { documentId, layerId } = await placedLayer()

    const { coordinates } = await cli<{ coordinates: LayerCoordinates }>(
      'document',
      'step',
      'coordinates',
      documentId,
      layerId,
    )

    const settings = { ...DEFAULT_LAYER_SETTINGS, ...PLACED }
    expect(coordinates).toEqual(layerCoordinates(CANVAS, CANVAS, settings))
    expect(coordinates.canvas).toEqual(CANVAS)
    expect(coordinates.placement).toMatchObject(PLACED)
  })

  it('a canvas point converted to layer coordinates and painted lands on that canvas point', async () => {
    const { documentId, layerId } = await placedLayer()
    const settings = { ...DEFAULT_LAYER_SETTINGS, ...PLACED }
    const target = { x: 36, y: 20 }
    const at = canvasToLayer(target, layerFrame(CANVAS, CANVAS, settings))

    await cli(
      'document',
      'step',
      'paint',
      documentId,
      layerId,
      '--strokes',
      JSON.stringify({
        tool: 'paint',
        colour: '#00ff00',
        brush: { size: 6, hardness: 100, opacity: 100, flow: 100, spacing: 10 },
        points: [
          [at.x - 1, at.y, 1],
          [at.x + 1, at.y, 1],
        ],
      }),
    )

    const out = path.join(flow.workDir, 'placed.png')
    await cli('export', documentId, '--out', out, '--format', 'png')
    expect(await pixel(out, target.x, target.y)).toEqual([0, 255, 0, 255])
  })

  it('refuses a step that is not an image layer', async () => {
    const { documentId } = await placedLayer()
    const added = await cli<Doc>(
      'document',
      'step',
      'add',
      documentId,
      '--op',
      'blur',
      '--options',
      '{"sigma":1}',
    )
    const blurId = added.document.pipeline.steps[1]?.id ?? ''

    await expect(
      cli('document', 'step', 'coordinates', documentId, blurId),
    ).rejects.toThrow('Painting is on the image layers only.')
  })

  it('refuses a step that is not in the pipeline', async () => {
    const { documentId } = await placedLayer()

    await expect(
      cli('document', 'step', 'coordinates', documentId, 'missing'),
    ).rejects.toThrow('That step is not in the pipeline.')
  })
})
