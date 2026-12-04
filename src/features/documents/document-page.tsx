import { useEffect } from 'react'

import type { AiCatalogues } from '@/features/ai/ai-defaults'
import type { AiToolSummary } from '@/features/ai/ai-tools'
import { DocumentView } from '@/features/documents/document-view'
import { DocumentNotices } from '@/features/documents/document-notices'
import { DocumentDrawing } from '@/features/documents/document-drawing'
import { useBrowserPlanned } from '@/features/documents/use-browser-plan'
import { Page } from '@/features/keybindings/actions'
import { KeyBindings } from '@/features/keybindings/key-bindings'
import { MenuPanel } from '@/features/app/menu-panel'
import { useRenderEngine } from '@/features/render-engine/use-render-engine'
import { ToolsPanel } from '@/features/tools/tools-panel'
import { DocumentLayerToolbar } from '@/features/layer-tools/document-layer-toolbar'
import { SidebarToggle } from '@/features/app/sidebar-toggle'
import { LAYER_TOOLS } from '@/features/layer-tools/document-layer-tools'
import { useUiStore } from '@/store/ui-store'
import { documentSession, usePipelineStore } from '@/store/pipeline-store'

interface DocumentPageProps {
  id: string
  tools: ReadonlyArray<AiToolSummary>
  catalogues: AiCatalogues
}

export function DocumentPage({
  id,
  tools,
  catalogues,
}: DocumentPageProps): React.JSX.Element {
  const loaded = usePipelineStore(
    (state) => documentSession(state, id) !== undefined,
  )
  const visitDocument = useUiStore((state) => state.visitItem)
  const engine = useRenderEngine()
  const plan = useBrowserPlanned(id)?.plan

  useEffect(() => {
    visitDocument(id)
  }, [id, visitDocument])

  return (
    <div
      className="flex size-full"
      data-render-engine={engine}
      data-browser-plan={plan?.start.kind ?? 'planning'}
    >
      <div
        data-slot="tools-panel-bounds"
        className="relative h-full min-w-0 flex-1"
      >
        <DocumentDrawing id={id} engine={engine} />
        <DocumentView id={id} layerTools={LAYER_TOOLS} />
        <KeyBindings
          page={Page.Document}
          documentId={id}
          catalogues={catalogues}
        />
        {loaded ? (
          <>
            <DocumentNotices documentId={id} />
            <ToolsPanel
              documentId={id}
              tools={tools}
              catalogues={catalogues}
              layerTools={LAYER_TOOLS}
            />
          </>
        ) : (
          <MenuPanel />
        )}
      </div>
      <DocumentLayerToolbar documentId={id} tools={LAYER_TOOLS}>
        <SidebarToggle />
      </DocumentLayerToolbar>
    </div>
  )
}
