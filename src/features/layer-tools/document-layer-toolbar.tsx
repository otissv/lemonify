import { useCallback, useMemo } from 'react'

import {
  LayerToolButton,
  LayerToolbar,
  LayerToolbarSeparator,
} from '@/features/layer-tools/layer-toolbar'
import type { LayerToolDefinition } from '@/features/layer-tools/layer-tool'
import type { PipelineStep } from '@/features/pipeline/pipeline'
import { shownPipeline } from '@/features/pipeline/pipeline-session'
import { findStep } from '@/features/pipeline/pipeline-tree'
import { useUiStore } from '@/store/ui-store'
import { documentSession, usePipelineStore } from '@/store/pipeline-store'

/** The step selected in a document's sidebar, or undefined when none is. */
function useSelectedStep(documentId: string): PipelineStep | undefined {
  const selectedId = useUiStore((state) => state.selectedSteps[documentId])
  const session = usePipelineStore((state) =>
    documentSession(state, documentId),
  )
  return useMemo(() => {
    if (session === undefined || selectedId === undefined) return undefined
    return findStep(shownPipeline(session), selectedId)?.step
  }, [session, selectedId])
}

interface DocumentLayerToolbarProps {
  documentId: string
  tools: ReadonlyArray<LayerToolDefinition>
  /** Buttons that come before the tools, set apart by a line, such as the sidebar's. */
  children?: React.ReactNode
}

/** A document's layer toolbar: every tool, each greyed out with its reason when it does not fit the selected layer. */
export function DocumentLayerToolbar({
  documentId,
  tools,
  children,
}: DocumentLayerToolbarProps): React.JSX.Element {
  const step = useSelectedStep(documentId)
  const picked = useUiStore((state) => state.layerTool)
  const pickLayerTool = useUiStore((state) => state.pickLayerTool)
  const handlePick = useCallback(
    (id: string): void => {
      pickLayerTool(picked === id ? undefined : id)
    },
    [picked, pickLayerTool],
  )

  return (
    <LayerToolbar>
      {children !== undefined && (
        <>
          {children}
          <LayerToolbarSeparator />
        </>
      )}
      {tools.map((tool) => (
        <LayerToolButton
          key={tool.id}
          id={tool.id}
          label={tool.label}
          Icon={tool.Icon}
          picked={picked === tool.id}
          unusableReason={tool.unusableReason(step)}
          onPick={handlePick}
        />
      ))}
    </LayerToolbar>
  )
}
