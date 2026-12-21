export interface CanvasReads {
  /** How many times a picture has been made of an OffscreenCanvas since counting began. */
  readonly count: number
  stop(): void
}

/**
 * Counts the pictures made of any OffscreenCanvas in this page until
 * stopped. Each one reads the canvas back from the GPU, which costs Firefox
 * about 5 ms whatever its size (section 12 of the browser preview to-do), so
 * tests check that a render reads its canvas once.
 */
export function countCanvasReads(): CanvasReads {
  const original = globalThis.createImageBitmap
  const counter = { count: 0 }
  globalThis.createImageBitmap = ((
    source: ImageBitmapSource,
    ...rest: [number, number, number, number, ImageBitmapOptions?]
  ): Promise<ImageBitmap> => {
    if (source instanceof OffscreenCanvas) counter.count += 1
    return original(source, ...rest)
  }) as typeof createImageBitmap
  return {
    get count(): number {
      return counter.count
    },
    stop(): void {
      globalThis.createImageBitmap = original
    },
  }
}
