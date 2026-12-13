import { z } from 'zod'

/**
 * What every model catalogue pins: each file by its address, SHA-256
 * fingerprint and size, and the model's open licence with who to credit and
 * where it is published (AI tools decisions 6 and 8). No Node APIs, so the
 * browser reads the same catalogues.
 */

/** Open licences a model may carry; a model without one is not in the catalogue. */
export const MODEL_LICENCES = [
  'CC-BY-4.0',
  'Apache-2.0',
  'BSD-3-Clause',
  'MIT',
  'WTFPL',
  'GPL-3.0-only',
] as const
export type ModelLicenceName = (typeof MODEL_LICENCES)[number]

export const modelLicenceSchema = z.strictObject({
  name: z.enum(MODEL_LICENCES),
  author: z.string().min(1),
  /** Where the model is published, which the credit links to. */
  source: z.url({ protocol: /^https$/ }),
})
export type ModelLicence = z.infer<typeof modelLicenceSchema>

/** The most graphics memory a model takes at its peak while it runs on the server's GPU, in bytes, measured (AI tools decision 49); a model that needs more than is free runs on the CPU. */
export const gpuBytesSchema = z.number().int().positive()

export const pinnedFileSchema = z.strictObject({
  name: z.string().min(1),
  url: z.url(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  bytes: z.number().int().positive(),
})
export type PinnedFile = z.infer<typeof pinnedFileSchema>
