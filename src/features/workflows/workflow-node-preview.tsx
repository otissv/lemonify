import { Canvas } from '@/features/documents/canvas'
import { PreviewStatus } from '@/features/documents/document-render'
import { PictureSourceKind } from '@/features/documents/picture-source'
import type { PictureSource } from '@/features/documents/picture-source'
import type { PictureSize } from '@/features/pipeline/canvas'
import {
  drawsInBrowser,
  useEngineStatus,
} from '@/features/render-engine/use-render-engine'
import {
  ActualSizeButton,
  FitButton,
  ScreenSizeButton,
  PanButtons,
  ViewToolbar,
  ViewToolbarDivider,
} from '@/features/viewport/view-toolbar'
import { ZoomControl } from '@/features/viewport/zoom-control'
import { useWorkflowEnginePreview } from '@/features/workflows/use-workflow-engine-preview'
import {
  NodePreviewStatus,
  useWorkflowNodePreview,
} from '@/features/workflows/use-workflow-node-preview'
import { cn } from '@/lib/utils'

interface WorkflowNodePreviewProps {
  workflowId: string
  /** The diagram node whose picture is shown: a step, or the canvas, inputs or output. */
  nodeId: string
  /** What the picture is of, for its text alternative. */
  name: string
}

const NO_PICTURE = 'This step has no picture yet.'

interface PreviewState {
  status: NodePreviewStatus
  error: string | undefined
}

function PreviewNotice({
  preview,
  over,
}: {
  preview: PreviewState
  /** A picture is shown under the notice, so it sits in a corner instead of the middle. */
  over: boolean
}): React.JSX.Element | null {
  const placed = over
    ? 'absolute top-2 left-2 rounded-sm bg-background/80 px-2 py-1 text-body-sm'
    : 'absolute inset-0 flex items-center justify-center p-6 text-center text-body-md'
  switch (preview.status) {
    case NodePreviewStatus.Ready:
      return null
    case NodePreviewStatus.Rendering:
      return (
        <p role="status" className={cn(placed, 'text-muted-foreground')}>
          Rendering…
        </p>
      )
    case NodePreviewStatus.None:
      return <p className={cn(placed, 'text-muted-foreground')}>{NO_PICTURE}</p>
    case NodePreviewStatus.Failed:
      return (
        <p role="alert" className={cn(placed, 'text-destructive')}>
          {preview.error}
        </p>
      )
  }
}

interface ShownPicture {
  source: PictureSource
  size: PictureSize
}

/** The picture on the canvas, its notice over it, and the view's toolbar. */
function NodePreviewView({
  workflowId,
  name,
  picture,
  preview,
}: {
  workflowId: string
  name: string
  picture: ShownPicture | undefined
  preview: PreviewState
}): React.JSX.Element {
  return (
    <div data-slot="workflow-node-preview" className="flex size-full flex-col">
      <div className="relative min-h-0 flex-1">
        {picture !== undefined && (
          <Canvas
            id={workflowId}
            picture={picture.source}
            name={name}
            width={picture.size.width}
            height={picture.size.height}
          />
        )}
        <PreviewNotice preview={preview} over={picture !== undefined} />
      </div>
      <ViewToolbar label="Preview view">
        <ZoomControl documentId={workflowId} className="w-56" />
        <ViewToolbarDivider />
        <FitButton documentId={workflowId} />
        <ActualSizeButton documentId={workflowId} />
        <ScreenSizeButton documentId={workflowId} />
        <ViewToolbarDivider />
        <PanButtons documentId={workflowId} />
      </ViewToolbar>
    </div>
  )
}

/** The node's picture as the server makes it, while no browser engine draws. */
function ServerNodePreview({
  workflowId,
  nodeId,
  name,
}: WorkflowNodePreviewProps): React.JSX.Element {
  const preview = useWorkflowNodePreview(workflowId, nodeId)
  const { picture } = preview
  return (
    <NodePreviewView
      workflowId={workflowId}
      name={name}
      picture={
        picture === undefined
          ? undefined
          : {
              source: { kind: PictureSourceKind.Url, url: picture.url },
              size: { width: picture.width, height: picture.height },
            }
      }
      preview={preview}
    />
  )
}

const ENGINE_STATUS: Record<PreviewStatus, NodePreviewStatus> = {
  [PreviewStatus.Rendering]: NodePreviewStatus.Rendering,
  [PreviewStatus.Ready]: NodePreviewStatus.Ready,
  [PreviewStatus.Failed]: NodePreviewStatus.Failed,
}

/** The node's picture as the browser engine draws it (decision 37 of the browser preview to-do). */
function EngineNodePreview({
  workflowId,
  nodeId,
  name,
}: WorkflowNodePreviewProps): React.JSX.Element {
  const preview = useWorkflowEnginePreview(workflowId, nodeId, true)
  const { shown } = preview
  return (
    <NodePreviewView
      workflowId={workflowId}
      name={name}
      picture={
        shown === undefined
          ? undefined
          : {
              source: { kind: PictureSourceKind.Frame, of: workflowId, shown },
              size: shown.size,
            }
      }
      preview={{
        status: preview.none
          ? NodePreviewStatus.None
          : ENGINE_STATUS[preview.status],
        error: preview.error,
      }}
    />
  )
}

/**
 * The large picture of one workflow diagram node, on the same canvas a
 * document is edited on, so it can be zoomed and moved around: drawn by the
 * browser engine while one draws, as the document canvas is, else made by
 * the server. The last picture stays while the next one renders.
 */
export function WorkflowNodePreview(
  props: WorkflowNodePreviewProps,
): React.JSX.Element {
  const engine = drawsInBrowser(useEngineStatus())
  return engine ? (
    <EngineNodePreview {...props} />
  ) : (
    <ServerNodePreview {...props} />
  )
}
