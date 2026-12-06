// @vitest-environment node
import { writeFileSync } from 'node:fs'
import path from 'node:path'

import sharp from 'sharp'
import { describe, expect, it } from 'vitest'

import { cli, flow, makeImage, setUpFlowFolders } from './flow-test-kit.ts'

setUpFlowFolders()

/** The shapes of the guide's example: a filled ellipse and a line across the top. */
const SHAPES = [
  {
    tool: 'fill',
    colour: '#3366cc',
    opacity: 100,
    shape: { kind: 'ellipse', centre: [32, 28], radii: [16, 10] },
  },
  {
    tool: 'paint',
    colour: '#000000',
    brush: { size: 4, hardness: 100, opacity: 100, flow: 100, spacing: 10 },
    shape: { kind: 'line', from: [4, 6], to: [60, 6] },
  },
]

type Sample = { sample: { colour: string | null } }

describe('the painting guide’s loop, as an agent runs it (agent painting section 5)', () => {
  it('finds where to paint, samples, paints shapes and looks at the detail in one command, checks, and undoes', async () => {
    const { source } = await cli<{ source: { id: string } }>(
      'source',
      'add',
      await makeImage('base.png'),
    )
    const { document } = await cli<{
      document: { id: string; pipeline: { steps: Array<{ id: string }> } }
    }>('document', 'create', source.id)
    const id = document.id
    const layer = document.pipeline.steps[0]?.id ?? ''

    const { coordinates } = await cli<{
      coordinates: { canvasCorners: Array<{ x: number; y: number }> }
    }>('document', 'step', 'coordinates', id, layer)
    expect(coordinates.canvasCorners).toEqual([
      { x: 0, y: 0 },
      { x: 64, y: 0 },
      { x: 64, y: 48 },
      { x: 0, y: 48 },
    ])
    const before = await cli<Sample>('document', 'sample', id, '--at', '32,28')
    expect(before.sample.colour).toBe('#dd3333')

    const shapes = path.join(flow.workDir, 'shapes.json')
    writeFileSync(shapes, JSON.stringify(SHAPES))
    const look = path.join(flow.workDir, 'look.png')
    const painted = await cli<{ preview: { path: string; grid: number } }>(
      'document',
      'step',
      'paint',
      id,
      layer,
      '--shape',
      `@${shapes}`,
      '--preview',
      look,
      '--preview-crop',
      '8,8,48,32',
      '--preview-scale',
      '2',
      '--preview-grid',
      '8',
    )
    expect(painted.preview.grid).toBe(8)
    expect(await sharp(look).metadata()).toMatchObject({
      width: 96,
      height: 64,
    })

    const centre = await cli<Sample>('document', 'sample', id, '--at', '32,28')
    const top = await cli<Sample>('document', 'sample', id, '--at', '30,6')
    expect(centre.sample.colour).toBe('#3366cc')
    expect(top.sample.colour).toBe('#000000')

    await cli('document', 'undo', id)
    await cli('document', 'undo', id)
    const undone = await cli<Sample>('document', 'sample', id, '--at', '32,28')
    expect(undone.sample.colour).toBe('#dd3333')
  })
})
