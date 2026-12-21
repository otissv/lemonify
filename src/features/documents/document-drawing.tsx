import { useBrowserPlanning } from '@/features/documents/use-browser-plan'
import { useEnginePreview } from '@/features/documents/use-engine-preview'
import { usePreviewLoading } from '@/features/pipeline/use-preview'
import { EngineStatus } from '@/features/render-engine/engine-kind'

interface DocumentDrawingProps {
  id: string
  /** What draws the canvas: a browser engine, or the server previews. */
  engine: EngineStatus
}

/**
 * Keeps a document's picture drawn: plans it for the browser, has the
 * engine draw it, or asks the server for its preview when no engine runs.
 * It shows nothing itself. It is a component of its own because it listens
 * to everything that changes the picture, the stroke being drawn among
 * them, which changes at every move of the pen: listening from the page
 * drew the whole page again at each move, menus and panels included, which
 * took the main thread longer than a frame.
 */
export function DocumentDrawing({ id, engine }: DocumentDrawingProps): null {
  usePreviewLoading(id, engine === EngineStatus.Server)
  useEnginePreview(id, engine)
  useBrowserPlanning(id)
  return null
}
