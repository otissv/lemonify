import { z } from 'zod'

import {
  PortraitDepthSchema,
  PortraitFocusSettingsSchema,
} from '@/features/portrait-focus/portrait-focus'

const id = z.string().min(1)

/** Adds a Portrait focus step (AI tools decisions 25 and 27): at `index` in the group or embedded document layer `parentId`, or at the end of the pipeline; with the settings given, the rest as a new step starts. */
export const PortraitFocusAddSchema = z.strictObject({
  documentId: id,
  parentId: id.optional(),
  index: z.number().int().nonnegative().optional(),
  settings: PortraitFocusSettingsSchema.partial().optional(),
})
export type PortraitFocusAdd = z.input<typeof PortraitFocusAddSchema>

/** Works out the depth of Portrait focus step `stepId` on the server (decisions 25 and 30), with a Depth map model; its first when left out. */
export const PortraitDepthRequestSchema = z.strictObject({
  documentId: id,
  stepId: id,
  model: z.string().min(1).optional(),
})
export type PortraitDepthRequest = z.input<typeof PortraitDepthRequestSchema>

/** Saves a depth worked out in the browser (decision 28), with the key of the picture it was worked out from. */
export const PortraitDepthSaveSchema = z.strictObject({
  documentId: id,
  stepId: id,
  from: PortraitDepthSchema.shape.from,
})
export type PortraitDepthSave = z.input<typeof PortraitDepthSaveSchema>

/** Sets the focus to the depth at a point of the canvas, in canvas pixels (decision 27). */
export const PortraitFocusAtSchema = z.strictObject({
  documentId: id,
  stepId: id,
  x: z.number().nonnegative(),
  y: z.number().nonnegative(),
})
export type PortraitFocusAt = z.input<typeof PortraitFocusAtSchema>
