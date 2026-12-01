/** The pictures the parity check draws, the same ones the end-to-end documents are made from (e2e/fixtures.ts). */
export const SharpPicture = {
  Scene: 'scene',
  Cutout: 'cutout',
} as const

export type SharpPicture = (typeof SharpPicture)[keyof typeof SharpPicture]

/** Pixels Sharp made, as base64 RGBA rows, top first, alpha not premultiplied. */
export interface SharpPixels {
  width: number
  height: number
  raw: string
}

export interface SharpReference extends SharpPixels {
  /** The same picture as a lossless WebP, as the browser is sent it (decision 4). */
  webp: string
}

export interface SharpFill {
  width: number
  height: number
  rgba: readonly [number, number, number, number]
}
