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

  it('refuses to paint a step that is not an image layer', async () => {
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
    ).rejects.toThrow('Painting is on the image layers only.')
  })
})
