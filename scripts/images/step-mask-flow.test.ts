// @vitest-environment node
import path from 'node:path'

import sharp from 'sharp'
import { describe, expect, it } from 'vitest'

import { cli, flow, makeImage, setUpFlowFolders } from './flow-test-kit.ts'

setUpFlowFolders()

interface Step {
  id: string
  kind: string
  mask?: unknown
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

/** A document with its image and a negate step after it, and the ids of both. */
async function negated(): Promise<{
  documentId: string
  layerId: string
  negateId: string
  plain: string
}> {
  const { source } = await cli<{ source: { id: string } }>(
    'source',
    'add',
    await makeImage('base.png'),
  )
  const { document } = await cli<Doc>('document', 'create', source.id)
  const plain = await exported(document.id)
  const added = await cli<Doc>(
    'document',
    'step',
    'add',
    document.id,
    '--op',
    'negate',
  )
  return {
    documentId: document.id,
    layerId: document.pipeline.steps[0]?.id ?? '',
    negateId: added.document.pipeline.steps.at(-1)?.id ?? '',
    plain,
  }
}

function set(
  documentId: string,
  stepId: string,
  ...flags: string[]
): Promise<Doc> {
  return cli<Doc>('document', 'step', 'set', documentId, stepId, ...flags)
}

describe("a step's own mask through the CLI (masks decisions 3, 5 and 7)", () => {
  it('changes the picture only where the mask shows, and undo takes it back', async () => {
    const { documentId, negateId, plain } = await negated()
    const whole = await exported(documentId)

    const { document } = await set(
      documentId,
      negateId,
      '--mask',
      JSON.stringify(LEFT_HALF),
    )
    const masked = await exported(documentId)

    expect(document.pipeline.steps.at(-1)?.mask).toEqual({
      density: 100,
      ...LEFT_HALF,
      enabled: true,
      pinned: false,
    })
    expect(await pixel(masked, 10, 10)).toEqual(await pixel(whole, 10, 10))
    expect(await pixel(masked, 50, 10)).toEqual(await pixel(plain, 50, 10))
    await cli('document', 'undo', documentId)
    expect(await pixel(await exported(documentId), 50, 10)).toEqual(
      await pixel(whole, 50, 10),
    )
  })

  it('switches the mask off and on, pins it, and deletes it, each as one change', async () => {
    const { documentId, layerId, negateId } = await negated()
    const whole = await exported(documentId)
    await set(documentId, negateId, '--mask', JSON.stringify(LEFT_HALF))

    await set(documentId, negateId, '--mask-enabled', 'off')
    expect(await pixel(await exported(documentId), 50, 10)).toEqual(
      await pixel(whole, 50, 10),
    )
    const on = await set(documentId, negateId, '--mask-enabled', 'on')
    expect(on.document.pipeline.steps.at(-1)?.mask).toMatchObject({
      enabled: true,
    })

    await set(documentId, layerId, '--mask', JSON.stringify(LEFT_HALF))
    const pinned = await set(documentId, layerId, '--mask-pinned', 'on')
    expect(pinned.document.pipeline.steps[0]?.mask).toMatchObject({
      pinned: true,
    })

    const gone = await set(documentId, negateId, '--no-mask')
    expect(gone.document.pipeline.steps.at(-1)).not.toHaveProperty('mask')
    expect(await pixel(await exported(documentId), 10, 10)).toEqual(
      await pixel(whole, 10, 10),
    )
  })

  it('refuses a switch on a step with no mask, and flags that do not go together', async () => {
    const { documentId, negateId } = await negated()

    await expect(
      set(documentId, negateId, '--mask-pinned', 'on'),
    ).rejects.toThrow(/has no mask/)
    await expect(
      set(
        documentId,
        negateId,
        '--no-mask',
        '--mask',
        JSON.stringify(LEFT_HALF),
      ),
    ).rejects.toThrow(/--no-mask/)
    await expect(
      set(
        documentId,
        negateId,
        '--mask',
        JSON.stringify(LEFT_HALF),
        '--options',
        '{}',
      ),
    ).rejects.toThrow(/--mask/)
  })
})
