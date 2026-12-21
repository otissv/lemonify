import { TextureSizeError } from '@/features/render-engine/render-engine-errors'
import type { TextureSize } from '@/features/render-engine/renderer'

/** Where one picture goes on the canvas: its index among those presented, and its top left corner. */
export interface PresentPlace {
  index: number
  left: number
  top: number
}

/** Pictures read back from the canvas at once: the part they cover, from its top left corner, and where each goes in it. */
export interface PresentBatch extends TextureSize {
  places: ReadonlyArray<PresentPlace>
}

/**
 * How far each way the canvas grows to hold the pictures of one render
 * together. Firefox reads a canvas back in a time that grows with the whole
 * canvas, whatever part is read, and each read can also wait about a frame
 * for the GPU (section 12 of the browser preview to-do). So the pictures
 * painting draws in one frame, two tiles and the whole picture small, are
 * read together, and a render with many more is read a room at a time
 * rather than growing the canvas for every read after it.
 */
export const PRESENT_ROOM_SIDE = 1024

/** The room pictures are laid out in: the fixed room, no bigger than the GPU holds, grown to the canvas as it is and to hold the biggest of the pictures. */
export function presentRoom(
  sizes: ReadonlyArray<TextureSize>,
  canvas: TextureSize,
  maxSide: number,
): TextureSize {
  const side = Math.min(PRESENT_ROOM_SIDE, maxSide)
  let width = Math.max(canvas.width, side)
  let height = Math.max(canvas.height, side)
  for (const size of sizes) {
    if (size.width > maxSide || size.height > maxSide) {
      throw new TextureSizeError(
        `A ${size.width}×${size.height} picture does not fit a canvas of at most ${maxSide} pixels a side.`,
      )
    }
    width = Math.max(width, size.width)
    height = Math.max(height, size.height)
  }
  return { width, height }
}

/**
 * Where pictures go in a room that holds each of them, so those that fit in
 * it together are read back at once. The tallest go first, side by side in
 * rows, a row below the one before when the next picture would reach past
 * the room; pictures that would reach below it are read in a batch of their
 * own.
 */
export function presentLayout(
  sizes: ReadonlyArray<TextureSize>,
  room: TextureSize,
): PresentBatch[] {
  const tallestFirst = [...sizes.entries()].sort(
    ([, a], [, b]) => b.height - a.height,
  )
  const batches: PresentBatch[] = []
  let places: PresentPlace[] = []
  let width = 0
  let rowTop = 0
  let rowLeft = 0
  let rowHeight = 0
  const close = (): void => {
    if (places.length > 0) {
      batches.push({ width, height: rowTop + rowHeight, places })
    }
    places = []
    width = 0
    rowTop = 0
    rowLeft = 0
    rowHeight = 0
  }
  for (const [index, size] of tallestFirst) {
    if (rowLeft + size.width > room.width) {
      rowTop += rowHeight
      rowLeft = 0
      rowHeight = 0
    }
    if (rowTop + size.height > room.height) close()
    places.push({ index, left: rowLeft, top: rowTop })
    rowLeft += size.width
    rowHeight = Math.max(rowHeight, size.height)
    width = Math.max(width, rowLeft)
  }
  close()
  return batches
}

/**
 * Grows an engine's canvas so a picture of `size` fits, and never shrinks
 * it, so presenting a picture no bigger than one presented before leaves it
 * as it is (decision 38 of the browser preview to-do). A resize makes the
 * drawing buffer again, which on some GPUs takes longer than a frame.
 */
export function fitPresentCanvas(
  canvas: OffscreenCanvas,
  size: TextureSize,
): void {
  if (canvas.width < size.width) canvas.width = size.width
  if (canvas.height < size.height) canvas.height = size.height
}

/**
 * Grows an engine's canvas to show a surface of `size` on the page: as big
 * as the surface and as the room presents are read in, so a present between
 * two frames of the surface does not resize it. Gives the canvas's size.
 */
export function fitShownCanvas(
  canvas: OffscreenCanvas,
  size: TextureSize,
  maxSide: number,
): TextureSize {
  fitPresentCanvas(canvas, presentRoom([size], canvas, maxSide))
  return { width: canvas.width, height: canvas.height }
}

function closeAll(
  frames: ReadonlyArray<PromiseSettledResult<ImageBitmap>>,
): void {
  for (const frame of frames) {
    if (frame.status === 'fulfilled') frame.value.close()
  }
}

/**
 * The frames of a batch drawn on the canvas at its left edge, `top` pixels
 * down: the batch's part read back once, then each picture cut from it; a
 * batch of one picture is read as that picture, with nothing to cut. The
 * canvas is read when this is called, so the next batch can be drawn on it
 * straight away. Every frame made is closed if one cannot be.
 */
export async function presentedFrames(
  canvas: OffscreenCanvas,
  batch: PresentBatch,
  sizes: ReadonlyArray<TextureSize>,
  top: number,
): Promise<ImageBitmap[]> {
  const [only, ...others] = batch.places
  const onlySize = only === undefined ? undefined : sizes[only.index]
  if (only !== undefined && others.length === 0 && onlySize !== undefined) {
    return [
      await createImageBitmap(
        canvas,
        only.left,
        top + only.top,
        onlySize.width,
        onlySize.height,
      ),
    ]
  }
  const whole = await createImageBitmap(
    canvas,
    0,
    top,
    batch.width,
    batch.height,
  )
  try {
    const frames = await Promise.allSettled(
      batch.places.map((place) => {
        const size = sizes[place.index]
        if (size === undefined) {
          return Promise.reject(new RangeError('A place has no picture.'))
        }
        return createImageBitmap(
          whole,
          place.left,
          place.top,
          size.width,
          size.height,
        )
      }),
    )
    const failed = frames.find((frame) => frame.status === 'rejected')
    if (failed !== undefined) {
      closeAll(frames)
      throw failed.reason
    }
    return frames.flatMap((frame) =>
      frame.status === 'fulfilled' ? [frame.value] : [],
    )
  } finally {
    whole.close()
  }
}

/**
 * Presents pictures on an engine's canvas: lays them out in batches,
 * draws each batch with `draw` and reads it back once, and gives one frame
 * of each picture, in the order given. `top` says how far down the canvas a
 * batch of that height starts once drawn. Frames already made are closed if
 * a later batch fails.
 */
export async function presentInBatches(
  canvas: OffscreenCanvas,
  sizes: ReadonlyArray<TextureSize>,
  maxSide: number,
  draw: (batch: PresentBatch) => void,
  top: (batch: PresentBatch) => number,
): Promise<ImageBitmap[]> {
  const reads: Array<Promise<ImageBitmap[]>> = []
  const batches = presentLayout(sizes, presentRoom(sizes, canvas, maxSide))
  for (const batch of batches) {
    fitPresentCanvas(canvas, batch)
    draw(batch)
    reads.push(presentedFrames(canvas, batch, sizes, top(batch)))
  }
  const settled = await Promise.allSettled(reads)
  const failed = settled.find((read) => read.status === 'rejected')
  if (failed !== undefined) {
    for (const read of settled) {
      if (read.status === 'fulfilled')
        for (const frame of read.value) frame.close()
    }
    throw failed.reason
  }
  const frames: ImageBitmap[] = []
  for (const [at, read] of settled.entries()) {
    const batch = batches[at]
    if (read.status !== 'fulfilled' || batch === undefined) continue
    for (const [slot, place] of batch.places.entries()) {
      const frame = read.value[slot]
      if (frame !== undefined) frames[place.index] = frame
    }
  }
  return frames
}
