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
