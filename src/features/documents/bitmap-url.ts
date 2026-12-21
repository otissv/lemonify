/** Thrown when the browser gives no 2D canvas to copy a picture the engine drew. */
export class BitmapUrlError extends Error {
  constructor() {
    super('The browser could not copy a picture the engine drew.')
    this.name = 'BitmapUrlError'
  }
}

/** An object URL of a lossless PNG of a frame the engine drew, which the caller revokes; the frame is left open. */
export async function bitmapUrl(bitmap: ImageBitmap): Promise<string> {
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
  const context = canvas.getContext('2d')
  if (context === null) throw new BitmapUrlError()
  context.drawImage(bitmap, 0, 0)
  const blob = await canvas.convertToBlob({ type: 'image/png' })
  return URL.createObjectURL(blob)
}
