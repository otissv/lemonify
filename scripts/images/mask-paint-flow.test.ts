// @vitest-environment node
import path from 'node:path'

import sharp from 'sharp'
import { describe, expect, it } from 'vitest'

import { cli, flow, makeImage, setUpFlowFolders } from './flow-test-kit.ts'

setUpFlowFolders()

interface Step {
  id: string
  mask?: { steps: Array<{ op: string }>; painting?: { count: number } }
}
type Doc = { document: { id: string; pipeline: { steps: Step[] } } }

const BLACK_LINE = {
  tool: 'paint',
  colour: '#000000',
  brush: { size: 10, hardness: 100, opacity: 100, flow: 100, spacing: 10 },
  points: [
    [0, 10, 1],
    [64, 10, 1],
  ],
}

async function alphaAt(file: string, x: number, y: number): Promise<number> {
  const { data, info } = await sharp(file)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  return data[(y * info.width + x) * info.channels + 3] ?? -1
}

async function maskLayerDocument(): Promise<{
  documentId: string
  maskId: string
}> {
  const { source } = await cli<{ source: { id: string } }>(
    'source',
    'add',
    await makeImage('base.png'),
  )
  const created = await cli<Doc>('document', 'create', source.id)
  const { document } = await cli<Doc>(
    'document',
    'step',
    'add',
    created.document.id,
    '--mask-layer',
  )
  return {
    documentId: document.id,
    maskId: document.pipeline.steps.at(-1)?.id ?? '',
  }
}

describe('painting a mask through the CLI (masks decisions 6 and 10)', () => {
  it('hides where black is painted, keeps each stroke as one change, and undo takes one back', async () => {
    const { documentId, maskId } = await maskLayerDocument()

    const { document } = await cli<Doc>(
      'document',
      'step',
      'paint-mask',
      documentId,
      maskId,
      '--strokes',
      JSON.stringify([
        BLACK_LINE,
        {
          ...BLACK_LINE,
          points: [
            [0, 30, 1],
            [64, 30, 1],
          ],
        },
      ]),
    )
    const out = path.join(flow.workDir, 'masked.png')
    await cli('export', documentId, '--out', out, '--format', 'png')

    expect(document.pipeline.steps.at(-1)?.mask).toMatchObject({
      steps: [{ op: 'invert' }, { op: 'painting' }],
      painting: { count: 2 },
    })
    expect(await alphaAt(out, 30, 10)).toBe(0)
    expect(await alphaAt(out, 30, 20)).toBe(255)
    await cli('document', 'undo', documentId)
    const shown = await cli<Doc>('document', 'show', documentId)
    expect(shown.document.pipeline.steps.at(-1)?.mask?.painting?.count).toBe(1)
  })

  it('refuses a colour that is not a grey, and a step with no mask', async () => {
    const { documentId, maskId } = await maskLayerDocument()
    const { document } = await cli<Doc>('document', 'show', documentId)
    const layerId = document.pipeline.steps[0]?.id ?? ''

    await expect(
      cli(
        'document',
        'step',
        'paint-mask',
        documentId,
        maskId,
        '--strokes',
        JSON.stringify({ ...BLACK_LINE, colour: '#ff0000' }),
      ),
    ).rejects.toThrow('A mask is painted in greys only.')
    await expect(
      cli(
        'document',
        'step',
        'paint-mask',
        documentId,
        layerId,
        '--strokes',
        JSON.stringify(BLACK_LINE),
      ),
    ).rejects.toThrow('That step has no mask to paint.')
  })
})
