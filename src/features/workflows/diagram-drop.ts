import { findStep, placementProblem } from '@/features/pipeline/pipeline'
import type { PipelineStep } from '@/features/pipeline/pipeline'
import { NODE_GAP } from '@/features/workflows/workflow-graph-layout'
import type {
  GraphNode,
  WorkflowGraph,
} from '@/features/workflows/workflow-graph-layout'

/** How wide the marker between two nodes is drawn. */
export const DROP_MARKER_WIDTH = 4

export type DiagramPoint = { x: number; y: number }

export type DiagramRect = {
  x: number
  y: number
  width: number
  height: number
}

/**
 * Where a dragged node would go: `slot` among the steps of the list
 * `parentId` names (the top of the pipeline when undefined), counted as the
 * list is now, with the dragged node still in it. `marker` is where to show
 * it on the diagram, and `problem` is the core's reason when that list
 * cannot take the node.
 */
export type DropTarget = {
  parentId?: string
  slot: number
  marker: DiagramRect
  problem?: string
}

type Placed = GraphNode & { depth: number }

/** Every node where it is drawn, its `x` and `y` counted from the diagram's corner, with how many frames it is in. */
function placedNodes(graph: WorkflowGraph): Map<string, Placed> {
  const placed = new Map<string, Placed>()
  for (const node of graph.nodes) {
    const parent =
      node.parentId === undefined ? undefined : placed.get(node.parentId)
    placed.set(
      node.id,
      parent === undefined
        ? { ...node, depth: 0 }
        : {
            ...node,
            x: parent.x + node.x,
            y: parent.y + node.y,
            depth: parent.depth + 1,
          },
    )
  }
  return placed
}

function contains(rect: DiagramRect, point: DiagramPoint): boolean {
  return (
    point.x >= rect.x &&
    point.x <= rect.x + rect.width &&
    point.y >= rect.y &&
    point.y <= rect.y + rect.height
  )
}

/** The diagram's extent, with a gap's room around it. */
function diagramBounds(nodes: Iterable<Placed>): DiagramRect {
  let left = Number.POSITIVE_INFINITY
  let top = Number.POSITIVE_INFINITY
  let right = Number.NEGATIVE_INFINITY
  let bottom = Number.NEGATIVE_INFINITY
  for (const node of nodes) {
    left = Math.min(left, node.x)
    top = Math.min(top, node.y)
    right = Math.max(right, node.x + node.width)
    bottom = Math.max(bottom, node.y + node.height)
  }
  return {
    x: left - NODE_GAP,
    y: top - NODE_GAP,
    width: right - left + 2 * NODE_GAP,
    height: bottom - top + 2 * NODE_GAP,
  }
}

/** The node and everything drawn inside it. */
function subtreeIds(placed: Map<string, Placed>, rootId: string): Set<string> {
  const inside = new Set([rootId])
  for (const node of placed.values()) {
    if (node.parentId !== undefined && inside.has(node.parentId)) {
      inside.add(node.id)
    }
  }
  return inside
}

/** The deepest frame under the pointer that the dragged node may go into, if any. */
function frameUnder(
  placed: Map<string, Placed>,
  excluded: ReadonlySet<string>,
  point: DiagramPoint,
): Placed | undefined {
  let deepest: Placed | undefined
  for (const node of placed.values()) {
    if (node.kind !== 'frame' || excluded.has(node.id)) continue
    if (!contains(node, point)) continue
    if (deepest === undefined || node.depth > deepest.depth) deepest = node
  }
  return deepest
}

/** The steps of one list, left to right: the frame's, or the top row's without Canvas, Input images and Output. */
function listNodes(
  placed: Map<string, Placed>,
  parentId: string | undefined,
): Placed[] {
  const list: Placed[] = []
  for (const node of placed.values()) {
    if (node.parentId !== parentId) continue
    if (node.kind !== 'step' && node.kind !== 'frame') continue
    list.push(node)
  }
  return list
}

function slotAt(list: ReadonlyArray<Placed>, point: DiagramPoint): number {
  let slot = 0
  for (const node of list) {
    if (node.x + node.width / 2 < point.x) slot += 1
  }
  return slot
}

function markerFor(
  list: ReadonlyArray<Placed>,
  slot: number,
  frame: Placed | undefined,
): DiagramRect {
  const previous = list[slot - 1]
  const next = list[slot]
  const neighbour = previous ?? next
  if (neighbour === undefined) {
    if (frame === undefined)
      throw new Error('A list with no steps has a frame.')
    return { x: frame.x, y: frame.y, width: frame.width, height: frame.height }
  }
  const gapCentre =
    previous === undefined
      ? neighbour.x - NODE_GAP / 2
      : previous.x + previous.width + NODE_GAP / 2
  return {
    x: gapCentre - DROP_MARKER_WIDTH / 2,
    y: neighbour.y,
    width: DROP_MARKER_WIDTH,
    height: Math.max(previous?.height ?? 0, next?.height ?? 0),
  }
}

/** Whether the slot is the place the node is in now, or the one just after it, where dropping changes nothing. */
function isCurrentPlace(
  list: ReadonlyArray<Placed>,
  draggedId: string,
  slot: number,
): boolean {
  const at = list.findIndex(({ id }) => id === draggedId)
  return at !== -1 && (slot === at || slot === at + 1)
}

/**
 * Where a node dragged to `point` would go (decisions 3 and 4, drop targets
 * and fixed nodes): the slot between the nodes of the row under the pointer,
 * the start or end of a row, or the inside of the frame under it, at any
 * depth. Nothing for Canvas, Input images and Output, outside the diagram,
 * or where the node already is. A frame is never a target for itself or the
 * frames inside it. A list the core would refuse comes with the core's reason
 * (decision 6, what if a drop is not allowed?).
 */
export function diagramDropTarget(
  graph: WorkflowGraph,
  pipeline: { steps: ReadonlyArray<PipelineStep> },
  draggedId: string,
  point: DiagramPoint,
): DropTarget | undefined {
  const step = findStep(pipeline, draggedId)?.step
  if (step === undefined) return undefined
  const placed = placedNodes(graph)
  const dragged = placed.get(draggedId)
  if (dragged === undefined) return undefined
  if (dragged.kind !== 'step' && dragged.kind !== 'frame') return undefined
  if (!contains(diagramBounds(placed.values()), point)) return undefined
  const frame = frameUnder(placed, subtreeIds(placed, draggedId), point)
  const parentId = frame?.id
  const list = listNodes(placed, parentId)
  const slot = slotAt(list, point)
  if (isCurrentPlace(list, draggedId, slot)) return undefined
  const problem = placementProblem(pipeline, step, parentId)
  return {
    ...(parentId === undefined ? {} : { parentId }),
    slot,
    marker: markerFor(list, slot, frame),
    ...(problem === undefined ? {} : { problem }),
  }
}
