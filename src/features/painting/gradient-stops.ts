import { MAX_GRADIENT_STOPS } from '@/features/painting/stroke'
import type { GradientStroke } from '@/features/painting/stroke'

export type GradientStop = GradientStroke['stops'][number]
type Stops = ReadonlyArray<GradientStop>

const MIN_STOPS = 2

/** The stops in order of where they are, those at the same place kept in the order they were. */
function inOrder(stops: Stops): GradientStop[] {
  return [...stops].sort((first, second) => first.at - second.at)
}

/** Whether another stop can be added. */
export function canAddStop(stops: Stops): boolean {
  return stops.length < MAX_GRADIENT_STOPS
}

/** Whether a stop can be taken away: a gradient keeps at least two. */
export function canRemoveStop(stops: Stops): boolean {
  return stops.length > MIN_STOPS
}

/** The stops with a new one halfway between the last two, in the colour of the one before it. */
export function withStopAdded(stops: Stops): GradientStop[] {
  const last = stops.at(-1)
  const before = stops.at(-2)
  if (!canAddStop(stops) || last === undefined || before === undefined) {
    return [...stops]
  }
  const added = {
    colour: before.colour,
    at: Math.round((before.at + last.at) / 2),
  }
  return inOrder([...stops.slice(0, -1), added, last])
}

/** The stops without the one at `index`, keeping at least two. */
export function withStopRemoved(stops: Stops, index: number): GradientStop[] {
  if (!canRemoveStop(stops)) return [...stops]
  return stops.filter((_, each) => each !== index)
}

/** The stops with the one at `index` changed, put back in order of where they are. */
export function withStopChanged(
  stops: Stops,
  index: number,
  changes: Partial<GradientStop>,
): GradientStop[] {
  const changed: GradientStop[] = []
  for (const [each, stop] of stops.entries()) {
    changed.push(each === index ? { ...stop, ...changes } : stop)
  }
  return inOrder(changed)
}
