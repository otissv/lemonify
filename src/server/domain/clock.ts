import { randomUUID } from 'node:crypto'

export interface Clock {
  now(): Date
}

export interface IdGenerator {
  next(): string
}

export const systemClock: Clock = { now: () => new Date() }

export const uuidGenerator: IdGenerator = { next: () => randomUUID() }

export function isoNow(clock: Clock): string {
  return clock.now().toISOString()
}

/** Now, or just after the last change when that is not before now, so no two changes have the same time. */
export function changeTime(clock: Clock, last: string | null): string {
  const now = isoNow(clock)
  if (last === null || last < now) return now
  return new Date(Date.parse(last) + 1).toISOString()
}
