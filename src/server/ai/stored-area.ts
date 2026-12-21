import sharp from 'sharp'

import type { StoredArea } from '@/features/ai/object-area'

/** The stored area lies outside the picture it is for. */
export class AreaOffPictureError extends RangeError {
  constructor() {
    super(
      "The area to fill lies outside the layer's pixels; the layer may have changed. Paint it again.",
    )
    this.name = 'AreaOffPictureError'
  }
}

/** Whether a stored area's box lies on a picture of this size. */
export function areaFits(
  area: StoredArea,
  width: number,
  height: number,
): boolean {
  return area.left + area.width <= width && area.top + area.height <= height
}

/** A stored area as greys over the whole picture it is for, empty outside its box. */
export async function storedAreaGreys(
  area: StoredArea,
  width: number,
  height: number,
): Promise<Uint8Array<ArrayBuffer>> {
  if (!areaFits(area, width, height)) throw new AreaOffPictureError()
  const { data, info } = await sharp(Buffer.from(area.png, 'base64'))
    .extractChannel(0)
    .raw()
    .toBuffer({ resolveWithObject: true })
  if (info.width !== area.width || info.height !== area.height)
    throw new AreaOffPictureError()
  const greys = new Uint8Array(width * height)
  for (let y = 0; y < area.height; y += 1)
    greys.set(
      data.subarray(y * area.width, (y + 1) * area.width),
      (area.top + y) * width + area.left,
    )
  return greys
}

/** Greys over a box of a picture as the PNG a stored area carries. */
export async function storedAreaPng(
  greys: Uint8Array,
  width: number,
  height: number,
): Promise<string> {
  const png = await sharp(Buffer.from(greys), {
    raw: { width, height, channels: 1 },
  })
    .toColourspace('b-w')
    .png()
    .toBuffer()
  return png.toString('base64')
}
