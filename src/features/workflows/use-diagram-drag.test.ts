import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import {
  GROUP_HOLDS_NO_EMBEDDED,
  createEmbeddedDocumentStep,
  createGroupStep,
  createSharpStep,
} from '@/features/pipeline/pipeline'
import { createWorkflow } from '@/features/workflows/workflow'
import type { Workflow } from '@/features/workflows/workflow'
import type { DiagramPoint } from '@/features/workflows/diagram-drop'
import {
  FRAME_PADDING,
  NODE_GAP,
  workflowGraph,
} from '@/features/workflows/workflow-graph-layout'
import { useDiagramDrag } from '@/features/workflows/use-diagram-drag'

function withSteps(...steps: Workflow['pipeline']['steps']): Workflow {
  const workflow = createWorkflow('Test')
  return { ...workflow, pipeline: { ...workflow.pipeline, steps } }
}

/** The diagram drawn at its own scale, so a client point is a diagram point. */
function identity(client: DiagramPoint): DiagramPoint {
  return client
}

function pointerAt(point: DiagramPoint): MouseEvent {
  return new MouseEvent('mousemove', { clientX: point.x, clientY: point.y })
}

function gapAfter(workflow: Workflow, id: string): DiagramPoint {
  const node = workflowGraph(workflow).nodes.find((n) => n.id === id)
  if (node === undefined || node.parentId !== undefined) {
    throw new Error('a top-level node is needed')
  }
  return { x: node.x + node.width + NODE_GAP / 2, y: node.y + node.height / 2 }
}

const layer = createPixelLayerStep()
const blur = createSharpStep('blur')
const rotate = createSharpStep('rotate')

function setup(
  workflow: Workflow,
  toDiagram: (client: DiagramPoint) => DiagramPoint | undefined = identity,
) {
  const onMoveStep = vi.fn()
  const hook = renderHook(() =>
    useDiagramDrag({
      workflow,
      graph: workflowGraph(workflow),
      toDiagram,
      onMoveStep,
    }),
  )
  return { hook, onMoveStep }
}

describe('useDiagramDrag', () => {
  it('shows the target while a step is dragged, and moves it there on drop as one change', () => {
    const workflow = withSteps(layer, blur, rotate)
    const { hook, onMoveStep } = setup(workflow)
    const point = gapAfter(workflow, layer.id)

    act(() => {
      hook.result.current.handleDragStart(pointerAt(point), rotate.id)
      hook.result.current.handleDrag(pointerAt(point), rotate.id)
    })
    expect(hook.result.current.draggingId).toBe(rotate.id)
    expect(hook.result.current.target).toMatchObject({ slot: 1 })

    act(() => {
      hook.result.current.handleDragStop(pointerAt(point), rotate.id)
    })
    expect(onMoveStep).toHaveBeenCalledTimes(1)
    expect(onMoveStep).toHaveBeenCalledWith({
      type: 'move-step',
      stepId: rotate.id,
      to: 1,
    })
    expect(hook.result.current.target).toBeUndefined()
    expect(hook.result.current.draggingId).toBeUndefined()
  })

  it('makes no change when dropped where the step already is', () => {
    const workflow = withSteps(layer, blur, rotate)
    const { hook, onMoveStep } = setup(workflow)
    const point = gapAfter(workflow, blur.id)
    act(() => {
      hook.result.current.handleDragStart(pointerAt(point), rotate.id)
      hook.result.current.handleDrag(pointerAt(point), rotate.id)
    })
    expect(hook.result.current.target).toBeUndefined()
    act(() => {
      hook.result.current.handleDragStop(pointerAt(point), rotate.id)
    })
    expect(onMoveStep).not.toHaveBeenCalled()
  })

  it('does nothing for Canvas, Input images and Output', () => {
    const workflow = withSteps(layer, blur)
    const { hook, onMoveStep } = setup(workflow)
    const point = gapAfter(workflow, blur.id)
    for (const fixed of ['canvas', 'inputs', 'output']) {
      act(() => {
        hook.result.current.handleDragStart(pointerAt(point), fixed)
        hook.result.current.handleDrag(pointerAt(point), fixed)
      })
      expect(hook.result.current.draggingId, fixed).toBeUndefined()
      expect(hook.result.current.target, fixed).toBeUndefined()
      act(() => {
        hook.result.current.handleDragStop(pointerAt(point), fixed)
      })
    }
    expect(onMoveStep).not.toHaveBeenCalled()
  })

  it('makes no change when dropped outside the diagram', () => {
    const workflow = withSteps(layer, blur, rotate)
    const { hook, onMoveStep } = setup(workflow, () => undefined)
    const point = gapAfter(workflow, layer.id)
    act(() => {
      hook.result.current.handleDragStart(pointerAt(point), rotate.id)
      hook.result.current.handleDrag(pointerAt(point), rotate.id)
    })
    expect(hook.result.current.target).toBeUndefined()
    act(() => {
      hook.result.current.handleDragStop(pointerAt(point), rotate.id)
    })
    expect(onMoveStep).not.toHaveBeenCalled()
  })

  it('shows a refused place with the reason and makes no change when dropped there', () => {
    const inner = createSharpStep('sharpen')
    const group = createGroupStep([inner], 'Look')
    const embedded = createEmbeddedDocumentStep([], 'Badge')
    const workflow = withSteps(layer, group, embedded)
    const { hook, onMoveStep } = setup(workflow)
    const graph = workflowGraph(workflow)
    const frame = graph.nodes.find((node) => node.id === group.id)
    const innerNode = graph.nodes.find((node) => node.id === inner.id)
    if (frame === undefined || innerNode === undefined)
      throw new Error('no frame')
    const point = {
      x: frame.x + innerNode.x + innerNode.width + FRAME_PADDING / 2,
      y: frame.y + innerNode.y + innerNode.height / 2,
    }

    act(() => {
      hook.result.current.handleDragStart(pointerAt(point), embedded.id)
      hook.result.current.handleDrag(pointerAt(point), embedded.id)
    })
    expect(hook.result.current.target?.problem).toBe(GROUP_HOLDS_NO_EMBEDDED)
    act(() => {
      hook.result.current.handleDragStop(pointerAt(point), embedded.id)
    })
    expect(onMoveStep).not.toHaveBeenCalled()
  })

  it('lets Escape cancel the drag: the marker goes, the node goes back and the drop makes no change', () => {
    const workflow = withSteps(layer, blur, rotate)
    const { hook, onMoveStep } = setup(workflow)
    const point = gapAfter(workflow, layer.id)
    act(() => {
      hook.result.current.handleDragStart(pointerAt(point), rotate.id)
      hook.result.current.handleNodesChange([
        {
          type: 'position',
          id: rotate.id,
          position: { x: 5, y: 6 },
          dragging: true,
        },
      ])
      hook.result.current.handleDrag(pointerAt(point), rotate.id)
    })
    expect(hook.result.current.positionOf(rotate.id)).toEqual({ x: 5, y: 6 })

    const escapeKey = new KeyboardEvent('keydown', {
      key: 'Escape',
      cancelable: true,
    })
    act(() => {
      window.dispatchEvent(escapeKey)
    })
    expect(escapeKey.defaultPrevented).toBe(true)
    expect(hook.result.current.target).toBeUndefined()
    expect(hook.result.current.positionOf(rotate.id)).toBeUndefined()

    act(() => {
      hook.result.current.handleNodesChange([
        {
          type: 'position',
          id: rotate.id,
          position: { x: 9, y: 9 },
          dragging: true,
        },
      ])
      hook.result.current.handleDrag(pointerAt(point), rotate.id)
    })
    expect(hook.result.current.target).toBeUndefined()
    expect(hook.result.current.positionOf(rotate.id)).toBeUndefined()

    act(() => {
      hook.result.current.handleDragStop(pointerAt(point), rotate.id)
    })
    expect(onMoveStep).not.toHaveBeenCalled()
  })

  it('moves only the dragged node, and lets it return to the layout on drop', () => {
    const workflow = withSteps(layer, blur, rotate)
    const { hook } = setup(workflow)
    const point = gapAfter(workflow, layer.id)
    act(() => {
      hook.result.current.handleDragStart(pointerAt(point), rotate.id)
      hook.result.current.handleNodesChange([
        {
          type: 'position',
          id: blur.id,
          position: { x: 1, y: 1 },
          dragging: true,
        },
        {
          type: 'position',
          id: rotate.id,
          position: { x: 5, y: 6 },
          dragging: true,
        },
      ])
    })
    expect(hook.result.current.positionOf(blur.id)).toBeUndefined()
    expect(hook.result.current.positionOf(rotate.id)).toEqual({ x: 5, y: 6 })
    act(() => {
      hook.result.current.handleDragStop(pointerAt(point), rotate.id)
    })
    expect(hook.result.current.positionOf(rotate.id)).toBeUndefined()
  })

  it('does not take Escape while nothing is dragged', () => {
    setup(withSteps(layer, blur))
    const escapeKey = new KeyboardEvent('keydown', {
      key: 'Escape',
      cancelable: true,
    })
    window.dispatchEvent(escapeKey)
    expect(escapeKey.defaultPrevented).toBe(false)
  })
})
