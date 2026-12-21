const BYTE_MAX = 255
const RGBA = 4

/** The browser could not read or write a picture. */
export class BrowserPictureError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'BrowserPictureError'
  }
}

/** Bytes as base64, in chunks so a large picture does not overflow the call stack. */
export function base64Of(bytes: Uint8Array): string {
  let binary = ''
  const chunk = 0x8000
  for (let at = 0; at < bytes.length; at += chunk)
    binary += String.fromCharCode(...bytes.subarray(at, at + chunk))
  return btoa(binary)
}

export function bytesOf(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1)
    bytes[index] = binary.charCodeAt(index)
  return bytes
}

/** The picture's pixels as RGBA, as drawn without colour conversion or premultiplying. */
export async function decodedPixels(
  bytes: Uint8Array<ArrayBuffer>,
  type = 'image/png',
): Promise<ImageData> {
  const bitmap = await createImageBitmap(new Blob([bytes], { type }), {
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none',
  })
  try {
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    const context = canvas.getContext('2d')
    if (context === null)
      throw new BrowserPictureError('The browser could not read the layer.')
    context.drawImage(bitmap, 0, 0)
    return context.getImageData(0, 0, bitmap.width, bitmap.height)
  } finally {
    bitmap.close()
  }
}

/** Greys as a PNG, which the server reads by its first channel. */
export async function encodedMatte(
  greys: Uint8Array,
  width: number,
  height: number,
): Promise<Uint8Array> {
  const rgba = new Uint8ClampedArray(width * height * RGBA)
  for (let index = 0; index < greys.length; index += 1) {
    const grey = greys[index] ?? 0
    rgba.set([grey, grey, grey, BYTE_MAX], index * RGBA)
  }
  const canvas = new OffscreenCanvas(width, height)
  const context = canvas.getContext('2d')
  if (context === null)
    throw new BrowserPictureError('The browser could not write the matte.')
  context.putImageData(new ImageData(rgba, width, height), 0, 0)
  const blob = await canvas.convertToBlob({ type: 'image/png' })
  return new Uint8Array(await blob.arrayBuffer())
}

/** RGBA pixels as a PNG, as Object removal's fill goes to the server. */
export async function encodedPicture(
  pixels: Uint8Array,
  width: number,
  height: number,
): Promise<Uint8Array> {
  const canvas = new OffscreenCanvas(width, height)
  const context = canvas.getContext('2d')
  if (context === null)
    throw new BrowserPictureError('The browser could not write the picture.')
  context.putImageData(
    new ImageData(new Uint8ClampedArray(pixels), width, height),
    0,
    0,
  )
  const blob = await canvas.convertToBlob({ type: 'image/png' })
  return new Uint8Array(await blob.arrayBuffer())
}

/** A one-channel picture's greys, read from its first channel. */
export async function decodedGreys(
  bytes: Uint8Array<ArrayBuffer>,
  type: string,
): Promise<{ greys: Uint8Array; width: number; height: number }> {
  const { data, width, height } = await decodedPixels(bytes, type)
  const greys = new Uint8Array(width * height)
  for (let index = 0; index < greys.length; index += 1)
    greys[index] = data[index * RGBA] ?? 0
  return { greys, width, height }
}
