import { useCallback } from 'react'

import { useActionHint } from '@/features/keybindings/use-action-hint'
import {
  LayerToolButton,
  LayerToolGroupButton,
  LayerToolbar,
  LayerToolbarSeparator,
} from '@/features/layer-tools/layer-toolbar'
import type { LayerToolGroupItem } from '@/features/layer-tools/layer-toolbar'
import {
  isLayerToolGroup,
  shownToolOf,
} from '@/features/layer-tools/layer-tool'
import type {
  LayerToolDefinition,
  LayerToolEntry,
  LayerToolGroupDefinition,
} from '@/features/layer-tools/layer-tool'
import {
  pickGroupActionId,
  pickToolActionId,
} from '@/features/layer-tools/layer-tool-groups'
import { useSelectedStep } from '@/features/layer-tools/use-selected-step'
import type { PipelineStep } from '@/features/pipeline/pipeline'
import { useUiStore } from '@/store/ui-store'

interface DocumentLayerToolbarProps {
  documentId: string
  tools: ReadonlyArray<LayerToolEntry>
  /** Buttons that come before the tools, set apart by a line, such as the sidebar's. */
  children?: React.ReactNode
}

function groupItem(
  tool: LayerToolDefinition,
  step: PipelineStep | undefined,
): LayerToolGroupItem {
  return {
    id: tool.id,
    label: tool.label,
    Icon: tool.Icon,
    unusableReason: tool.unusableReason(step),
  }
}

interface DocumentLayerToolGroupProps {
  group: LayerToolGroupDefinition
  step: PipelineStep | undefined
  onPick: (id: string) => void
}

/** A group of a document's layer tools under one button, which shows the tool picked from it last. */
function DocumentLayerToolGroup({
  group,
  step,
  onPick,
}: DocumentLayerToolGroupProps): React.JSX.Element {
  const chosen = useUiStore((state) => state.toolGroupChoices[group.id])
  const picked = useUiStore((state) => state.layerTool)
  const open = useUiStore((state) => state.openToolGroup === group.id)
  const chooseInToolGroup = useUiStore((state) => state.chooseInToolGroup)
  const pickLayerTool = useUiStore((state) => state.pickLayerTool)
  const setOpenToolGroup = useUiStore((state) => state.setOpenToolGroup)
  const { shown: shortcut, aria } = useActionHint(pickGroupActionId(group.id))
  const shownTool = shownToolOf(group, chosen)

  const handleOpenChange = useCallback(
    (next: boolean): void => {
      setOpenToolGroup(next ? group.id : undefined)
    },
    [group.id, setOpenToolGroup],
  )
  const handleChoose = useCallback(
    (id: string): void => {
      chooseInToolGroup(group.id, id)
      pickLayerTool(id)
      setOpenToolGroup(undefined)
    },
    [chooseInToolGroup, group.id, pickLayerTool, setOpenToolGroup],
  )

  const items: LayerToolGroupItem[] = []
  for (const tool of group.tools) items.push(groupItem(tool, step))
  return (
    <LayerToolGroupButton
      label={group.label}
      tools={items}
      shown={groupItem(shownTool, step)}
      picked={picked === shownTool.id}
      open={open}
      onOpenChange={handleOpenChange}
      onPick={onPick}
      onChoose={handleChoose}
      shortcut={shortcut}
      ariaKeyShortcuts={aria}
    />
  )
}

interface DocumentLayerToolProps {
  tool: LayerToolDefinition
  step: PipelineStep | undefined
  picked: boolean
  onPick: (id: string) => void
}

/** One of a document's layer tools, with the key that picks it. */
function DocumentLayerTool({
  tool,
  step,
  picked,
  onPick,
}: DocumentLayerToolProps): React.JSX.Element {
  const { shown, aria } = useActionHint(pickToolActionId(tool.id))
  return (
    <LayerToolButton
      id={tool.id}
      label={tool.label}
      Icon={tool.Icon}
      picked={picked}
      unusableReason={tool.unusableReason(step)}
      onPick={onPick}
      shortcut={shown}
      ariaKeyShortcuts={aria}
    />
  )
}

/** A document's layer toolbar: every tool, or group of tools, each greyed out with its reason when it does not fit the selected layer. */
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
      {tools.map((entry) =>
        isLayerToolGroup(entry) ? (
          <DocumentLayerToolGroup
            key={entry.id}
            group={entry}
            step={step}
            onPick={handlePick}
          />
        ) : (
          <DocumentLayerTool
            key={entry.id}
            tool={entry}
            step={step}
            picked={picked === entry.id}
            onPick={handlePick}
          />
        ),
      )}
    </LayerToolbar>
  )
}
