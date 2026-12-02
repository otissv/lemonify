import type {
  Area,
  LeveledPicture,
  LevelPicture,
} from '@/features/render-engine/pictures/level-picture'
import {
  areaName,
  levelSize,
} from '@/features/render-engine/pictures/level-picture'

/** A picture for tests of what reads it: each region drawn of it is a node named by the area, and every area asked for is kept. */
export interface RecordingPicture extends LevelPicture {
  readonly asked: Area[]
}

/** The key the recording picture gives a region of it. */
export function recordedKey(name: string, area: Area): string {
  return `${name}:${areaName(area)}`
}

export function recordingPicture(
  name: string,
  drawn: { width: number; height: number },
  size: { width: number; height: number } = drawn,
): RecordingPicture {
  const asked: Area[] = []
  return {
    size,
    drawn,
    asked,
    region(area) {
      asked.push(area)
      return {
        nodes: [],
        drawn: {
          key: recordedKey(name, area),
          width: area.width,
          height: area.height,
        },
      }
    },
  }
}

/** A picture for tests that can be drawn at any level, each level a recording picture; the levels asked for are kept. */
export interface RecordingLeveledPicture extends LeveledPicture {
  readonly levels: number[]
}

export function recordingLeveledPicture(
  name: string,
  size: { width: number; height: number },
): RecordingLeveledPicture {
  const levels: number[] = []
  return {
    size,
    levels,
    at(level) {
      levels.push(level)
      return recordingPicture(`${name}@${level}`, levelSize(size, level), size)
    },
  }
}
