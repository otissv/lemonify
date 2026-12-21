import type { LayerToolOverlayProps } from '@/features/layer-tools/layer-tool'
import { usePreview } from '@/features/pipeline/use-preview'
import { portraitFocusAt } from '@/features/portrait-focus/portrait-focus-functions'
import { errorMessage } from '@/lib/error-message'
import { useUiStore } from '@/store/ui-store'

const FAILED = 'The focus could not be set there.'

/**
 * Portrait focus's Focus tool on the canvas (AI tools decision 27): a click
 * asks the core to set the focus to the step's depth at that point of the
 * canvas, as one change that reaches every open tab.
 */
export function FocusOverlay({
  documentId,
  step,
}: LayerToolOverlayProps): React.JSX.Element | null {
  const preview = usePreview(documentId)
  if (preview === undefined) return null
  const { canvas } = preview.pipeline
  const stepId = step.id

  function handlePointerDown(event: React.PointerEvent<HTMLElement>): void {
    if (event.button !== 0 || !event.isPrimary) return
    event.stopPropagation()
    event.preventDefault()
    const rect = event.currentTarget.getBoundingClientRect()
    const x = ((event.clientX - rect.left) / rect.width) * canvas.width
    const y = ((event.clientY - rect.top) / rect.height) * canvas.height
    if (x < 0 || y < 0 || x >= canvas.width || y >= canvas.height) return
    portraitFocusAt({ data: { documentId, stepId, x, y } }).catch(
      (error: unknown) => {
        useUiStore.getState().setLiveNotice(errorMessage(error, FAILED))
      },
    )
  }

  return (
    <div
      role="application"
      aria-label="Click what to focus on"
      data-slot="focus-overlay"
      className="pointer-events-auto absolute inset-0 cursor-crosshair touch-none"
      onPointerDown={handlePointerDown}
    />
  )
}
