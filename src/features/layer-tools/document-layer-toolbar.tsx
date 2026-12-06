import { useCallback, useMemo } from 'react'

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
import {
  layerToolsFor,
  targetToolIds,
} from '@/features/layer-tools/layer-target'
import type { LayerTarget } from '@/features/layer-tools/layer-target'
import { useLayerTarget } from '@/features/layer-tools/use-layer-target'
import { useUiStore } from '@/store/ui-store'

interface DocumentLayerToolbarProps {
  documentId: string
  /** Every layer tool, in toolbar order; it shows those that work on what is selected. */
  tools: ReadonlyArray<LayerToolEntry>
  /** Buttons that come before the tools, set apart by a line, such as the sidebar's. */
  children?: React.ReactNode
}

/** Why a tool cannot be used on the target now, or undefined when it can. */
function unusableReasonOf(
  tool: LayerToolDefinition,
  target: LayerTarget | undefined,
): string | undefined {
  if (target === undefined || tool.unusableReason === undefined)
    return undefined
  return tool.unusableReason(target)
}

function groupItem(
  tool: LayerToolDefinition,
  target: LayerTarget | undefined,
): LayerToolGroupItem {
  return {
    id: tool.id,
    label: tool.label,
    Icon: tool.Icon,
    unusableReason: unusableReasonOf(tool, target),
  }
}

interface DocumentLayerToolGroupProps {
  group: LayerToolGroupDefinition
  target: LayerTarget | undefined
  onPick: (id: string) => void
}

/** A group of a document's layer tools under one button, which shows the tool picked from it last. */
function DocumentLayerToolGroup({
  group,
  target,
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
  for (const tool of group.tools) items.push(groupItem(tool, target))
  return (
    <LayerToolGroupButton
      label={group.label}
      tools={items}
      shown={groupItem(shownTool, target)}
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
  target: LayerTarget | undefined
  picked: boolean
  onPick: (id: string) => void
}

/** One of a document's layer tools, with the key that picks it. */
function DocumentLayerTool({
  tool,
  target,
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
      unusableReason={unusableReasonOf(tool, target)}
      onPick={onPick}
      shortcut={shown}
      ariaKeyShortcuts={aria}
    />
  )
}

/** A document's layer toolbar: the tools, or groups of tools, that work on what is selected, a layer of its kind or a mask (painting decision 39), each greyed out with its reason only while it cannot be used now. */
export function DocumentLayerToolbar({
  documentId,
  tools,
  children,
}: DocumentLayerToolbarProps): React.JSX.Element {
  const target = useLayerTarget(documentId)
  const shown = useMemo(
    () => layerToolsFor(tools, targetToolIds(target)),
    [tools, target],
  )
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
      {shown.map((entry) =>
        isLayerToolGroup(entry) ? (
          <DocumentLayerToolGroup
            key={entry.id}
            group={entry}
            target={target}
            onPick={handlePick}
          />
        ) : (
          <DocumentLayerTool
            key={entry.id}
            tool={entry}
            target={target}
            picked={picked === entry.id}
            onPick={handlePick}
          />
        ),
      )}
    </LayerToolbar>
  )
}
