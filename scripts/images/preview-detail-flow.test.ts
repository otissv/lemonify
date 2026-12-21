// @vitest-environment node
import path from 'node:path'

import sharp from 'sharp'
import { describe, expect, it } from 'vitest'

import { cli, flow, makeImage, setUpFlowFolders } from './flow-test-kit.ts'

setUpFlowFolders()

type Doc = {
  document: {
    id: string
    revision: number
    pipeline: { steps: Array<{ id: string }> }
  }
}

const GREEN_LEFT = {
  tool: 'fill',
  colour: '#00ff00',
  opacity: 100,
  outline: [
    [0, 0],
    [24, 0],
    [24, 48],
    [0, 48],
  ],
}

type Raw = { data: Buffer; width: number; height: number }

async function raw(file: string): Promise<Raw> {
  const { data, info } = await sharp(file)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  return { data, width: info.width, height: info.height }
}

function pixel({ data, width }: Raw, x: number, y: number): number[] {
  const start = (y * width + x) * 4
  return [...data.subarray(start, start + 4)]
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
  const layerId = document.pipeline.steps[0]?.id ?? ''
  await cli(
    'document',
    'step',
    'paint',
    document.id,
    layerId,
    '--strokes',
    JSON.stringify(GREEN_LEFT),
  )
  return { documentId: document.id, layerId }
}

function out(name: string): string {
  return path.join(flow.workDir, name)
}

describe('looking at details of the preview (agent painting section 4)', () => {
  it('crops the preview to the same area of the full picture, pixel for pixel', async () => {
    const { documentId } = await paintedDocument()
    await cli('document', 'preview', documentId, '--out', out('full.png'))

    const { preview } = await cli<{
      preview: { crop: unknown; scale: number; grid: number | null }
    }>(
      'document',
      'preview',
      documentId,
      '--out',
      out('crop.png'),
      '--crop',
      '16,8,24,16',
    )

    expect(preview).toMatchObject({
      crop: { x: 16, y: 8, width: 24, height: 16 },
      scale: 1,
      grid: null,
    })
    const full = await raw(out('full.png'))
    const crop = await raw(out('crop.png'))
    expect([crop.width, crop.height]).toEqual([24, 16])
    for (let y = 0; y < 16; y += 1) {
      for (let x = 0; x < 24; x += 1) {
        expect(pixel(crop, x, y)).toEqual(pixel(full, 16 + x, 8 + y))
      }
    }
  })

  it('scales it up with each pixel kept sharp, so a detail can be seen', async () => {
    const { documentId } = await paintedDocument()
    await cli('document', 'preview', documentId, '--out', out('full.png'))

    await cli(
      'document',
      'preview',
      documentId,
      '--out',
      out('zoom.png'),
      '--crop',
      '20,20,8,4',
      '--scale',
      '4',
    )

    const full = await raw(out('full.png'))
    const zoom = await raw(out('zoom.png'))
    expect([zoom.width, zoom.height]).toEqual([32, 16])
    for (let y = 0; y < 16; y += 1) {
      for (let x = 0; x < 32; x += 1) {
        expect(pixel(zoom, x, y)).toEqual(
          pixel(full, 20 + Math.floor(x / 4), 20 + Math.floor(y / 4)),
        )
      }
    }
  })

  it('draws a grid on the preview file only, never on the document', async () => {
    const { documentId } = await paintedDocument()
    const before = await cli<Doc>('document', 'show', documentId)
    await cli('document', 'preview', documentId, '--out', out('plain.png'))

    const { preview } = await cli<{ preview: { grid: number } }>(
      'document',
      'preview',
      documentId,
      '--out',
      out('grid.png'),
      '--scale',
      '4',
      '--grid',
      '8',
    )

    expect(preview.grid).toBe(8)
    const plain = await raw(out('plain.png'))
    const grid = await raw(out('grid.png'))
    expect(pixel(grid, 64, 100)).not.toEqual(pixel(plain, 16, 25))
    expect(pixel(grid, 66 + 4, 102 + 4)).toEqual(pixel(plain, 17, 26))
    await cli('document', 'preview', documentId, '--out', out('after.png'))
    expect((await raw(out('after.png'))).data.equals(plain.data)).toBe(true)
    const after = await cli<Doc>('document', 'show', documentId)
    expect(after.document.revision).toBe(before.document.revision)
  })

  it('looks at a detail of the picture an edit leaves, in the same command', async () => {
    const { documentId, layerId } = await paintedDocument()

    const painted = await cli<{
      preview: { path: string; crop: unknown; scale: number; grid: number }
    }>(
      'document',
      'step',
      'paint',
      documentId,
      layerId,
      '--strokes',
      JSON.stringify({ ...GREEN_LEFT, colour: '#0000ff' }),
      '--preview',
      out('edit.png'),
      '--preview-crop',
      '0,0,32,24',
      '--preview-scale',
      '2',
      '--preview-grid',
      '8',
    )

    expect(painted.preview).toMatchObject({
      crop: { x: 0, y: 0, width: 32, height: 24 },
      scale: 2,
      grid: 8,
    })
    const edit = await raw(out('edit.png'))
    expect([edit.width, edit.height]).toEqual([64, 48])
    expect(pixel(edit, 20, 30)).toEqual([0, 0, 255, 255])
  })

  it('refuses a crop past the picture, detail without a preview, and two ways of saying the same thing', async () => {
    const { documentId, layerId } = await paintedDocument()

    await expect(
      cli(
        'document',
        'preview',
        documentId,
        '--out',
        out('x.png'),
        '--crop',
        '60,0,10,10',
      ),
    ).rejects.toThrow(
      'The crop 60,0,10,10 reaches past the picture, which is 64 × 48 pixels.',
    )
    await expect(
      cli(
        'document',
        'step',
        'paint',
        documentId,
        layerId,
        '--strokes',
        JSON.stringify(GREEN_LEFT),
        '--preview-grid',
        '8',
      ),
    ).rejects.toThrow(
      '--preview-crop, --preview-scale and --preview-grid go with --preview.',
    )
    await expect(
      cli(
        'document',
        'preview',
        documentId,
        '--out',
        out('x.png'),
        '--crop',
        '0,0,8,8',
        '--region',
        '0,0,0.5,0.5',
      ),
    ).rejects.toThrow('Give --crop or --region, not both.')
    await expect(
      cli(
        'document',
        'preview',
        documentId,
        '--out',
        out('x.png'),
        '--scale',
        '2',
        '--width',
        '10',
      ),
    ).rejects.toThrow('Give --scale or --width, not both.')
  })
})
