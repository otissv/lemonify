// @vitest-environment node
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { stepLutIds } from '@/features/luts/lut-ids'
import { createLutStep } from '@/features/luts/lut-step'
import { createWorkflow } from '@/features/workflows/workflow'
import { pipelineOf } from '@/test/pipelines'

import { createTestApp } from '../testing/test-app'
import type { TestApp } from '../testing/test-app'

let t: TestApp
let folder: string

beforeEach(async () => {
  t = await createTestApp()
  folder = await mkdtemp(path.join(tmpdir(), 'standard-lut-flow-'))
})

afterEach(async () => {
  await t.close()
  await rm(folder, { recursive: true, force: true })
})

async function firstStandard() {
  const { items } = await t.app.luts.standard({ limit: 1 })
  const [lut] = items
  if (lut === undefined) throw new Error('No standard LUT.')
  return lut
}

describe('standard LUTs on the composed app', () => {
  it('ship with the database, and their files are unpacked when read', async () => {
    const lut = await firstStandard()

    expect((await t.app.luts.standard()).total).toBe(842)
    expect(await t.app.luts.load(t.bob, lut.id)).toMatchObject({
      dimension: 3,
      size: 17,
    })
  })

  it('can be used by any User in a document and a workflow', async () => {
    const lut = await firstStandard()
    const source = await t.uploadImage(t.bob)
    const step = createLutStep(lut.id)
    const document = await t.app.documents.createFromPipeline(
      t.bob,
      'Graded',
      pipelineOf(step),
    )
    const { pipeline, inputs, output, canvasSize } = createWorkflow('Grade')
    const workflow = await t.app.workflows.create(t.bob, 'Grade', {
      pipeline: {
        ...pipeline,
        steps: [...pipeline.steps, createLutStep(lut.id)],
      },
      inputs,
      output,
      canvasSize,
    })

    expect(source.ownerId).toBe('bob')
    expect(stepLutIds(document.pipeline.steps)).toEqual([lut.id])
    expect(await t.app.luts.usage(t.bob, lut.id)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: document.id }),
        expect.objectContaining({ id: workflow.id }),
      ]),
    )
    expect(await t.app.luts.usage(t.ann, lut.id)).toEqual([])
  })

  it('stay the same standard LUT through a document file', async () => {
    const lut = await firstStandard()
    const document = await t.app.documents.createFromPipeline(
      t.ann,
      'Graded',
      pipelineOf(createLutStep(lut.id)),
    )
    const file = path.join(folder, 'graded.lemon')

    await t.app.bundles.exportDocument(t.ann, document.id, file)
    const imported = await t.app.bundles.importDocument(t.bob, file)

    expect(stepLutIds(imported.document.pipeline.steps)).toEqual([lut.id])
    expect((await t.app.luts.list(t.bob)).total).toBe(0)
  })
})
