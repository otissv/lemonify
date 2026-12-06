// @vitest-environment node
import path from 'node:path'

import sharp from 'sharp'
import { describe, expect, it } from 'vitest'

import { cli, flow, makeImage, setUpFlowFolders } from './flow-test-kit.ts'

setUpFlowFolders()

interface Step {
  id: string
  clipped?: boolean
}

type Doc = {
  document: { id: string; pipeline: { steps: Step[] } }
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

function set(
  documentId: string,
  stepId: string,
  ...flags: string[]
): Promise<Doc> {
  return cli<Doc>('document', 'step', 'set', documentId, stepId, ...flags)
}

/** A document of its image, a copy of it masked to the left half, and a negate; the ids of each. */
async function clippable(): Promise<{
  documentId: string
  imageId: string
  baseId: string
  negateId: string
}> {
  const { source } = await cli<{ source: { id: string } }>(
    'source',
    'add',
    await makeImage('base.png'),
  )
  const { document } = await cli<Doc>('document', 'create', source.id)
  const base = await cli<Doc>(
    'document',
    'step',
    'add',
    document.id,
    '--pixel-layer',
    '--source',
    source.id,
  )
  const baseId = base.document.pipeline.steps.at(-1)?.id ?? ''
  await set(document.id, baseId, '--mask', JSON.stringify(LEFT_HALF))
  const negate = await cli<Doc>(
    'document',
    'step',
    'add',
    document.id,
    '--op',
    'negate',
  )
  return {
    documentId: document.id,
    imageId: document.pipeline.steps[0]?.id ?? '',
    baseId,
    negateId: negate.document.pipeline.steps.at(-1)?.id ?? '',
  }
}

describe('clipping masks through the CLI (masks decision 14)', () => {
  it('shows a clipped step only where the step below has pixels, and undo takes it back', async () => {
    const { documentId, negateId } = await clippable()
    const whole = await exported(documentId)

    const { document } = await set(documentId, negateId, '--clipped', 'on')
    const clipped = await exported(documentId)

    expect(document.pipeline.steps.at(-1)?.clipped).toBe(true)
    expect(await pixel(clipped, 10, 10)).toEqual(await pixel(whole, 10, 10))
    expect(await pixel(clipped, 50, 10)).not.toEqual(await pixel(whole, 50, 10))
    await cli('document', 'undo', documentId)
    expect(await pixel(await exported(documentId), 50, 10)).toEqual(
      await pixel(whole, 50, 10),
    )
  })

  it('takes the clip away with off', async () => {
    const { documentId, negateId } = await clippable()
    await set(documentId, negateId, '--clipped', 'on')

    const { document } = await set(documentId, negateId, '--clipped', 'off')

    expect(document.pipeline.steps.at(-1)).not.toHaveProperty('clipped')
  })

  it('refuses to clip the lowest step, and --clipped with other settings', async () => {
    const { documentId, imageId, negateId } = await clippable()

    await expect(set(documentId, imageId, '--clipped', 'on')).rejects.toThrow(
      /no step below/,
    )
    await expect(
      set(documentId, negateId, '--clipped', 'on', '--options', '{}'),
    ).rejects.toThrow(/--clipped on its own/)
  })
})
