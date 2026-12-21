import type { BrowserVersion } from '@/features/render-engine/browser-version'
import { lutPicture } from '@/features/render-engine/pictures/lut-picture'
import { RenderPlanError } from '@/features/render-engine/render-engine-errors'
import {
  AT_THE_VIEW,
  blendLevel,
  drawBlended,
} from '@/features/render-engine/versions/sharp/sharp-step-version'

/** A LUT step, drawn as the server draws it: pixel by pixel, so at the view's level unless its blend jumps. */
export const LUT_VERSION: BrowserVersion = {
  accepts(step) {
    return step.kind === 'lut'
  },
  draw({ step, stepId }, input, context) {
    if (step.kind !== 'lut') {
      throw new RenderPlanError(`${stepId} is not a LUT step.`)
    }
    return drawBlended(input, context, {
      stepId,
      blend: step.blend,
      drawLevel: blendLevel(step.blend) ?? AT_THE_VIEW,
      draw: (picture, at) =>
        lutPicture(picture, {
          lut: at.lut(step.lut),
          path: step.lut,
          input: step.input,
        }),
    })
  },
}
