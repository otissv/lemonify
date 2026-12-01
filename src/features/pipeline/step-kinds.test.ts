import { describe, expect, it } from 'vitest'

import { AiToolId } from '@/features/ai/ai-tools'
import { createAiStep } from '@/features/pipeline/pipeline'
import {
  IMAGE_LAYER_KIND,
  INPUT_LAYER_KIND,
  createImageLayerStep,
  createInputLayerStep,
  layerImage,
} from '@/features/pipeline/layer-kinds'
import {
  createEmbeddedDocumentStep,
  createGroupStep,
  createSharpStep,
  leafSteps,
} from '@/features/pipeline/pipeline'
import type { PipelineStep } from '@/features/pipeline/pipeline'
import {
  CopyTarget,
  STEP_KINDS,
  copyStepsInto,
} from '@/features/pipeline/step-kinds'
import type { CopyContext } from '@/features/pipeline/step-kinds'

const UPSCALE = {
  tool: AiToolId.Upscale,
  settings: { model: 'm', scale: 4, iterations: 1, tta: false },
} as const

function keepImages(target: CopyTarget): CopyContext {
  return { target, layerImage }
}

function ids(steps: ReadonlyArray<PipelineStep>): string[] {
  return leafSteps({ steps }).map((step) => step.id)
}

describe('step kinds', () => {
  it('copies an input layer into a document as an image layer drawing the image the context gives, with its name and placement', () => {
    const input = { ...createInputLayerStep(), name: 'Photo', opacity: 60 }

    const [copied] = copyStepsInto([input], {
      target: CopyTarget.Document,
      layerImage: () => 'src-shown',
    })

    expect(copied).toMatchObject({
      kind: IMAGE_LAYER_KIND,
      name: 'Photo',
      opacity: 60,
      sourceId: 'src-shown',
    })
    expect(copied?.id).not.toBe(input.id)
  })

  it('copies an input layer into a document as an empty image layer when the context gives no image', () => {
    const [copied] = copyStepsInto([createInputLayerStep()], {
      target: CopyTarget.Document,
      layerImage: () => undefined,
    })

    expect(copied).toMatchObject({ kind: IMAGE_LAYER_KIND })
    expect(copied).not.toHaveProperty('sourceId')
  })

  it('copies an input layer into a workflow as its input layer', () => {
    const input = createInputLayerStep()

    const [copied] = copyStepsInto([input], keepImages(CopyTarget.Workflow))

    expect(copied).toMatchObject({ kind: INPUT_LAYER_KIND })
    expect(copied?.id).not.toBe(input.id)
  })

  it('has a copy rule for every kind of step that is not a container, into both a document and a workflow', () => {
    for (const kind of [
      'sharp',
      'ai',
      'image-layer',
      'input-layer',
      'document-layer',
      'workflow-layer',
    ] as const) {
      expect(STEP_KINDS[kind].copy[CopyTarget.Document]).toBeTypeOf('function')
      expect(STEP_KINDS[kind].copy[CopyTarget.Workflow]).toBeTypeOf('function')
    }
  })

  it('copies every kind under new ids, keeping options, settings and switches', () => {
    const blur = { ...createSharpStep('blur', { sigma: 3 }), enabled: false }
    const ai = createAiStep(UPSCALE)
    const layer = { ...createImageLayerStep('src-1'), opacity: 40 }
    const source = [blur, ai, layer]

    const copied = copyStepsInto(source, keepImages(CopyTarget.Workflow))

    expect(copied).toHaveLength(3)
    for (const [index, step] of copied.entries()) {
      const { id: _from, ...was } = source[index] ?? blur
      const { id, ...now } = step
      expect(now).toEqual(was)
      expect(id).not.toBe(source[index]?.id)
    }
  })

  it('copies groups and embedded document layers at any depth, with placement kept', () => {
    const blur = createSharpStep('blur')
    const embedded = {
      ...createEmbeddedDocumentStep([createGroupStep([blur], 'Soft')], 'Badge'),
      opacity: 30,
    }

    const [copied] = copyStepsInto([embedded], keepImages(CopyTarget.Document))

    expect(copied).toMatchObject({
      kind: 'embedded-document',
      name: 'Badge',
      opacity: 30,
      steps: [{ kind: 'group', name: 'Soft', steps: [{ op: 'blur' }] }],
    })
    expect(ids(copied === undefined ? [] : [copied])).not.toContain(blur.id)
    expect(copied?.id).not.toBe(embedded.id)
  })

  it('asks the context which image each layer keeps, at any depth', () => {
    const top = createImageLayerStep('src-top')
    const deep = createImageLayerStep('src-deep')
    const context: CopyContext = {
      target: CopyTarget.Workflow,
      layerImage: (layer) =>
        layerImage(layer) === 'src-deep' ? undefined : layerImage(layer),
    }

    const copied = copyStepsInto(
      [top, createEmbeddedDocumentStep([createGroupStep([deep])])],
      context,
    )

    const layers = leafSteps({ steps: copied })
    expect(layers[0]).toMatchObject({ sourceId: 'src-top' })
    expect(layers[1]).not.toHaveProperty('sourceId')
  })

  it("keeps an image layer's painting in a document copy and leaves it behind in a workflow copy (decision 6 of the painting to-do)", () => {
    const painting = { head: '11111111-1111-4111-8111-111111111111', count: 3 }
    const layer = { ...createImageLayerStep('src'), painting }

    const [inDocument] = copyStepsInto([layer], keepImages(CopyTarget.Document))
    const [inWorkflow] = copyStepsInto([layer], keepImages(CopyTarget.Workflow))

    expect(inDocument).toMatchObject({ sourceId: 'src', painting })
    expect(inWorkflow).toMatchObject({ sourceId: 'src' })
    expect(inWorkflow).not.toHaveProperty('painting')
  })
})
