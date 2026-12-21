/**
 * Where a Subject (AI) resize crops (AI tools decision 57): Sharp's Attention
 * chooses inside the box around the subject U²-Net finds, widened to the
 * size of the crop on each side where the subject fits in it. Pure, so the
 * planner, the server and the tests agree.
 */

/** A matte grey above this is the subject; the matte is 0 to 255. */
export const SUBJECT_THRESHOLD = 128

export interface PictureSize {
  width: number
  height: number
}

/** A rectangle of a picture, in whole pixels from its top left. */
export interface PictureBox extends PictureSize {
  left: number
  top: number
}

/** The box around every pixel of the matte brighter than `SUBJECT_THRESHOLD`, or undefined when there is none. */
export function subjectBox(
  greys: Uint8Array,
  width: number,
  height: number,
): PictureBox | undefined {
  if (greys.length !== width * height)
    throw new RangeError(
      `The matte has ${greys.length} pixels, not the ${width * height} of ${width} × ${height}.`,
    )
  let left = width
  let top = height
  let right = -1
  let bottom = -1
  for (let y = 0; y < height; y += 1) {
    const row = y * width
    for (let x = 0; x < width; x += 1) {
      if ((greys[row + x] ?? 0) <= SUBJECT_THRESHOLD) continue
      left = Math.min(left, x)
      right = Math.max(right, x)
      top = Math.min(top, y)
      bottom = Math.max(bottom, y)
    }
  }
  if (right < 0) return undefined
  return { left, top, width: right - left + 1, height: bottom - top + 1 }
}

/** The part of `picture` a cover resize to `target` keeps, in the picture's pixels: the whole of one side, and the target's shape. */
export function coverWindow(
  picture: PictureSize,
  target: PictureSize,
): PictureSize {
  const scale = Math.min(
    picture.width / target.width,
    picture.height / target.height,
  )
  return {
    width: Math.min(
      picture.width,
      Math.max(1, Math.round(target.width * scale)),
    ),
    height: Math.min(
      picture.height,
      Math.max(1, Math.round(target.height * scale)),
    ),
  }
}

/** One side of the region: at least the window, the subject's whole span when it is longer, centred on the subject and kept inside the picture. */
function regionSpan(
  full: number,
  window: number,
  start: number,
  length: number,
): { from: number; span: number } {
  const span = Math.min(full, Math.max(window, length))
  const centre = start + length / 2
  const from = Math.round(Math.min(full - span, Math.max(0, centre - span / 2)))
  return { from, span }
}

/**
 * The part of the picture Attention chooses the crop in. Along a side where
 * the subject fits in the crop it is exactly the crop's length, centred on
 * the subject, so the crop keeps the whole subject; along a side where it
 * does not, it is the subject's whole span, for Attention to choose the most
 * striking part of. The crop's scale is the same as a plain cover resize's,
 * since the region is the crop's length along the side that limits it.
 * Without a subject it is the whole picture, where Attention chooses alone.
 */
export function subjectRegion(
  picture: PictureSize,
  subject: PictureBox | undefined,
  target: PictureSize,
): PictureBox {
  if (subject === undefined)
    return { left: 0, top: 0, width: picture.width, height: picture.height }
  const window = coverWindow(picture, target)
  const across = regionSpan(
    picture.width,
    window.width,
    subject.left,
    subject.width,
  )
  const down = regionSpan(
    picture.height,
    window.height,
    subject.top,
    subject.height,
  )
  return {
    left: across.from,
    top: down.from,
    width: across.span,
    height: down.span,
  }
}
