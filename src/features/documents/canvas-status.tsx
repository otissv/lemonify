import { RiLoader4Line } from '@remixicon/react'

import { PreviewStatus } from '@/features/documents/document-render'
import { usePreview } from '@/features/pipeline/use-preview'
import { JobState } from '@/server/jobs/job-types'
import { usePipelineStore } from '@/store/pipeline-store'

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
      Rendering…
    </p>
  )
}

const GENERATING: ReadonlySet<string> = new Set([
  'starting',
  JobState.Waiting,
  JobState.Running,
])

/** A loading icon while an AI step runs; the steps above it stay live and can still be changed (decision 6 of the browser preview to-do). */
export function AiGeneratingBadge({
  documentId,
}: BadgeProps): React.JSX.Element | null {
  const generating = usePipelineStore((state) => {
    const run = state.aiRuns[documentId]
    return run !== undefined && GENERATING.has(run.state)
  })
  if (!generating) return null
  return (
    <p role="status" data-slot="ai-generating-badge" className={BADGE}>
      <RiLoader4Line aria-hidden="true" className="size-4 animate-spin" />
      The AI is generating…
    </p>
  )
}
