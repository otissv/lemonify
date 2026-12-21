import { RiLoader4Line } from '@remixicon/react'
import { useEffect, useRef, useState } from 'react'

import { PreviewStatus } from '@/features/documents/document-render'
import type { EngineFrame } from '@/features/documents/document-render'
import {
  DRAW_STEPS,
  DrawStep,
  drawTimings,
} from '@/features/documents/draw-timings'
import type { DrawSteps } from '@/features/documents/draw-timings'
import { FrameRateMeter } from '@/features/documents/frame-rate'
import { PictureSourceKind } from '@/features/documents/picture-source'
import type { PictureSource } from '@/features/documents/picture-source'
import { useLayerTarget } from '@/features/layer-tools/use-layer-target'
import { MaskTintControl } from '@/features/masks/mask-tint-control'
import { MaskViewOptions } from '@/features/masks/mask-view-options'
import { usePreview } from '@/features/pipeline/use-preview'
import { EngineStatus } from '@/features/render-engine/engine-kind'
import { useEngineStatus } from '@/features/render-engine/use-render-engine'
import { JobState } from '@/server/jobs/job-types'
import { useBrowserPictureStore } from '@/store/browser-picture-store'
import { useEngineSurfaceStore } from '@/store/engine-surface-store'
import { usePipelineStore } from '@/store/pipeline-store'
import { useToolRunStore } from '@/store/tool-run-store'
import { PERCENT } from '@/lib/numbers'

const BADGE =
  'flex items-center gap-1.5 rounded-full border border-border bg-card/90 px-2.5 py-1 text-caption text-muted-foreground shadow-xs'

interface CanvasBadgesProps {
  children: React.ReactNode
}

/** Where the canvas says things about its picture: over its bottom left corner, out of the way of the picture's tools. */
export function CanvasBadges({
  children,
}: CanvasBadgesProps): React.JSX.Element {
  return (
    <div
      data-slot="canvas-badges"
      className="pointer-events-none absolute bottom-3 left-3 z-10 flex flex-col items-start gap-2"
    >
      {children}
    </div>
  )
}

interface BadgeProps {
  documentId: string
}

/** Says the picture on screen is not up to date yet: the server is still making its part (decision 5 of the browser preview to-do). */
export function RenderingBadge({
  documentId,
}: BadgeProps): React.JSX.Element | null {
  const preview = usePreview(documentId)
  if (preview?.picture === undefined) return null
  if (preview.status !== PreviewStatus.Rendering) return null
  return (
    <p role="status" data-slot="rendering-badge" className={BADGE}>
      Updating…
    </p>
  )
}

/** Says Quick Mask is on (masks decision 13): the mask tools paint the selected pixel layer's selection, white selecting and black taking away; Q turns it off. */
export function QuickMaskBadge({
  documentId,
}: BadgeProps): React.JSX.Element | null {
  const target = useLayerTarget(documentId)
  if (target?.kind !== 'mask' || target.of !== 'selection') return null
  return (
    <p role="status" data-slot="quick-mask-badge" className={BADGE}>
      Quick Mask: painting the selection
    </p>
  )
}

/** The switch between the mask tinted over the picture and the mask alone, on the canvas while a mask is edited, with or without a tool picked (masks section 6). */
export function MaskViewBadge({
  documentId,
}: BadgeProps): React.JSX.Element | null {
  const target = useLayerTarget(documentId)
  if (target?.kind !== 'mask') return null
  return (
    <div data-slot="mask-view-badge" className={`${BADGE} pointer-events-auto`}>
      <MaskViewOptions documentId={documentId} />
      <MaskTintControl />
    </div>
  )
}

const GENERATING: ReadonlySet<string> = new Set([
  'starting',
  JobState.Waiting,
  JobState.Running,
])

/** A loading icon while an AI step or tool runs, with how far a tool has got; the steps above it stay live and can still be changed (decision 6 of the browser preview to-do). */
export function AiGeneratingBadge({
  documentId,
}: BadgeProps): React.JSX.Element | null {
  const generating = usePipelineStore((state) => {
    const run = state.aiRuns[documentId]
    return run !== undefined && GENERATING.has(run.state)
  })
  const toolRun = useToolRunStore((state) =>
    Object.values(state.runs).find((run) => run?.documentId === documentId),
  )
  if (!generating && toolRun === undefined) return null
  return (
    <p role="status" data-slot="ai-generating-badge" className={BADGE}>
      <RiLoader4Line aria-hidden="true" className="size-4 animate-spin" />
      {toolRun === undefined
        ? 'Generating…'
        : `${toolRun.label}… ${Math.round(toolRun.fraction * PERCENT)}%`}
    </p>
  )
}

/** How often the frame rate badge reads its meter again. */
const FRAME_RATE_REFRESH_MS = 250

const ENGINE_NAMES: Readonly<Record<EngineStatus, string>> = {
  [EngineStatus.Starting]: 'Starting',
  [EngineStatus.WebGpu]: 'WebGPU',
  [EngineStatus.WebGl2]: 'WebGL 2',
  [EngineStatus.Server]: 'Server',
}

/** Notes each new frame the engine draws of `of`, as tiles from the one the store has now on, and on its own canvas on the page, until the returned function is called. */
function countFrames(of: string, meter: FrameRateMeter): () => void {
  let counted: EngineFrame | undefined
  const count = (): void => {
    const frame = useBrowserPictureStore.getState().engineFrames[of]
    if (frame === undefined || frame === counted) return
    counted = frame
    meter.record(performance.now())
  }
  count()
  const stopTiles = useBrowserPictureStore.subscribe(count)
  let shown = useEngineSurfaceStore.getState().frames
  const stopSurface = useEngineSurfaceStore.subscribe(({ frames, showing }) => {
    if (frames === shown) return
    shown = frames
    if (showing?.of === of) meter.record(performance.now())
  })
  return () => {
    stopTiles()
    stopSurface()
  }
}

/**
 * Counts each new picture the canvas shows, and reads the rate a few times a
 * second, so it falls when nothing changes. An image is a new picture when
 * its address is; the engine's frames are counted as the store is given
 * them, since React draws nothing again for one (decision 41 of the browser
 * preview to-do).
 */
function useFrameRate(picture: PictureSource): number {
  const meter = useRef(new FrameRateMeter())
  const [rate, setRate] = useState(0)
  const url = picture.kind === PictureSourceKind.Url ? picture.url : undefined
  const of = picture.kind === PictureSourceKind.Frame ? picture.of : undefined

  useEffect(() => {
    if (url === undefined) return
    const now = performance.now()
    meter.current.record(now)
    setRate(meter.current.rate(now))
  }, [url])

  useEffect(() => {
    if (of === undefined) return
    const stop = countFrames(of, meter.current)
    setRate(meter.current.rate(performance.now()))
    return stop
  }, [of])

  useEffect(() => {
    const timer = setInterval(() => {
      setRate(meter.current.rate(performance.now()))
    }, FRAME_RATE_REFRESH_MS)
    return () => {
      clearInterval(timer)
    }
  }, [])

  return rate
}

interface FrameRateBadgeProps {
  /** The picture the canvas shows; each new one counts as a frame. */
  picture: PictureSource
}

/** While debugging: how many pictures the canvas showed in the last second, and what drew them. */
export function FrameRateBadge({
  picture,
}: FrameRateBadgeProps): React.JSX.Element {
  const rate = useFrameRate(picture)
  const engine = useEngineStatus()
  return (
    <p
      role="status"
      data-slot="frame-rate-badge"
      className={`${BADGE} tabular-nums`}
    >
      {rate} fps · {ENGINE_NAMES[engine]}
    </p>
  )
}

const DRAW_STEP_NAMES: Readonly<Record<DrawStep, string>> = {
  [DrawStep.Sizes]: 'sizes',
  [DrawStep.Plan]: 'plan',
  [DrawStep.Send]: 'send',
  [DrawStep.Check]: 'check',
  [DrawStep.Draw]: 'draw',
  [DrawStep.ReadBack]: 'read back',
  [DrawStep.Show]: 'show',
}

/** Reads the averages of the draws timed a few times a second. */
function useDrawTimings(): DrawSteps | undefined {
  const [averages, setAverages] = useState(() => drawTimings.averages())

  useEffect(() => {
    const timer = setInterval(() => {
      setAverages(drawTimings.averages())
    }, FRAME_RATE_REFRESH_MS)
    return () => {
      clearInterval(timer)
    }
  }, [])

  return averages
}

/** While debugging: how long each step of drawing the canvas took, in milliseconds, on average over the latest draws (`draw-timings.ts`). Nothing until a draw has been timed. */
export function DrawTimingBadge(): React.JSX.Element | null {
  const averages = useDrawTimings()
  if (averages === undefined) return null
  const steps = DRAW_STEPS.map(
    (step) => `${DRAW_STEP_NAMES[step]} ${Math.round(averages[step])}`,
  )
  return (
    <p
      role="status"
      data-slot="draw-timing-badge"
      className={`${BADGE} tabular-nums`}
    >
      {steps.join(' · ')} ms
    </p>
  )
}
