import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { SurfaceLayout } from '@/features/documents/surface-layout'
import { StepViewPart } from '@/features/overlay/step-view'
import {
  FRAME_ATTRIBUTE,
  INITIAL_ENGINE_SURFACE_STATE,
  surfaceShows,
  useEngineSurfaceStore,
} from '@/store/engine-surface-store'
import type { SurfaceShowing } from '@/store/engine-surface-store'

function layout(key: string): SurfaceLayout {
  return {
    key,
    level: 0,
    drawn: { width: 100, height: 80 },
    area: { left: 0, top: 0, width: 100, height: 80 },
  }
}

function showing(of: string, key = 'whole'): SurfaceShowing {
  return { of, layout: layout(key), view: undefined, keys: new Set(['tile']) }
}

/** Stands for the part of a canvas an engine draws on. */
const OFFSCREEN = {} as OffscreenCanvas

function store() {
  return useEngineSurfaceStore.getState()
}

beforeEach(() => {
  useEngineSurfaceStore.setState(INITIAL_ENGINE_SURFACE_STATE)
  HTMLCanvasElement.prototype.transferControlToOffscreen = vi.fn(
    () => OFFSCREEN,
  )
})

afterEach(() => {
  Reflect.deleteProperty(
    HTMLCanvasElement.prototype,
    'transferControlToOffscreen',
  )
})

describe('the engine’s canvas on the page (decision 41 of the browser preview to-do)', () => {
  it('makes a new canvas for each engine about to start, and hands over the part the engine draws on', () => {
    expect(store().take()).toBe(OFFSCREEN)
    const first = store().element
    expect(first).toBeInstanceOf(HTMLCanvasElement)
    store().take()
    expect(store().element).not.toBe(first)
  })

  it('has none to give where the browser cannot hand a canvas to a worker', () => {
    Reflect.deleteProperty(
      HTMLCanvasElement.prototype,
      'transferControlToOffscreen',
    )
    expect(store().take()).toBeUndefined()
    expect(store().element).toBeUndefined()
  })

  it('shows nothing on a canvas just made, whatever the one before showed', () => {
    store().take()
    store().setCanvasSize({ width: 1024, height: 1024 })
    store().drew(showing('doc'))
    store().reveal('doc', 'whole')
    store().take()
    expect(store()).toMatchObject({
      canvas: undefined,
      showing: undefined,
      visible: false,
    })
  })

  it('goes to the first picture whose place on the page opened, and to the next when that one closes', () => {
    store().claim('doc')
    store().claim('other')
    expect(store().claims[0]).toBe('doc')
    store().release('doc')
    expect(store().claims).toEqual(['other'])
    store().release('gone')
    expect(store().claims).toEqual(['other'])
  })

  it('is hidden until what it shows is revealed, and stays visible while each frame is laid out the same', () => {
    store().drew(showing('doc'))
    expect(store().visible).toBe(false)
    store().reveal('doc', 'whole')
    expect(store().visible).toBe(true)
    store().drew(showing('doc'))
    expect(store().visible).toBe(true)
  })

  it('is hidden again when it is laid out another way, shows another picture or another step picture', () => {
    for (const next of [
      showing('doc', 'part'),
      showing('other'),
      {
        ...showing('doc'),
        view: { stepId: 'step', part: StepViewPart.Output },
      },
    ]) {
      store().drew(showing('doc'))
      store().reveal('doc', 'whole')
      store().drew(next)
      expect(store().visible).toBe(false)
    }
  })

  it('is not revealed for a layout it no longer shows', () => {
    store().drew(showing('doc', 'part'))
    store().reveal('doc', 'whole')
    store().reveal('other', 'part')
    expect(store().visible).toBe(false)
  })

  it('counts each frame drawn on it, and says the count on the canvas', () => {
    store().take()
    store().drew(showing('doc'))
    store().drew(showing('doc'))
    expect(store().frames).toBe(2)
    expect(store().element?.getAttribute(FRAME_ATTRIBUTE)).toBe('2')
  })

  it('remembers the layout the engine could not show until it shows one, and shows nothing meanwhile', () => {
    store().drew(showing('doc'))
    store().reveal('doc', 'whole')
    store().refuse('huge')
    expect(store()).toMatchObject({
      showing: undefined,
      visible: false,
      refused: 'huge',
    })
    store().drew(showing('doc'))
    expect(store().refused).toBeUndefined()
  })

  it('shows nothing once cleared, and has no canvas once no engine draws on it', () => {
    store().take()
    store().claim('doc')
    store().drew(showing('doc'))
    store().reveal('doc', 'whole')
    store().clear()
    expect(store()).toMatchObject({ showing: undefined, visible: false })
    expect(store().element).toBeDefined()
    store().reset()
    expect(store().element).toBeUndefined()
    expect(store().claims).toEqual(['doc'])
  })

  it('says whether it shows a layout of a picture', () => {
    store().drew(showing('doc'))
    expect(surfaceShows(store(), 'doc', 'whole', undefined)).toBe(true)
    expect(surfaceShows(store(), 'doc', 'part', undefined)).toBe(false)
    expect(surfaceShows(store(), 'other', 'whole', undefined)).toBe(false)
    expect(
      surfaceShows(store(), 'doc', 'whole', {
        stepId: 'step',
        part: StepViewPart.Output,
      }),
    ).toBe(false)
  })
})
