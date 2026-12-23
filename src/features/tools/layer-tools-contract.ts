import { z } from 'zod'

import { placedPictureSchema } from '@/features/ai/picture-base64'
import { describedInput, describedOutput } from '@/features/api/described'
import { endpoint } from '@/features/api/endpoint'
import {
  ColourRangePartSchema,
  ColourRangeSchema,
} from '@/features/masks/colour-range'
import { MaskStepSchema, StepMaskSchema } from '@/features/masks/mask'
import {
  drawnMaskSchema,
  maskViewRequestSchema,
  outlineRequestSchema,
} from '@/features/masks/mask-requests'
import { BucketAreaSchema } from '@/features/painting/area-runs'
import { SelectionShapeSchema } from '@/features/painting/selection'
import {
  BucketRequestSchema,
  BucketStrokeSchema,
  WandRequestSchema,
} from '@/features/painting/stroke'

const TOOLS = { inputStructure: 'detailed', tags: ['Layer tools'] } as const
const LAYER = '/documents/{id}/layers/{layerId}'
const STEP = '/documents/{id}/steps/{stepId}'
const CODES = ['invalid_input', 'not_found'] as const
const SAVING_CODES = [...CODES, 'limit_reached'] as const
const NOTHING_CHANGED = 'The document is not changed.'
const layerParams = z.object({ id: z.string(), layerId: z.string() })
const stepParams = z.object({ id: z.string(), stepId: z.string() })
const shape = describedOutput(SelectionShapeSchema)
const drawn = describedOutput(drawnMaskSchema)

/** What the layer tools work out from a layer's own pixels or a mask as it is saved, for the change that follows. */
export const layerToolsContract = {
  bucketStroke: endpoint(
    {
      ...TOOLS,
      method: 'POST',
      path: `${LAYER}/bucket-strokes`,
      isRead: true,
      summary: 'The stroke a paint bucket makes from a click on a pixel layer',
      description: `${NOTHING_CHANGED} Save the stroke with an add-stroke change.`,
    },
    CODES,
  )
    .input(
      z.object({
        params: layerParams,
        body: describedInput(BucketRequestSchema),
      }),
    )
    .output(describedOutput(BucketStrokeSchema)),
  wandArea: endpoint(
    {
      ...TOOLS,
      method: 'POST',
      path: `${LAYER}/wand-areas`,
      isRead: true,
      summary: 'The area of similar colour around a click on a pixel layer',
      description: `${NOTHING_CHANGED} Select the area with a set-selection change.`,
    },
    CODES,
  )
    .input(
      z.object({
        params: layerParams,
        body: describedInput(WandRequestSchema),
      }),
    )
    .output(describedOutput(BucketAreaSchema)),
  colourRangeSelection: endpoint(
    {
      ...TOOLS,
      method: 'POST',
      path: `${LAYER}/colour-range-selections`,
      summary: 'A selection of the parts of a pixel layer near some colours',
      description: `${NOTHING_CHANGED} The selection reads an image that is added to your library; make it with a set-selection change.`,
    },
    SAVING_CODES,
  )
    .input(
      z.object({
        params: layerParams,
        body: describedInput(ColourRangeSchema),
      }),
    )
    .output(shape),
  colourRangePart: endpoint(
    {
      ...TOOLS,
      method: 'POST',
      path: `${STEP}/colour-range-parts`,
      summary: 'A part of a step’s mask, from the colours of a pixel layer',
      description: `${NOTHING_CHANGED} The part reads an image that is added to your library; add it to the mask with a set-mask change.`,
    },
    SAVING_CODES,
  )
    .input(
      z.object({
        params: stepParams,
        body: describedInput(ColourRangePartSchema),
      }),
    )
    .output(describedOutput(MaskStepSchema)),
  transparencyMask: endpoint(
    {
      ...TOOLS,
      method: 'POST',
      path: `${LAYER}/transparency-masks`,
      summary: 'A mask that shows a pixel layer as far as it is opaque',
      description: `${NOTHING_CHANGED} The mask reads an image that is added to your library; give it to the layer with a set-mask change.`,
    },
    SAVING_CODES,
  )
    .input(z.object({ params: layerParams }))
    .output(describedOutput(StepMaskSchema)),
  maskAsSelection: endpoint(
    {
      ...TOOLS,
      method: 'GET',
      path: `${STEP}/mask/as-selection-on/{layerId}`,
      summary: 'A step’s mask as a selection on a pixel layer',
    },
    CODES,
  )
    .input(z.object({ params: stepParams.extend({ layerId: z.string() }) }))
    .output(shape),
  maskForStep: endpoint(
    {
      ...TOOLS,
      method: 'GET',
      path: `${STEP}/mask/as-mask-of/{toId}`,
      summary: 'A step’s mask as it is when moved or copied to another step',
    },
    CODES,
  )
    .input(z.object({ params: stepParams.extend({ toId: z.string() }) }))
    .output(describedOutput(StepMaskSchema)),
  maskView: endpoint(
    {
      ...TOOLS,
      method: 'POST',
      path: `${STEP}/mask-views`,
      isRead: true,
      summary: 'A mask drawn as greys, for a screen',
      description: NOTHING_CHANGED,
    },
    CODES,
  )
    .input(
      z.object({
        params: stepParams,
        body: describedInput(maskViewRequestSchema),
      }),
    )
    .output(drawn),
  selectionOutline: endpoint(
    {
      ...TOOLS,
      method: 'POST',
      path: '/selection-outlines',
      isRead: true,
      summary: 'The edge of a selection drawn as dashes, for a screen',
      description: 'Nothing is kept.',
    },
    ['invalid_input'],
  )
    .input(z.object({ body: describedInput(outlineRequestSchema) }))
    .output(drawn),
  layerPicture: endpoint(
    {
      ...TOOLS,
      method: 'GET',
      path: `${LAYER}/picture`,
      summary: 'A pixel layer’s own pixels, and where they lie in the layer',
    },
    CODES,
  )
    .input(z.object({ params: layerParams }))
    .output(describedOutput(placedPictureSchema)),
}
