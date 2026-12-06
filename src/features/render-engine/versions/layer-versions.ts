import { layerSettingsOf } from '@/features/pipeline/layer'
import type { BrowserStep } from '@/features/pipeline/plan/browser-plan'
import type { BrowserVersion } from '@/features/render-engine/browser-version'
import { paintedLayer } from '@/features/render-engine/pictures/painted-layer'
import type { PaintedStroke } from '@/features/render-engine/pictures/painted-layer'
import { placeLayer } from '@/features/render-engine/pictures/placed-layer'
import {
  maskReadsOnlyItself,
  maskedPicture,
} from '@/features/render-engine/pictures/masked-picture'
import { RenderPlanError } from '@/features/render-engine/render-engine-errors'

/** The painting's strokes, each with the version the plan gave it. */
function paintedStrokes(step: BrowserStep): ReadonlyArray<PaintedStroke> {
  const painting = step.step.kind === 'layer' ? (step.step.painting ?? []) : []
  const versions = step.strokes ?? []
  if (versions.length !== painting.length) {
    throw new RenderPlanError(
      `${step.stepId} has ${painting.length} strokes and ${versions.length} ways to draw them.`,
    )
  }
  return painting.map((stroke, index) => {
    const version = versions[index]
    if (version === undefined) {
      throw new RenderPlanError(`${step.stepId} has a stroke it cannot draw.`)
    }
    return { ...stroke, version }
  })
}

/**
 * A pixel layer or input layer, drawn from its image's tiles and placed on
 * the picture as the server places it (`compositeLayer`): a painted one
 * with its strokes drawn on its image first. An empty layer that is not
 * painted leaves the picture as it is.
 */
export const PIXEL_LAYER_VERSION: BrowserVersion = {
  draw(step, input, context) {
    const layer = step.step
    if (layer.kind !== 'layer') {
      throw new RenderPlanError(`${step.stepId} is not a layer.`)
    }
    const painting = paintedStrokes(step)
    if (painting.length > 0) {
      return paintedLayer(
        input,
        layer.path === undefined ? undefined : context.image(layer.path),
        painting,
        layerSettingsOf(layer),
        context.level,
      )
    }
    if (layer.path === undefined) return input
    return placeLayer(
      input,
      context.image(layer.path),
      layerSettingsOf(layer),
      context.level,
    )
  },
}

/**
 * A picture of its own (an embedded document layer, a document layer or a
 * workflow layer): its steps drawn on its own start, then placed on the
 * picture like a layer, as the server draws one (`compositeImage`).
 */
export const PICTURE_VERSION: BrowserVersion = {
  draw(step, input, context) {
    const picture = step.step
    if (picture.kind !== 'embedded-document') {
      throw new RenderPlanError(`${step.stepId} is not a picture of its own.`)
    }
    return placeLayer(
      input,
      context.picture(picture.input, step.inner ?? []),
      layerSettingsOf(picture),
      context.level,
    )
  },
}

/**
 * A mask layer (decision 2 of the masks to-do), drawn as the server draws
 * it. It draws a mask worked out from the mask alone; one that reads a
 * library image or a painting is drawn by the server (decision 31 of the
 * browser preview to-do).
 */
export const MASK_LAYER_VERSION: BrowserVersion = {
  accepts(step) {
    return step.kind === 'mask' && maskReadsOnlyItself(step.mask)
  },
  draw(step, input, context) {
    const mask = step.step
    if (mask.kind !== 'mask') {
      throw new RenderPlanError(`${step.stepId} is not a mask layer.`)
    }
    return maskedPicture(input, mask, context.level)
  },
}
