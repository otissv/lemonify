import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { ExportFormat } from '@/features/export/export-settings'
import type { Stroke } from '@/features/painting/stroke'
import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import type { PixelLayerStep } from '@/features/pipeline/layer-kinds'

import { JobKind, isTerminal } from '../jobs/job-types.ts'
import { createTestApp } from '../testing/test-app.ts'
import type { TestApp } from '../testing/test-app.ts'
import type { JobView } from '@/features/jobs/job-view'

let t: TestApp

beforeEach(async () => {
  t = await createTestApp()
})

afterEach(async () => {
  await t.close()
})

function stroke(n: number): Stroke {
  return {
    id: `00000000-0000-4000-8000-${n.toString().padStart(12, '0')}`,
    tool: 'paint',
    colour: '#00ff00',
    brush: { size: 2, hardness: 100, opacity: 100, flow: 100, spacing: 10 },
    points: [
      [1, 1, 1],
      [6, 4, 1],
    ],
    clip: [
      [0, 0],
      [8, 0],
      [8, 6],
      [0, 6],
    ],
  }
}

async function run(job: JobView): Promise<JobView> {
  await t.app.scheduler.start()
  const limit = Date.now() + 3000
  while (Date.now() < limit) {
    const current = await t.app.jobs.get(t.ann, job.id)
    if (isTerminal(current.state)) return current
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error('The job did not finish in time.')
}

/** A document with a layer painted with two strokes. */
async function paintedDocument(layer: PixelLayerStep): Promise<string> {
  const source = await t.uploadImage(t.ann)
  const document = await t.app.documents.create(t.ann, source.id)
  let view = await t.app.documents.change(
    t.ann,
    document.id,
    document.revision,
    {
      type: 'add-step',
      step: layer,
      index: 1,
    },
  )
  for (const n of [1, 2]) {
    view = await t.app.documents.change(t.ann, document.id, view.revision, {
      type: 'add-stroke',
      stepId: layer.id,
      stroke: stroke(n),
    })
  }
  return document.id
}

function paintedSteps(
  request: { steps: ReadonlyArray<unknown> } | undefined,
): unknown {
  return request?.steps.at(-1)
}

describe('a painted layer in previews, exports and small pictures', () => {
  it("sends the layer's strokes to the engine, first to last, for a preview and an export alike", async () => {
    const top = await t.uploadImage(t.ann, '#0000ff', 'top.png')
    const documentId = await paintedDocument(createPixelLayerStep(top.id))

    await run(await t.app.renders.requestPreview(t.ann, documentId))
    await run(
      await t.app.renders.requestExport(t.ann, documentId, {
        settings: {
          format: ExportFormat.Png,
          options: {},
          keepMetadata: false,
        },
      }),
    )

    const [preview, exported] = t.imageEngine.requests
    expect(paintedSteps(preview)).toMatchObject({
      kind: 'layer',
      path: await t.app.sources.pathOf(t.ann, top.id),
      painting: [
        { stroke: { id: stroke(1).id } },
        { stroke: { id: stroke(2).id } },
      ],
    })
    expect(paintedSteps(exported)).toEqual(paintedSteps(preview))
  })

  it("draws a painted empty layer, and gives it a small picture on the document's canvas", async () => {
    const empty = createPixelLayerStep()
    const documentId = await paintedDocument(empty)

    const preview = await run(
      await t.app.renders.requestPreview(t.ann, documentId),
    )
    if (preview.result?.kind !== JobKind.Preview)
      throw new Error('wrong result')
    expect(preview.result.problems).toEqual([])
    expect(paintedSteps(t.imageEngine.requests[0])).toMatchObject({
      kind: 'layer',
      painting: [{}, {}],
    })

    const thumbnails = await run(
      await t.app.renders.requestThumbnails(t.ann, documentId),
    )
    if (thumbnails.result?.kind !== JobKind.Thumbnail)
      throw new Error('wrong result')
    expect(
      thumbnails.result.thumbnails.find(({ stepId }) => stepId === empty.id)
        ?.key,
    ).not.toBeNull()
    const own = t.imageEngine.requests.find(
      ({ steps }) =>
        steps.length === 1 &&
        steps[0]?.kind === 'layer' &&
        steps[0].painting !== undefined,
    )
    expect(own?.input).toMatchObject({
      kind: 'canvas',
      canvas: { width: 8, height: 6 },
    })
    expect(own?.steps[0]).not.toHaveProperty('path')
  })
})
