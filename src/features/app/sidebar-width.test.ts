import { describe, expect, it } from 'vitest'

import {
  DEFAULT_SIDEBAR_WIDTH,
  MAX_SIDEBAR_WIDTH,
  MIN_SIDEBAR_WIDTH,
  SIDEBAR_WIDTH_STEP,
  clampSidebarWidth,
  draggedSidebarWidth,
  keyedSidebarWidth,
} from '@/features/app/sidebar-width'

describe('clampSidebarWidth', () => {
  it('keeps a width between the smallest and the largest, in whole pixels', () => {
    expect(clampSidebarWidth(300.6)).toBe(301)
    expect(clampSidebarWidth(10)).toBe(MIN_SIDEBAR_WIDTH)
    expect(clampSidebarWidth(5000)).toBe(MAX_SIDEBAR_WIDTH)
  })

  it('gives the default for a width that is not a number', () => {
    expect(clampSidebarWidth(Number.NaN)).toBe(DEFAULT_SIDEBAR_WIDTH)
  })
})

describe('draggedSidebarWidth', () => {
  it('grows as the edge is dragged left, since the sidebar is on the right', () => {
    expect(draggedSidebarWidth(256, 1000, 900)).toBe(356)
    expect(draggedSidebarWidth(256, 1000, 1100)).toBe(MIN_SIDEBAR_WIDTH)
    expect(draggedSidebarWidth(256, 1000, 0)).toBe(MAX_SIDEBAR_WIDTH)
  })
})

describe('keyedSidebarWidth', () => {
  it('widens with the left arrow, narrows with the right, and jumps to the ends with Home and End', () => {
    expect(keyedSidebarWidth(256, 'ArrowLeft')).toBe(256 + SIDEBAR_WIDTH_STEP)
    expect(keyedSidebarWidth(256, 'ArrowRight')).toBe(256 - SIDEBAR_WIDTH_STEP)
    expect(keyedSidebarWidth(256, 'Home')).toBe(MIN_SIDEBAR_WIDTH)
    expect(keyedSidebarWidth(256, 'End')).toBe(MAX_SIDEBAR_WIDTH)
    expect(keyedSidebarWidth(MAX_SIDEBAR_WIDTH, 'ArrowLeft')).toBe(
      MAX_SIDEBAR_WIDTH,
    )
  })

  it('is undefined for any other key', () => {
    expect(keyedSidebarWidth(256, 'Enter')).toBeUndefined()
  })
})
