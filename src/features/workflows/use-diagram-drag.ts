import { useCallback, useEffect, useRef, useState } from 'react'
import type { NodeChange } from '@xyflow/react'

import type { DocumentChange } from '@/features/pipeline/document-change'
import { findStep } from '@/features/pipeline/pipeline'
import { diagramDropTarget } from '@/features/workflows/diagram-drop'
import type {
  DiagramPoint,
  DropTarget,
} from '@/features/workflows/diagram-drop'
import { dropMoveChange } from '@/features/workflows/diagram-move'
import type { Workflow } from '@/features/workflows/workflow'
import type { WorkflowGraph } from '@/features/workflows/workflow-graph-layout'

type PointerEvent = MouseEvent | TouchEvent

interface DiagramDragOptions {
  workflow: Workflow
  graph: WorkflowGraph
  /** The diagram point under a point of the window, or undefined when it is outside the diagram. */
  toDiagram: (client: DiagramPoint) => DiagramPoint | undefined
  onMoveStep: (change: DocumentChange) => void
}

export interface DiagramDrag {
  /** The node being dragged, while one is. */
  draggingId: string | undefined
  /** Where the dragged node would go if dropped now. */
  target: DropTarget | undefined
  /** Where the dragged node is drawn while it follows the pointer; undefined for every other node. */
  positionOf: (id: string) => DiagramPoint | undefined
  handleDragStart: (event: PointerEvent, nodeId: string) => void
  handleDrag: (event: PointerEvent, nodeId: string) => void
  handleDragStop: (event: PointerEvent, nodeId: string) => void
  handleNodesChange: (changes: ReadonlyArray<NodeChange>) => void
}

type Moved = { id: string; position: DiagramPoint }

function clientPointOf(event: PointerEvent): DiagramPoint | undefined {
  if ('changedTouches' in event) {
    const touch = event.changedTouches[0]
    return touch === undefined
      ? undefined
      : { x: touch.clientX, y: touch.clientY }
  }
  return { x: event.clientX, y: event.clientY }
}

/** Whether the node is a step or a frame of the pipeline: Canvas, Input images and Output are not dragged (decision 4, fixed nodes). */
function isDraggable(
  workflow: Workflow,
  graph: WorkflowGraph,
  nodeId: string,
): boolean {
  const node = graph.nodes.find(({ id }) => id === nodeId)
  if (node === undefined) return false
  if (node.kind !== 'step' && node.kind !== 'frame') return false
  return findStep(workflow.pipeline, nodeId) !== undefined
}

/**
 * Dragging a step or a frame on the workflow diagram to a new place in the
 * pipeline (decision 1, order, not position): the node follows the pointer,
 * the target is shown while it moves, and the drop makes one `move-step`
 * change (decision 2, one change). The node then goes back to the layout,
 * which draws it in its new place. Escape cancels the drag.
 */
export function useDiagramDrag({
  workflow,
  graph,
  toDiagram,
  onMoveStep,
}: DiagramDragOptions): DiagramDrag {
  const [draggingId, setDraggingId] = useState<string | undefined>(undefined)
  const [target, setTarget] = useState<DropTarget | undefined>(undefined)
  const [moved, setMoved] = useState<Moved | undefined>(undefined)
  const cancelled = useRef(false)
  // React Flow can call the drag handlers before the page draws again, so
  // which node is dragged is read from a ref, not from the last render.
  const dragged = useRef<string | undefined>(undefined)

  const targetAt = useCallback(
    (event: PointerEvent, nodeId: string): DropTarget | undefined => {
      const client = clientPointOf(event)
      const point = client === undefined ? undefined : toDiagram(client)
      if (point === undefined) return undefined
      return diagramDropTarget(graph, workflow.pipeline, nodeId, point)
    },
    [graph, workflow.pipeline, toDiagram],
  )

  const handleDragStart = useCallback(
    (_event: PointerEvent, nodeId: string): void => {
      cancelled.current = false
      dragged.current = undefined
      if (!isDraggable(workflow, graph, nodeId)) return
      dragged.current = nodeId
      setDraggingId(nodeId)
    },
    [workflow, graph],
  )

  const handleDrag = useCallback(
    (event: PointerEvent, nodeId: string): void => {
      if (cancelled.current || nodeId !== dragged.current) return
      setTarget(targetAt(event, nodeId))
    },
    [targetAt],
  )

  const handleDragStop = useCallback(
    (event: PointerEvent, nodeId: string): void => {
      const wasCancelled = cancelled.current
      const draggedId = dragged.current
      cancelled.current = false
      dragged.current = undefined
      setDraggingId(undefined)
      setTarget(undefined)
      setMoved(undefined)
      if (wasCancelled || draggedId === undefined || nodeId !== draggedId) {
        return
      }
      const found = targetAt(event, nodeId)
      if (found === undefined) return
      const change = dropMoveChange(workflow.pipeline, nodeId, found)
      if (change !== undefined) onMoveStep(change)
    },
    [targetAt, workflow.pipeline, onMoveStep],
  )

  const handleNodesChange = useCallback(
    (changes: ReadonlyArray<NodeChange>): void => {
      const draggedId = dragged.current
      if (cancelled.current || draggedId === undefined) return
      for (const change of changes) {
        if (change.type !== 'position' || change.id !== draggedId) continue
        if (change.position === undefined) continue
        setMoved({ id: change.id, position: change.position })
      }
    },
    [],
  )

  useEffect(() => {
    if (draggingId === undefined) return undefined
    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key !== 'Escape' || cancelled.current) return
      event.preventDefault()
      event.stopPropagation()
      cancelled.current = true
      setTarget(undefined)
      setMoved(undefined)
    }
    window.addEventListener('keydown', handleKeyDown, true)
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true)
    }
  }, [draggingId])

  const positionOf = useCallback(
    (id: string): DiagramPoint | undefined =>
      moved !== undefined && moved.id === id ? moved.position : undefined,
    [moved],
  )

  return {
    draggingId,
    target,
    positionOf,
    handleDragStart,
    handleDrag,
    handleDragStop,
    handleNodesChange,
  }
}
