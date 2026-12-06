// @vitest-environment node
import path from 'node:path'

import sharp from 'sharp'
import { describe, expect, it } from 'vitest'

import { cli, flow, makeImage, setUpFlowFolders } from './flow-test-kit.ts'

setUpFlowFolders()

interface Step {
  id: string
  kind: string
  name?: string
  enabled: boolean
  mask?: unknown
  steps?: Step[]
}

type Doc = {
  document: { id: string; revision: number; pipeline: { steps: Step[] } }
}

const LEFT_HALF = {
  steps: [
    {
      op: 'shape',
      mode: 'add',
      shape: { kind: 'rectangle', from: [0, 0], to: [32, 48] },
    },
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

async function exported(documentId: string): Promise<string> {
  const out = path.join(flow.workDir, `${crypto.randomUUID()}.png`)
  await cli('export', documentId, '--out', out, '--format', 'png')
  return out
}

async function layerDocument(): Promise<string> {
  const { source } = await cli<{ source: { id: string } }>(
    'source',
    'add',
    await makeImage('base.png'),
  )
  const { document } = await cli<Doc>('document', 'create', source.id)
  return document.id
}

async function addMask(documentId: string, ...more: string[]): Promise<Doc> {
  return cli<Doc>(
    'document',
    'step',
    'add',
    documentId,
    '--mask-layer',
    '--mask',
    JSON.stringify(LEFT_HALF),
    ...more,
  )
}

describe('mask layers through the CLI (masks section 2)', () => {
  it('adds a mask layer that makes the picture below it transparent where its mask is black', async () => {
    const documentId = await layerDocument()

    const { document } = await addMask(documentId)
    const out = await exported(documentId)

    expect(document.pipeline.steps.at(-1)).toMatchObject({
      kind: 'mask-layer',
      mask: { density: 100, ...LEFT_HALF },
    })
    expect((await pixel(out, 10, 10))[3]).toBe(255)
    expect((await pixel(out, 50, 10))[3]).toBe(0)
  })

  it('shows everything by default, and sets the mask as one change that undo takes back', async () => {
    const documentId = await layerDocument()
    const { document } = await cli<Doc>(
      'document',
      'step',
      'add',
      documentId,
      '--mask-layer',
    )
    const step = document.pipeline.steps.at(-1)
    expect((await pixel(await exported(documentId), 50, 10))[3]).toBe(255)

    await cli(
      'document',
      'step',
      'set',
      documentId,
      step?.id ?? '',
      '--mask',
      JSON.stringify(LEFT_HALF),
    )
    expect((await pixel(await exported(documentId), 50, 10))[3]).toBe(0)

    await cli('document', 'undo', documentId)
    expect((await pixel(await exported(documentId), 50, 10))[3]).toBe(255)
  })

  it('changes nothing switched off, and is renamed, moved and removed like any step', async () => {
    const documentId = await layerDocument()
    const { document } = await addMask(documentId)
    const id = document.pipeline.steps.at(-1)?.id ?? ''

    await cli('document', 'step', 'disable', documentId, id)
    expect((await pixel(await exported(documentId), 50, 10))[3]).toBe(255)
    await cli('document', 'step', 'enable', documentId, id)
    await cli('document', 'step', 'rename', documentId, id, 'Left only')
    const moved = await cli<Doc>(
      'document',
      'step',
      'move',
      documentId,
      id,
      '0',
    )
    expect(moved.document.pipeline.steps[0]).toMatchObject({
      id,
      name: 'Left only',
    })
    expect((await pixel(await exported(documentId), 50, 10))[3]).toBe(255)
    const removed = await cli<Doc>('document', 'step', 'remove', documentId, id)
    expect(removed.document.pipeline.steps.some((step) => step.id === id)).toBe(
      false,
    )
  })

  it('masks the same picture in a group as with the group taken apart, and only its own picture in an embedded document layer', async () => {
    const documentId = await layerDocument()
    const { document } = await addMask(documentId)
    const [layer, mask] = document.pipeline.steps
    const loose = await exported(documentId)

    await cli(
      'document',
      'step',
      'group',
      documentId,
      `${layer?.id},${mask?.id}`,
    )
    const grouped = await exported(documentId)
    expect(await pixel(grouped, 50, 10)).toEqual(await pixel(loose, 50, 10))
    expect(await pixel(grouped, 10, 10)).toEqual(await pixel(loose, 10, 10))

    const shown = await cli<Doc>('document', 'show', documentId)
    const group = shown.document.pipeline.steps[0]
    await cli(
      'document',
      'step',
      'set',
      documentId,
      group?.id ?? '',
      '--embedded-document',
      'on',
    )
    await cli(
      'document',
      'step',
      'add',
      documentId,
      '--pixel-layer',
      '--source',
      (
        await cli<{ source: { id: string } }>(
          'source',
          'add',
          await makeImage('under.png'),
        )
      ).source.id,
      '--index',
      '0',
    )
    const embedded = await exported(documentId)
    expect((await pixel(embedded, 50, 10))[3]).toBe(255)
  })

  it('refuses a bad mask naming the field, and --mask without a mask layer, changing nothing', async () => {
    const documentId = await layerDocument()

    await expect(
      cli(
        'document',
        'step',
        'add',
        documentId,
        '--mask-layer',
        '--mask',
        JSON.stringify({ steps: [], density: 300 }),
      ),
    ).rejects.toThrow('density')
    await expect(
      cli(
        'document',
        'step',
        'add',
        documentId,
        '--pixel-layer',
        '--mask',
        JSON.stringify(LEFT_HALF),
      ),
    ).rejects.toThrow('--mask goes with --mask-layer')
    const { document } = await cli<Doc>('document', 'show', documentId)
    expect(document.pipeline.steps).toHaveLength(1)
  })
})
