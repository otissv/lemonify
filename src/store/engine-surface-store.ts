import { create } from 'zustand'

import type { SurfaceLayout } from '@/features/documents/surface-layout'
import { sameStepView } from '@/features/overlay/step-view'
import type { StepView } from '@/features/overlay/step-view'
import type { TextureSize } from '@/features/render-engine/renderer'

/** What the engine's canvas shows. */
export interface SurfaceShowing {
  /** The document or workflow whose picture it is. */
  of: string
  layout: SurfaceLayout
  /** The step picture it is, or undefined when it is the whole document. */
  view: StepView | undefined
  /** The keys of the pictures on it, which the engine keeps for as long as it shows them. */
  keys: ReadonlySet<string>
}

interface EngineSurfaceData {
  /** The canvas of the page the running engine draws on: a new one for each engine started, since a canvas serves one engine. */
  element: HTMLCanvasElement | undefined
  /** How big the engine made that canvas, in its own pixels. */
  canvas: TextureSize | undefined
  /** The pictures whose place on the page is open to take the canvas, the first first: it is the one that has it. */
  claims: ReadonlyArray<string>
  showing: SurfaceShowing | undefined
  /** Whether the page shows the canvas yet: only once what it shows has reached the screen. */
  visible: boolean
  /** How many frames were drawn on the canvas since the page loaded. */
  frames: number
  /** The key of the layout the engine last could not show, which is not asked for again. */
  refused: string | undefined
}

interface EngineSurfaceActions {
  /** Makes a new canvas for an engine about to start and hands over the part of it the engine draws on; undefined where the browser has none to give. Nothing is shown on it yet. */
  take: () => OffscreenCanvas | undefined
  setCanvasSize: (size: TextureSize) => void
  /** Says the place on the page of `of`'s picture is open. */
  claim: (of: string) => void
  release: (of: string) => void
  /** Says what the engine just drew on the canvas. It stays visible while it is laid out as before, and is hidden until revealed otherwise. */
  drew: (showing: SurfaceShowing) => void
  /** Shows the canvas on the page, if it still shows this layout of this picture. */
  reveal: (of: string, layout: string) => void
  /** Says the engine could not show this layout, and shows nothing. */
  refuse: (layout: string) => void
  /** Says the canvas shows nothing any more. */
  clear: () => void
  /** Says no engine draws on the canvas any more. */
  reset: () => void
}

export type EngineSurfaceState = EngineSurfaceData & EngineSurfaceActions

const NOTHING_SHOWN = {
  canvas: undefined,
  showing: undefined,
  visible: false,
  refused: undefined,
} as const

export const INITIAL_ENGINE_SURFACE_STATE: Readonly<EngineSurfaceData> = {
  element: undefined,
  claims: [],
  frames: 0,
  ...NOTHING_SHOWN,
}

/** Where the canvas says how many frames were drawn on it, for what counts the frames the page shows from outside it, such as the benchmark. */
export const FRAME_ATTRIBUTE = 'data-frame'

/** Whether the canvas shows this layout of this picture now. */
export function surfaceShows(
  state: Pick<EngineSurfaceData, 'showing'>,
  of: string,
  layout: string,
  view: StepView | undefined,
): boolean {
  const { showing } = state
  return (
    showing !== undefined &&
    showing.of === of &&
    showing.layout.key === layout &&
    sameStepView(showing.view, view)
  )
}

/** A canvas element and the part of it an engine draws on, where the browser can hand that part to a worker. */
function newCanvas():
  | { element: HTMLCanvasElement; offscreen: OffscreenCanvas }
  | undefined {
  if (typeof document === 'undefined') return undefined
  const element = document.createElement('canvas')
  if (typeof element.transferControlToOffscreen !== 'function') return undefined
  return { element, offscreen: element.transferControlToOffscreen() }
}

/**
 * The engine's own canvas on the page (decision 41 of the browser preview
 * to-do). The engine draws the sharp tiles of the picture on screen straight
 * on it, so a frame reaches the screen without being read back, which is
 * what kept Firefox from 60 frames a second. There is one, since an engine
 * draws on one canvas: the canvas of the document on screen takes it, and
 * anything else that shows a picture, such as the Navigator, shows the
 * frames read back for it.
 */
export const useEngineSurfaceStore = create<EngineSurfaceState>()(
  (set, get) => ({
    ...INITIAL_ENGINE_SURFACE_STATE,
    take: () => {
      const made = newCanvas()
      set({ element: made?.element, ...NOTHING_SHOWN })
      return made?.offscreen
    },
    setCanvasSize: (size) => {
      set({ canvas: size })
    },
    claim: (of) => {
      set(({ claims }) => ({ claims: [...claims, of] }))
    },
    release: (of) => {
      set(({ claims }) => {
        const at = claims.indexOf(of)
        if (at === -1) return {}
        return { claims: claims.filter((_, index) => index !== at) }
      })
    },
    drew: (showing) => {
      const frames = get().frames + 1
      get().element?.setAttribute(FRAME_ATTRIBUTE, String(frames))
      set((state) => ({
        showing,
        frames,
        refused: undefined,
        visible:
          state.visible &&
          surfaceShows(state, showing.of, showing.layout.key, showing.view),
      }))
    },
    reveal: (of, layout) => {
      set((state) =>
        state.showing?.of === of && state.showing.layout.key === layout
          ? { visible: true }
          : {},
      )
    },
    refuse: (layout) => {
      set({ showing: undefined, visible: false, refused: layout })
    },
    clear: () => {
      set({ showing: undefined, visible: false })
    },
    reset: () => {
      set({ element: undefined, ...NOTHING_SHOWN })
    },
  }),
)
