// @vitest-environment node
import path from 'node:path'

import sharp from 'sharp'
import { describe, expect, it } from 'vitest'

import { cli, flow, makeImage, setUpFlowFolders } from './flow-test-kit.ts'

setUpFlowFolders()

interface Step {
  id: string
  kind: string
  fill?: unknown
  opacity?: number
}

type Doc = {
  document: { id: string; revision: number; pipeline: { steps: Step[] } }
}

const LEFT_HALF = JSON.stringify({
  steps: [
    {
      op: 'shape',
      mode: 'add',
      shape: { kind: 'rectangle', from: [0, 0], to: [32, 48] },
    },
  ],
})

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

async function newDocument(): Promise<string> {
  const { source } = await cli<{ source: { id: string } }>(
    'source',
    'add',
    await makeImage('base.png'),
  )
  const { document } = await cli<Doc>('document', 'create', source.id)
  return document.id
}

function lastStep(doc: Doc): Step {
  const step = doc.document.pipeline.steps.at(-1)
  if (step === undefined) throw new Error('The document has no steps.')
  return step
}

describe('fill layers through the CLI (fill layers to-do)', () => {
  it('adds a colour layer that covers the canvas with its colour and opacity', async () => {
    const documentId = await newDocument()
    const added = await cli<Doc>(
      'document',
      'step',
      'add',
      documentId,
      '--colour-layer',
      '--settings',
      '{"colour":"#ff0000","opacity":100}',
    )

    expect(lastStep(added)).toMatchObject({
      kind: 'colour-layer',
      fill: { colour: '#ff0000' },
    })
    const out = await exported(documentId)
    expect(await pixel(out, 5, 5)).toEqual([255, 0, 0, 255])
    expect(await pixel(out, 60, 40)).toEqual([255, 0, 0, 255])
  })

  it('adds a gradient layer from its settings, and changes it as one change that undo takes back', async () => {
    const documentId = await newDocument()
    const added = await cli<Doc>(
      'document',
      'step',
      'add',
      documentId,
      '--gradient-layer',
      '--settings',
      JSON.stringify({
        type: 'linear',
        from: [0, 50],
        to: [100, 50],
        stops: [
          { colour: '#000000', at: 0 },
          { colour: '#ffffff', at: 100 },
        ],
      }),
    )
    const step = lastStep(added)
    const before = await exported(documentId)
    expect((await pixel(before, 1, 10))[0]).toBeLessThan(20)
    expect((await pixel(before, 62, 10))[0]).toBeGreaterThan(235)

    await cli(
      'document',
      'step',
      'set',
      documentId,
      step.id,
      '--settings',
      '{"from":[100,50],"to":[0,50]}',
    )
    const flipped = await exported(documentId)
    expect((await pixel(flipped, 1, 10))[0]).toBeGreaterThan(235)

    await cli('document', 'undo', documentId)
    const undone = await exported(documentId)
    expect((await pixel(undone, 1, 10))[0]).toBeLessThan(20)
  })

  it('is limited by its layer mask', async () => {
    const documentId = await newDocument()
    const added = await cli<Doc>(
      'document',
      'step',
      'add',
      documentId,
      '--colour-layer',
      '--settings',
      '{"colour":"#00ff00"}',
    )
    await cli(
      'document',
      'step',
      'set',
      documentId,
      lastStep(added).id,
      '--mask',
      LEFT_HALF,
    )

    const out = await exported(documentId)
    expect(await pixel(out, 10, 10)).toEqual([0, 255, 0, 255])
    expect(await pixel(out, 50, 10)).not.toEqual([0, 255, 0, 255])
  })

  it('refuses fill and placement settings given together to step set', async () => {
    const documentId = await newDocument()
    const added = await cli<Doc>(
      'document',
      'step',
      'add',
      documentId,
      '--colour-layer',
    )
    await expect(
      cli(
        'document',
        'step',
        'set',
        documentId,
        lastStep(added).id,
        '--settings',
        '{"colour":"#ff0000","opacity":50}',
      ),
    ).rejects.toThrow(/separate --settings/)
  })
})
