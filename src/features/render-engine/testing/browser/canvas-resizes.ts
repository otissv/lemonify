type Side = 'width' | 'height'

const SIDES: ReadonlyArray<Side> = ['width', 'height']

export interface CanvasResizes {
  /** How many times a side of an OffscreenCanvas has been set to a new length since counting began. */
  readonly count: number
  stop(): void
}

function sideOf(side: Side): PropertyDescriptor {
  const descriptor = Object.getOwnPropertyDescriptor(
    OffscreenCanvas.prototype,
    side,
  )
  if (descriptor?.get === undefined || descriptor.set === undefined) {
    throw new Error(`OffscreenCanvas has no ${side} to watch.`)
  }
  return descriptor
}

/**
 * Counts the resizes of every OffscreenCanvas in this page until stopped. A
 * resize makes an engine's drawing buffer again, which on some GPUs takes
 * longer than a frame (decision 38 of the browser preview to-do), so tests
 * check that presenting does not resize.
 */
export function countCanvasResizes(): CanvasResizes {
  const originals = SIDES.map((side) => [side, sideOf(side)] as const)
  const counter = { count: 0 }
  for (const [side, original] of originals) {
    const { get, set } = original
    if (get === undefined || set === undefined) continue
    Object.defineProperty(OffscreenCanvas.prototype, side, {
      ...original,
      set(this: OffscreenCanvas, length: number) {
        if (get.call(this) !== length) counter.count += 1
        set.call(this, length)
      },
    })
  }
  return {
    get count(): number {
      return counter.count
    },
    stop(): void {
      for (const [side, original] of originals) {
        Object.defineProperty(OffscreenCanvas.prototype, side, original)
      }
    },
  }
}

export interface CanvasSizes {
  /** The longest each side of any OffscreenCanvas was set to since watching began. */
  readonly largest: { width: number; height: number }
  stop(): void
}

/**
 * Watches how big any OffscreenCanvas in this page is made until stopped.
 * Firefox reads a canvas back in a time that grows with the whole canvas,
 * whatever part is read (section 12 of the browser preview to-do), so tests
 * check that presenting grows it no bigger than one picture needs.
 */
export function watchCanvasSizes(): CanvasSizes {
  const originals = SIDES.map((side) => [side, sideOf(side)] as const)
  const largest = { width: 0, height: 0 }
  for (const [side, original] of originals) {
    const { set } = original
    if (set === undefined) continue
    Object.defineProperty(OffscreenCanvas.prototype, side, {
      ...original,
      set(this: OffscreenCanvas, length: number) {
        largest[side] = Math.max(largest[side], length)
        set.call(this, length)
      },
    })
  }
  return {
    get largest(): { width: number; height: number } {
      return { ...largest }
    },
    stop(): void {
      for (const [side, original] of originals) {
        Object.defineProperty(OffscreenCanvas.prototype, side, original)
      }
    },
  }
}
