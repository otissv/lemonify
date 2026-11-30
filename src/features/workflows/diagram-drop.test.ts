import { describe, expect, it } from 'vitest'

import { applyChange } from '@/features/pipeline/document-change'
import { createImageLayerStep } from '@/features/pipeline/layer-kinds'
import {
  GROUP_HOLDS_NO_EMBEDDED,
  createEmbeddedDocumentStep,
  createGroupStep,
  createSharpStep,
  findStep,
} from '@/features/pipeline/pipeline'
import { createWorkflow } from '@/features/workflows/workflow'
import type { Workflow } from '@/features/workflows/workflow'
import {
  DROP_MARKER_WIDTH,
  diagramDropTarget,
} from '@/features/workflows/diagram-drop'
import type { DiagramPoint } from '@/features/workflows/diagram-drop'
import { dropMoveChange } from '@/features/workflows/diagram-move'
import {
  FRAME_HEADER,
  FRAME_PADDING,
  NODE_GAP,
  NODE_HEIGHT,
  NODE_WIDTH,
  workflowGraph,
} from '@/features/workflows/workflow-graph-layout'
import type { GraphNode } from '@/features/workflows/workflow-graph-layout'

function withSteps(...steps: Workflow['pipeline']['steps']): Workflow {
  const workflow = createWorkflow('Test')
  return { ...workflow, pipeline: { ...workflow.pipeline, steps } }
}

/** Where a node is drawn on the diagram, counting the frames it is in. */
function rectOf(workflow: Workflow, id: string): GraphNode {
  const nodes = workflowGraph(workflow).nodes
  const node = nodes.find((candidate) => candidate.id === id)
  if (node === undefined) throw new Error(`no node ${id}`)
  if (node.parentId === undefined) return node
  const parent = rectOf(workflow, node.parentId)
  return { ...node, x: parent.x + node.x, y: parent.y + node.y }
}

function centre(workflow: Workflow, id: string): DiagramPoint {
  const rect = rectOf(workflow, id)
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
}

/** A point in the gap just before the node, at its height. */
function gapBefore(workflow: Workflow, id: string): DiagramPoint {
  const rect = rectOf(workflow, id)
  return { x: rect.x - NODE_GAP / 2, y: rect.y + rect.height / 2 }
}

/** A point in the gap just after the node, at its height. */
function gapAfter(workflow: Workflow, id: string): DiagramPoint {
  const rect = rectOf(workflow, id)
  return { x: rect.x + rect.width + NODE_GAP / 2, y: rect.y + rect.height / 2 }
}

/** A point inside the frame around the node, in its padding just after the node. */
function afterInside(workflow: Workflow, id: string): DiagramPoint {
  const rect = rectOf(workflow, id)
  return {
    x: rect.x + rect.width + FRAME_PADDING / 2,
    y: rect.y + rect.height / 2,
  }
}

/** A point inside the frame around the node, in its padding just before the node. */
function beforeInside(workflow: Workflow, id: string): DiagramPoint {
  const rect = rectOf(workflow, id)
  return { x: rect.x - FRAME_PADDING / 2, y: rect.y + rect.height / 2 }
}

function target(workflow: Workflow, draggedId: string, point: DiagramPoint) {
  return diagramDropTarget(
    workflowGraph(workflow),
    workflow.pipeline,
    draggedId,
    point,
  )
}

function dropped(
  workflow: Workflow,
  draggedId: string,
  point: DiagramPoint,
): Workflow['pipeline'] | undefined {
  const found = target(workflow, draggedId, point)
  if (found === undefined) return undefined
  const change = dropMoveChange(workflow.pipeline, draggedId, found)
  return change === undefined
    ? undefined
    : applyChange(workflow.pipeline, change)
}

function ids(steps: ReadonlyArray<{ id: string }>): string[] {
  return steps.map(({ id }) => id)
}

describe('diagramDropTarget', () => {
  const layer = createImageLayerStep()
  const blur = createSharpStep('blur')
  const rotate = createSharpStep('rotate')
  const row = withSteps(layer, blur, rotate)

  it('finds the slot between the two nodes of the row under the pointer', () => {
    expect(target(row, rotate.id, gapAfter(row, layer.id))).toMatchObject({
      slot: 1,
    })
    expect(
      target(row, rotate.id, gapAfter(row, layer.id))?.parentId,
    ).toBeUndefined()
    expect(
      ids(dropped(row, rotate.id, gapAfter(row, layer.id))?.steps ?? []),
    ).toEqual([layer.id, rotate.id, blur.id])
  })

  it('finds the start and the end of a row, whatever fixed node the pointer is over', () => {
    expect(target(row, blur.id, centre(row, 'inputs'))).toMatchObject({
      slot: 0,
    })
    expect(target(row, blur.id, centre(row, 'canvas'))).toMatchObject({
      slot: 0,
    })
    expect(target(row, layer.id, centre(row, 'output'))).toMatchObject({
      slot: 3,
    })
    expect(
      ids(dropped(row, layer.id, centre(row, 'output'))?.steps ?? []),
    ).toEqual([blur.id, rotate.id, layer.id])
  })

  it('is nothing where the node already is', () => {
    expect(target(row, blur.id, centre(row, blur.id))).toBeUndefined()
    expect(target(row, blur.id, gapBefore(row, blur.id))).toBeUndefined()
    expect(target(row, blur.id, gapAfter(row, blur.id))).toBeUndefined()
  })

  it('is nothing outside the diagram', () => {
    const far = rectOf(row, 'output')
    expect(
      target(row, blur.id, { x: far.x + far.width + 4 * NODE_WIDTH, y: 0 }),
    ).toBeUndefined()
    expect(target(row, blur.id, { x: 0, y: -4 * NODE_HEIGHT })).toBeUndefined()
  })

  it('never lets Canvas, Input images or Output be dragged', () => {
    for (const fixed of ['canvas', 'inputs', 'output']) {
      expect(target(row, fixed, gapAfter(row, blur.id)), fixed).toBeUndefined()
    }
  })

  it('is nothing for a node the pipeline no longer has', () => {
    expect(target(row, 'gone', gapAfter(row, blur.id))).toBeUndefined()
  })

  describe('frames', () => {
    const inner = createSharpStep('sharpen')
    const group = createGroupStep([inner], 'Look')
    const empty = createGroupStep([], 'Empty')
    const outside = createSharpStep('flip')
    const framed = withSteps(layer, group, empty, outside)

    it('puts a step inside the frame under the pointer, between its steps', () => {
      const point = afterInside(framed, inner.id)
      expect(target(framed, outside.id, point)).toMatchObject({
        parentId: group.id,
        slot: 1,
      })
      const moved = dropped(framed, outside.id, point)
      expect(moved && findStep(moved, outside.id)).toMatchObject({
        parentId: group.id,
        index: 1,
      })
    })

    it('puts a step inside an empty frame, with the marker over the frame', () => {
      const point = centre(framed, empty.id)
      const found = target(framed, outside.id, point)
      expect(found).toMatchObject({ parentId: empty.id, slot: 0 })
      const frame = rectOf(framed, empty.id)
      expect(found?.marker).toEqual({
        x: frame.x,
        y: frame.y,
        width: frame.width,
        height: frame.height,
      })
    })

    it('takes a step out of a frame into the row around it', () => {
      const moved = dropped(framed, inner.id, gapAfter(framed, outside.id))
      expect(moved && findStep(moved, inner.id)).toMatchObject({ index: 4 })
      expect(moved && findStep(moved, inner.id)?.parentId).toBeUndefined()
    })

    it('finds the deepest frame under the pointer, at any depth', () => {
      const leaf = createSharpStep('blur')
      const deep = createGroupStep([leaf], 'Deep')
      const middle = createEmbeddedDocumentStep([deep], 'Middle')
      const nested = withSteps(layer, middle, rotate)
      expect(
        target(nested, rotate.id, beforeInside(nested, leaf.id)),
      ).toMatchObject({
        parentId: deep.id,
        slot: 0,
      })
    })

    it('moves a frame with its steps, and never into itself or a frame inside it', () => {
      const leaf = createSharpStep('blur')
      const inside = createGroupStep([leaf], 'Inside')
      const outer = createGroupStep([inside], 'Outer')
      const nested = withSteps(layer, outer, rotate)

      expect(target(nested, outer.id, centre(nested, leaf.id))).toBeUndefined()
      expect(
        target(nested, outer.id, centre(nested, inside.id)),
      ).toBeUndefined()

      const moved = dropped(nested, outer.id, gapAfter(nested, rotate.id))
      expect(ids(moved?.steps ?? [])).toEqual([layer.id, rotate.id, outer.id])
      expect(moved && findStep(moved, leaf.id)?.parentId).toBe(inside.id)
    })

    it('marks a place the core refuses with its reason, and makes no change there', () => {
      const embedded = createEmbeddedDocumentStep([], 'Badge')
      const refusing = withSteps(layer, group, embedded)
      const point = afterInside(refusing, inner.id)

      expect(target(refusing, embedded.id, point)).toMatchObject({
        parentId: group.id,
        problem: GROUP_HOLDS_NO_EMBEDDED,
      })
      expect(dropped(refusing, embedded.id, point)).toBeUndefined()
    })
  })

  it('draws the marker in the gap between the two nodes, as tall as the row', () => {
    const found = target(row, rotate.id, gapAfter(row, layer.id))
    const left = rectOf(row, layer.id)
    expect(found?.marker).toEqual({
      x: left.x + left.width + NODE_GAP / 2 - DROP_MARKER_WIDTH / 2,
      y: 0,
      width: DROP_MARKER_WIDTH,
      height: NODE_HEIGHT,
    })
  })

  it("draws the marker below a frame's header for a slot inside it", () => {
    const inner = createSharpStep('sharpen')
    const group = createGroupStep([inner], 'Look')
    const framed = withSteps(layer, group, rotate)
    const found = target(framed, rotate.id, beforeInside(framed, inner.id))
    const frame = rectOf(framed, group.id)
    expect(found?.marker.y).toBe(frame.y + FRAME_HEADER)
    expect(found?.marker.height).toBe(NODE_HEIGHT)
  })
})
