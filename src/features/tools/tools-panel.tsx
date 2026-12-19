import { useMemo } from 'react'

import { AppMenuBar } from '@/features/app/app-menu-bar'
import { FloatingPanel } from '@/features/tools/floating-panel'
import { ExportOptions } from '@/features/export/export-options'
import { LutExportOptions } from '@/features/luts/lut-export-options'
import { StepOptions } from '@/features/tools/step-options'
import { DOCUMENT_TOOLS, ToolTabs, shownTool } from '@/features/tools/tool-tabs'
import { layerToolById } from '@/features/layer-tools/layer-tool'
import {
  layerToolsFor,
  targetToolIds,
} from '@/features/layer-tools/layer-target'
import { useLayerTarget } from '@/features/layer-tools/use-layer-target'
import type { LayerToolEntry } from '@/features/layer-tools/layer-tool'
import { LayerToolOptions } from '@/features/layer-tools/layer-tool-options'
import { ToolsBrowser } from '@/features/tools/tools-browser'
import { TabsContent } from '@/components/ui/tabs'
import type { AiCatalogues } from '@/features/ai/ai-defaults'
import type { AiToolSummary } from '@/features/ai/ai-tools'
import { DocumentInfo } from '@/features/documents/document-info'
import { NavigatorPanel } from '@/features/viewport/navigator-panel'
import { ResultsPanel } from '@/features/results/results-panel'
import { Tool, useUiStore } from '@/store/ui-store'

interface ToolsPanelProps {
  documentId: string
  tools: ReadonlyArray<AiToolSummary>
  catalogues: AiCatalogues
  /** The layer tools of the toolbar beside the canvas, whose picked tool the Tool options tab shows. */
  layerTools: ReadonlyArray<LayerToolEntry>
}

/** The tabs with nothing to show: Options with no step selected, Tool options with no layer tool picked. */
function disabledTabs(hasStep: boolean, hasLayerTool: boolean): Tool[] {
  const disabled: Tool[] = []
  if (!hasStep) disabled.push(Tool.Options)
  if (!hasLayerTool) disabled.push(Tool.ToolOptions)
  return disabled
}

export function ToolsPanel({
  documentId,
  tools,
  catalogues,
  layerTools,
}: ToolsPanelProps): React.JSX.Element {
  const activeTool = useUiStore((state) => state.activeTool)
  const setActiveTool = useUiStore((state) => state.setActiveTool)
  const hasSelectedStep = useUiStore(
    (state) => state.selectedSteps[documentId] !== undefined,
  )
  const target = useLayerTarget(documentId)
  const picked = useUiStore((state) => state.layerTool)
  const layerTool = useMemo(
    () =>
      layerToolById(layerToolsFor(layerTools, targetToolIds(target)), picked),
    [layerTools, target, picked],
  )
  const disabled = useMemo(
    () => disabledTabs(hasSelectedStep, layerTool !== undefined),
    [hasSelectedStep, layerTool],
  )
  const shown = shownTool(DOCUMENT_TOOLS, activeTool, disabled)

  return (
    <FloatingPanel
      label="Tools"
      className="w-80"
      menu={<AppMenuBar documentId={documentId} />}
    >
      <ToolTabs
        tools={DOCUMENT_TOOLS}
        shown={shown}
        disabled={disabled}
        onChange={setActiveTool}
      >
        <TabsContent
          value={Tool.Tools}
          className="min-w-0 overflow-hidden data-[state=active]:flex data-[state=active]:flex-col"
        >
          <ToolsBrowser
            documentId={documentId}
            tools={tools}
            catalogues={catalogues}
          />
        </TabsContent>
        <TabsContent value={Tool.Options} className="min-w-0 overflow-y-auto">
          <StepOptions documentId={documentId} catalogues={catalogues} />
        </TabsContent>
        <TabsContent
          value={Tool.ToolOptions}
          className="min-w-0 overflow-y-auto"
        >
          <LayerToolOptions
            documentId={documentId}
            tool={layerTool}
            target={target}
          />
        </TabsContent>
        <TabsContent value={Tool.Export} className="min-w-0 overflow-y-auto">
          <ExportOptions documentId={documentId} />
          <LutExportOptions documentId={documentId} />
        </TabsContent>
        <TabsContent value={Tool.Results} className="min-w-0 overflow-y-auto">
          <ResultsPanel documentId={documentId} />
        </TabsContent>
        <TabsContent value={Tool.Document} className="min-w-0 overflow-y-auto">
          <DocumentInfo documentId={documentId} />
        </TabsContent>
        <TabsContent value={Tool.Navigator} className="min-w-0 overflow-y-auto">
          <NavigatorPanel documentId={documentId} />
        </TabsContent>
      </ToolTabs>
    </FloatingPanel>
  )
}
