// @vitest-environment node
import path from 'node:path'

import sharp from 'sharp'
import { describe, expect, it } from 'vitest'

import { cli, flow, makeImage, setUpFlowFolders } from './flow-test-kit.ts'

setUpFlowFolders()

type Doc = {
  document: {
    id: string
    pipeline: {
      steps: Array<{ id: string; painting?: { head: string; count: number } }>
    }
  }
}

const GREEN_LINE = {
  tool: 'paint',
  colour: '#00ff00',
  brush: { size: 6, hardness: 100, opacity: 100, flow: 100, spacing: 10 },
  points: [
    [4, 10, 1],
    [60, 10, 1],
  ],
}

async function pixel(file: string, x: number, y: number): Promise<number[]> {
  const { data, info } = await sharp(file)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  const start = (y * info.width + x) * info.channels
  return [...data.subarray(start, start + info.channels)]
}

async function exported(documentId: string, name: string): Promise<string> {
  const out = path.join(flow.workDir, name)
  await cli('export', documentId, '--out', out, '--format', 'png')
  return out
}

async function paintedDocument(): Promise<{
  documentId: string
  layerId: string
}> {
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

describe('painting through the CLI', () => {
  it('paints strokes given as JSON, each one change, cut to the canvas, and undo takes back the last', async () => {
    const { documentId, layerId } = await paintedDocument()
    const eraseMiddle = {
      tool: 'eraser',
      brush: GREEN_LINE.brush,
      points: [
        [32, 4, 1],
        [32, 16, 1],
      ],
    }

    const painted = await cli<Doc>(
      'document',
      'step',
      'paint',
      documentId,
      layerId,
      '--strokes',
      JSON.stringify([GREEN_LINE, eraseMiddle]),
    )

    expect(painted.document.pipeline.steps[0]?.painting?.count).toBe(2)
    const both = await exported(documentId, 'both.png')
    expect(await pixel(both, 10, 10)).toEqual([0, 255, 0, 255])
    expect((await pixel(both, 32, 10))[3]).toBe(0)
    expect(await pixel(both, 32, 30)).toEqual([221, 51, 51, 255])

    await cli('document', 'undo', documentId)
    const one = await exported(documentId, 'one.png')
    expect(await pixel(one, 32, 10)).toEqual([0, 255, 0, 255])
  })

  it('smudges with a smudge stroke given as JSON, dragging the colour under its start', async () => {
    const { documentId, layerId } = await paintedDocument()
    const smudgeDown = {
      tool: 'smudge',
      strength: 90,
      brush: { size: 8, hardness: 50, spacing: 10 },
      points: [
        [30, 10, 1],
        [30, 30, 1],
      ],
    }

    const smudged = await cli<Doc>(
      'document',
      'step',
      'paint',
      documentId,
      layerId,
      '--strokes',
      JSON.stringify([GREEN_LINE, smudgeDown]),
    )

    expect(smudged.document.pipeline.steps[0]?.painting?.count).toBe(2)
    const out = await exported(documentId, 'smudged.png')
    const [red = 0, green = 0] = await pixel(out, 30, 15)
    expect(green).toBeGreaterThan(60)
    expect(red).toBeLessThan(221)
    expect(await pixel(out, 50, 40)).toEqual([221, 51, 51, 255])
  })

  it.each(['clone', 'heal'] as const)(
    'copies with a %s stroke given as JSON, from its offset, sampling as it says',
    async (tool) => {
      const { documentId, layerId } = await paintedDocument()
      const copyDown = {
        tool,
        brush: { size: 6, hardness: 100, opacity: 100, flow: 100, spacing: 10 },
        offset: [0, -20],
        sampling: tool === 'clone' ? 'before' : 'live',
        points: [
          [20, 30, 1],
          [40, 30, 1],
        ],
      }

      const copied = await cli<Doc>(
        'document',
        'step',
        'paint',
        documentId,
        layerId,
        '--strokes',
        JSON.stringify([GREEN_LINE, copyDown]),
      )

      expect(copied.document.pipeline.steps[0]?.painting?.count).toBe(2)
      const out = await exported(documentId, `${tool}.png`)
      const [red = 0, green = 0] = await pixel(out, 30, 30)
      expect(green).toBeGreaterThan(150)
      expect(red).toBeLessThan(120)
      expect(await pixel(out, 50, 40)).toEqual([221, 51, 51, 255])
    },
  )

  it('clears the painting, giving back the image as it was, as one change', async () => {
    const { documentId, layerId } = await paintedDocument()
    await cli(
      'document',
      'step',
      'paint',
      documentId,
      layerId,
      '--strokes',
      JSON.stringify(GREEN_LINE),
    )

    const cleared = await cli<Doc>(
      'document',
      'step',
      'clear-painting',
      documentId,
      layerId,
    )

    expect(cleared.document.pipeline.steps[0]).not.toHaveProperty('painting')
    expect(
      await pixel(await exported(documentId, 'clear.png'), 10, 10),
    ).toEqual([221, 51, 51, 255])
    const undone = await cli<Doc>('document', 'undo', documentId)
    expect(undone.document.pipeline.steps[0]?.painting?.count).toBe(1)
  })

  it('names the field of a stroke that is not valid, and paints none of the strokes', async () => {
    const { documentId, layerId } = await paintedDocument()
    const bad = { ...GREEN_LINE, brush: { ...GREEN_LINE.brush, size: 0 } }

    await expect(
      cli(
        'document',
        'step',
        'paint',
        documentId,
        layerId,
        '--strokes',
        JSON.stringify([GREEN_LINE, bad]),
      ),
    ).rejects.toThrow(/strokes\.1\.brush\.size/)
    const shown = await cli<Doc>('document', 'show', documentId)
    expect(shown.document.pipeline.steps[0]).not.toHaveProperty('painting')
  })

  it('refuses to paint a step that is not a pixel layer', async () => {
    const { documentId } = await paintedDocument()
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
      cli(
        'document',
        'step',
        'paint',
        documentId,
        blurId,
        '--strokes',
        JSON.stringify(GREEN_LINE),
      ),
    ).rejects.toThrow('Painting is on the pixel layers only.')
  })

  it('paints the outline of a shape given with --shape, as the stroke of its points would be', async () => {
    const { documentId, layerId } = await paintedDocument()
    const shape = { kind: 'line', from: [4, 10], to: [60, 10] }

    await cli(
      'document',
      'step',
      'paint',
      documentId,
      layerId,
      '--shape',
      JSON.stringify({
        tool: 'paint',
        colour: '#00ff00',
        brush: GREEN_LINE.brush,
        shape,
      }),
    )
    const byShape = await exported(documentId, 'by-shape.png')
    await cli('document', 'undo', documentId)
    await cli(
      'document',
      'step',
      'paint',
      documentId,
      layerId,
      '--strokes',
      JSON.stringify(GREEN_LINE),
    )
    const byPoints = await exported(documentId, 'by-points.png')

    for (const [x, y] of [
      [10, 10],
      [32, 10],
      [32, 30],
    ]) {
      expect(await pixel(byShape, x, y)).toEqual(await pixel(byPoints, x, y))
    }
  })

  it('fills a closed shape given with --shape as one change, which undo takes back', async () => {
    const { documentId, layerId } = await paintedDocument()

    const filled = await cli<Doc>(
      'document',
      'step',
      'paint',
      documentId,
      layerId,
      '--shape',
      JSON.stringify([
        {
          tool: 'fill',
          colour: '#0000ff',
          opacity: 100,
          shape: { kind: 'rectangle', from: [10, 10], to: [30, 30] },
        },
        {
          tool: 'fill',
          colour: '#00ff00',
          opacity: 100,
          shape: { kind: 'ellipse', centre: [48, 24], radii: [6, 6] },
        },
      ]),
    )

    expect(filled.document.pipeline.steps[0]?.painting?.count).toBe(2)
    const out = await exported(documentId, 'filled.png')
    expect(await pixel(out, 20, 20)).toEqual([0, 0, 255, 255])
    expect(await pixel(out, 48, 24)).toEqual([0, 255, 0, 255])
    expect(await pixel(out, 5, 5)).toEqual([221, 51, 51, 255])
    await cli('document', 'undo', documentId)
    expect(
      await pixel(await exported(documentId, 'one-fill.png'), 48, 24),
    ).toEqual([221, 51, 51, 255])
  })

  it('blends a gradient over the layer as one change, which undo takes back', async () => {
    const { documentId, layerId } = await paintedDocument()

    const blended = await cli<Doc>(
      'document',
      'step',
      'paint',
      documentId,
      layerId,
      '--strokes',
      JSON.stringify({
        tool: 'gradient',
        type: 'linear',
        from: [0, 0],
        to: [64, 0],
        stops: [
          { colour: '#000000', at: 0 },
          { colour: '#ffffff', at: 100 },
        ],
        opacity: 100,
      }),
    )

    expect(blended.document.pipeline.steps[0]?.painting?.count).toBe(1)
    const out = await exported(documentId, 'gradient.png')
    expect(await pixel(out, 0, 20)).toEqual([2, 2, 2, 255])
    expect(await pixel(out, 63, 20)).toEqual([253, 253, 253, 255])
    await cli('document', 'undo', documentId)
    expect(
      await pixel(await exported(documentId, 'no-gradient.png'), 0, 20),
    ).toEqual([221, 51, 51, 255])
  })

  it("fills the area of similar colour around a point, found from the layer's own pixels, as one change", async () => {
    const { documentId, layerId } = await paintedDocument()
    await cli(
      'document',
      'step',
      'paint',
      documentId,
      layerId,
      '--shape',
      JSON.stringify({
        tool: 'fill',
        colour: '#0000ff',
        opacity: 100,
        shape: { kind: 'rectangle', from: [10, 10], to: [30, 30] },
      }),
    )

    const filled = await cli<Doc>(
      'document',
      'step',
      'paint',
      documentId,
      layerId,
      '--strokes',
      JSON.stringify({
        tool: 'bucket',
        colour: '#00ff00',
        opacity: 100,
        at: [20, 20],
        tolerance: 0,
        contiguous: true,
      }),
    )

    expect(filled.document.pipeline.steps[0]?.painting?.count).toBe(2)
    const out = await exported(documentId, 'bucket.png')
    expect(await pixel(out, 20, 20)).toEqual([0, 255, 0, 255])
    expect(await pixel(out, 10, 10)).toEqual([0, 255, 0, 255])
    expect(await pixel(out, 5, 5)).toEqual([221, 51, 51, 255])
    await cli('document', 'undo', documentId)
    expect(
      await pixel(await exported(documentId, 'no-bucket.png'), 20, 20),
    ).toEqual([0, 0, 255, 255])
  })

  it('refuses a bucket used off the canvas, or given its own area, and paints nothing', async () => {
    const { documentId, layerId } = await paintedDocument()
    const bucket = {
      tool: 'bucket',
      colour: '#00ff00',
      opacity: 100,
      at: [500, 20],
      tolerance: 0,
      contiguous: true,
    }

    await expect(
      cli(
        'document',
        'step',
        'paint',
        documentId,
        layerId,
        '--strokes',
        JSON.stringify(bucket),
      ),
    ).rejects.toThrow('The paint bucket was used off the canvas.')
    await expect(
      cli(
        'document',
        'step',
        'paint',
        documentId,
        layerId,
        '--strokes',
        JSON.stringify({
          ...bucket,
          at: [5, 5],
          area: { top: 0, rows: [[0, 1]] },
        }),
      ),
    ).rejects.toThrow(/area/)
    const shown = await cli<Doc>('document', 'show', documentId)
    expect(shown.document.pipeline.steps[0]?.painting).toBeUndefined()
  })

  it('cuts a shape past the canvas edge off, as any stroke is', async () => {
    const { documentId, layerId } = await paintedDocument()

    await cli(
      'document',
      'step',
      'paint',
      documentId,
      layerId,
      '--shape',
      JSON.stringify({
        tool: 'fill',
        colour: '#0000ff',
        opacity: 100,
        shape: { kind: 'rectangle', from: [50, 30], to: [200, 200] },
      }),
    )
    await cli(
      'document',
      'step',
      'set',
      documentId,
      layerId,
      '--settings',
      JSON.stringify({ x: -20 }),
    )

    const out = await exported(documentId, 'cut.png')
    expect(await pixel(out, 40, 40)).toEqual([0, 0, 255, 255])
    expect((await pixel(out, 50, 40))[3]).toBe(0)
  })

  it('refuses to fill a shape that is not closed, naming the field, and paints nothing', async () => {
    const { documentId, layerId } = await paintedDocument()

    await expect(
      cli(
        'document',
        'step',
        'paint',
        documentId,
        layerId,
        '--shape',
        JSON.stringify({
          tool: 'fill',
          colour: '#0000ff',
          opacity: 100,
          shape: { kind: 'line', from: [0, 0], to: [9, 9] },
        }),
      ),
    ).rejects.toThrow(
      /shape: Only a rectangle, an ellipse or a closed polyline can be filled\./,
    )
    const shown = await cli<Doc>('document', 'show', documentId)
    expect(shown.document.pipeline.steps[0]).not.toHaveProperty('painting')
  })

  it('takes strokes or shapes, not both and not neither', async () => {
    const { documentId, layerId } = await paintedDocument()
    const shape = {
      tool: 'fill',
      colour: '#0000ff',
      opacity: 100,
      shape: { kind: 'rectangle', from: [0, 0], to: [9, 9] },
    }

    await expect(
      cli(
        'document',
        'step',
        'paint',
        documentId,
        layerId,
        '--strokes',
        JSON.stringify(GREEN_LINE),
        '--shape',
        JSON.stringify(shape),
      ),
    ).rejects.toThrow('Give --strokes or --shape, not both.')
    await expect(
      cli('document', 'step', 'paint', documentId, layerId),
    ).rejects.toThrow('Give --strokes or --shape.')
  })

  it('paints a fill given as a stroke with --strokes', async () => {
    const { documentId, layerId } = await paintedDocument()

    await cli(
      'document',
      'step',
      'paint',
      documentId,
      layerId,
      '--strokes',
      JSON.stringify({
        tool: 'fill',
        colour: '#0000ff',
        opacity: 100,
        outline: [
          [10, 10],
          [30, 10],
          [20, 30],
        ],
      }),
    )

    expect(await pixel(await exported(documentId, 'tri.png'), 20, 15)).toEqual([
      0, 0, 255, 255,
    ])
  })
})
