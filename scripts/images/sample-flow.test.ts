// @vitest-environment node
import path from 'node:path'

import sharp from 'sharp'
import { describe, expect, it } from 'vitest'

import { cli, flow, makeImage, setUpFlowFolders } from './flow-test-kit.ts'

setUpFlowFolders()

type Doc = {
  document: { id: string; pipeline: { steps: Array<{ id: string }> } }
}

type Sample = {
  sample: {
    at: { x: number; y: number }
    canvas: { width: number; height: number }
    colour: string | null
    pending: string[]
    problems: Array<{ stepId: string; message: string }>
  }
}

async function newDocument(): Promise<{ documentId: string; layerId: string }> {
  const { source } = await cli<{ source: { id: string } }>(
    'source',
    'add',
    await makeImage('base.png'),
  )
  const { document } = await cli<Doc>('document', 'create', source.id)
  return {
    documentId: document.id,
    layerId: document.pipeline.steps[0]?.id ?? '',
  }
}

function sample(documentId: string, at: string): Promise<Sample> {
  return cli<Sample>('document', 'sample', documentId, '--at', at)
}

function hex(channels: number[]): string {
  const [r = 0, g = 0, b = 0] = channels
  return `#${[r, g, b].map((value) => value.toString(16).padStart(2, '0')).join('')}`
}

describe('sampling a colour through the CLI (agent painting section 3)', () => {
  it('gives the colour shown at a canvas point, with the point and the canvas size', async () => {
    const { documentId } = await newDocument()

    const { sample: taken } = await sample(documentId, '10,20')

    expect(taken).toEqual({
      at: { x: 10, y: 20 },
      canvas: { width: 64, height: 48 },
      colour: '#dd3333',
      pending: [],
      problems: [],
    })
  })

  it('gives the colour painted there, the same as the pixel the preview shows at that point, as the eyedropper reads it', async () => {
    const { documentId, layerId } = await newDocument()
    await cli(
      'document',
      'step',
      'paint',
      documentId,
      layerId,
      '--strokes',
      JSON.stringify({
        tool: 'fill',
        colour: '#0080ff',
        opacity: 100,
        outline: [
          [0, 0],
          [32, 0],
          [32, 48],
          [0, 48],
        ],
      }),
    )
    const out = path.join(flow.workDir, 'shown.png')
    await cli('document', 'preview', documentId, '--out', out)

    const inside = await sample(documentId, '12.7,30.2')
    const outside = await sample(documentId, '50,30')

    const { data, info } = await sharp(out)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true })
    const x = Math.floor((12.7 / 64) * info.width)
    const y = Math.floor((30.2 / 48) * info.height)
    const start = (y * info.width + x) * info.channels
    expect(inside.sample.colour).toBe('#0080ff')
    expect(inside.sample.colour).toBe(hex([...data.subarray(start, start + 3)]))
    expect(outside.sample.colour).toBe('#dd3333')
  })

  it('gives no colour where the picture is transparent, as the eyedropper picks none', async () => {
    const { documentId, layerId } = await newDocument()
    await cli(
      'document',
      'step',
      'paint',
      documentId,
      layerId,
      '--strokes',
      JSON.stringify({
        tool: 'eraser',
        brush: {
          size: 20,
          hardness: 100,
          opacity: 100,
          flow: 100,
          spacing: 10,
        },
        points: [
          [32, 4, 1],
          [32, 44, 1],
        ],
      }),
    )

    const { sample: taken } = await sample(documentId, '32,24')

    expect(taken.colour).toBeNull()
  })

  it('refuses a point off the canvas, naming the canvas size, and a point that is not two numbers', async () => {
    const { documentId } = await newDocument()

    await expect(sample(documentId, '64,10')).rejects.toThrow(
      'The point 64,10 is outside the canvas, which is 64 × 48 pixels: x goes from 0 up to 64 and y from 0 up to 48.',
    )
    await expect(sample(documentId, '10')).rejects.toThrow(
      'Give two numbers: x,y, in canvas pixels.',
    )
    await expect(sample(documentId, 'a,b')).rejects.toThrow(
      'Give two numbers: x,y, in canvas pixels.',
    )
  })

  it('changes nothing in the document', async () => {
    const { documentId } = await newDocument()
    const before = await cli<{ document: { revision: number } }>(
      'document',
      'show',
      documentId,
    )

    await sample(documentId, '1,1')

    const after = await cli<{ document: { revision: number } }>(
      'document',
      'show',
      documentId,
    )
    expect(after.document.revision).toBe(before.document.revision)
  })
})
