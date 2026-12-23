import { useLutNames } from '@/features/luts/use-lut-name'
import type { LutNames } from '@/features/luts/use-lut-name'
import '@xyflow/react/dist/style.css'

import {
  Background,
  Controls,
  ReactFlow,
  ReactFlowProvider,
  ViewportPortal,
  useReactFlow,
} from '@xyflow/react'
import type { Edge, NodeChange } from '@xyflow/react'
import { useCallback, useMemo, useRef } from 'react'

import { useLayerNames } from '@/features/documents/use-layer-names'
import type { LayerNames } from '@/features/pipeline/layer-kinds'

import type { DocumentChange } from '@/features/pipeline/document-change'
import { canRemoveStep } from '@/features/pipeline/input-layer-rules'
import { findStep, isContainerStep } from '@/features/pipeline/pipeline'
import type { DiagramPoint } from '@/features/workflows/diagram-drop'
import { DropMarker } from '@/features/workflows/drop-marker'
import { FrameNode } from '@/features/workflows/frame-node'
import type { FrameFlowNode } from '@/features/workflows/frame-node'
import { StepNode } from '@/features/workflows/step-node'
import type { StepFlowNode } from '@/features/workflows/step-node'
import { CanvasSize } from '@/features/workflows/workflow'
import type { Workflow } from '@/features/workflows/workflow'
import {
  CANVAS_NODE_ID,
  INPUTS_NODE_ID,
  OUTPUT_NODE_ID,
  workflowGraph,
} from '@/features/workflows/workflow-graph-layout'
import type {
  GraphEdge,
  GraphNode,
} from '@/features/workflows/workflow-graph-layout'
import {
  CANVAS_SELECTION,
  INPUTS_SELECTION,
  NO_SELECTION,
  OUTPUT_SELECTION,
  selectedStepId,
  stepSelection,
} from '@/features/workflows/workflow-selection'
import type { Selection } from '@/features/workflows/workflow-selection'
import {
  inputsSummary,
  outputSummary,
  stepLabel,
  stepSummary,
} from '@/features/workflows/workflow-steps'
import { useDiagramDrag } from '@/features/workflows/use-diagram-drag'
import { useNodeSizes } from '@/features/workflows/use-node-sizes'
import type { ShownThumbnail } from '@/features/pipeline/use-step-thumbnails'
import { useShownWorkflowThumbnails } from '@/features/workflows/use-workflow-thumbnails'

interface WorkflowCanvasProps {
  workflow: Workflow
  selection: Selection
  onSelect: (selection: Selection) => void
  onRemoveStep: (stepId: string) => void
  /** Sends the change a step or frame dragged to a new place makes. */
  onMoveStep: (change: DocumentChange) => void
  /** The file name of an image, for the layers that draw one. */
  imageName: (sourceId: string) => string
}

const NODE_TYPES = { step: StepNode, frame: FrameNode }
/** What the Canvas node says when each image is drawn on a canvas of its own size. */
const MATCH_INPUT_SUMMARY = 'Size of each image'
const PRO_OPTIONS = { hideAttribution: true }
const FIT_VIEW_OPTIONS = { padding: 0.3, maxZoom: 1 }
/** How far, in pixels, the pointer moves before a press on a node becomes a drag, so a click still selects. */
const DRAG_THRESHOLD = 4

function selectionOf(nodeId: string): Selection {
  switch (nodeId) {
    case CANVAS_NODE_ID:
      return CANVAS_SELECTION
    case INPUTS_NODE_ID:
      return INPUTS_SELECTION
    case OUTPUT_NODE_ID:
      return OUTPUT_SELECTION
    default:
      return stepSelection(nodeId)
  }
}

function describe(
  workflow: Workflow,
  node: GraphNode,
  names: LayerNames,
  lutName: LutNames,
): { label: string; summary: string; enabled: boolean } {
  switch (node.kind) {
    case 'canvas': {
      const { width, height, background } = workflow.pipeline.canvas
      const size =
        workflow.canvasSize === CanvasSize.Fixed
          ? `${width} × ${height} px`
          : MATCH_INPUT_SUMMARY
      return {
        label: 'Canvas',
        summary: `${size} · ${background}`,
        enabled: true,
      }
    }
    case 'inputs':
      return {
        label: 'Input images',
        summary: inputsSummary(workflow.inputs.length),
        enabled: true,
      }
    case 'output':
      return {
        label: 'Output',
        summary: outputSummary(workflow.output),
        enabled: true,
      }
    case 'step':
    case 'frame': {
      const step = findStep(workflow.pipeline, node.id)?.step
      if (step === undefined) return { label: '', summary: '', enabled: false }
      return {
        label: stepLabel(step),
        summary: stepSummary(step, names, lutName),
        enabled: step.enabled,
      }
    }
  }
}

function thumbnailOf(
  nodeId: string,
  thumbnails: ReadonlyArray<ShownThumbnail>,
): string | undefined {
  return thumbnails.find(({ stepId }) => stepId === nodeId)?.url
}

type DiagramNode = StepFlowNode | FrameFlowNode

function toFlowNodes(
  workflow: Workflow,
  nodes: ReadonlyArray<GraphNode>,
  selection: Selection,
  names: LayerNames,
  lutName: LutNames,
  thumbnails: ReadonlyArray<ShownThumbnail>,
  onRemoveStep: (stepId: string) => void,
  draggedPosition: (id: string) => DiagramPoint | undefined,
): DiagramNode[] {
  const chosen = selectedStepId(selection)
  return nodes.map((node): DiagramNode => {
    const placed = {
      id: node.id,
      position: draggedPosition(node.id) ?? { x: node.x, y: node.y },
      ...(node.parentId === undefined ? {} : { parentId: node.parentId }),
      draggable: node.kind === 'step' || node.kind === 'frame',
      connectable: false,
      deletable: false,
    }
    // The selection is the page's, given to the node as data: a node React
    // Flow thinks is selected would take the arrow keys to move itself.
    const isChosen = selectionIsNode(selection, node, chosen)
    const described = describe(workflow, node, names, lutName)
    if (node.kind === 'frame') {
      const container = findStep(workflow.pipeline, node.id)?.step
      return {
        ...placed,
        type: 'frame',
        style: { width: node.width, height: node.height },
        data: {
          ...described,
          chosen: isChosen,
          onLine:
            container !== undefined && isContainerStep(container)
              ? container.steps.length === 0
              : false,
          ...(container !== undefined && canRemoveStep(container)
            ? { onDelete: onRemoveStep }
            : {}),
        },
      }
    }
    const removable = node.kind === 'step' && canRemove(workflow, node.id)
    return {
      ...placed,
      type: 'step',
      data: {
        ...described,
        chosen: isChosen,
        thumbnail: thumbnailOf(node.id, thumbnails),
        position:
          node.kind === 'canvas'
            ? 'start'
            : node.kind === 'output'
              ? 'end'
              : 'middle',
        deletable: removable,
        onDelete: removable ? onRemoveStep : undefined,
      },
    }
  })
}

/** Whether the step at a diagram node can be removed: any step but the input layer and what holds it. */
function canRemove(workflow: Workflow, stepId: string): boolean {
  const step = findStep(workflow.pipeline, stepId)?.step
  return step !== undefined && canRemoveStep(step)
}

function selectionIsNode(
  selection: Selection,
  node: GraphNode,
  chosen: string | null,
): boolean {
  switch (selection.kind) {
    case 'none':
      return false
    case 'canvas':
      return node.kind === 'canvas'
    case 'inputs':
      return node.kind === 'inputs'
    case 'output':
      return node.kind === 'output'
    case 'step':
      return node.id === chosen
  }
}

function toFlowEdges(edges: ReadonlyArray<GraphEdge>): Edge[] {
  return edges.map((edge) => ({
    id: edge.id,
    source: edge.source,
    target: edge.target,
    sourceHandle: 'out',
    targetHandle: 'in',
  }))
}

/** The workflow as a diagram: the line of steps from the canvas to the output, with each group and embedded document layer a frame around its steps, at any depth. Select a node or a frame to see its options in the panel; steps are added and changed there. A step or a frame is dragged to a new place in the order, with a marker showing where it will go or why it cannot. */
export function WorkflowCanvas(props: WorkflowCanvasProps): React.JSX.Element {
  return (
    <ReactFlowProvider>
      <WorkflowDiagram {...props} />
    </ReactFlowProvider>
  )
}

function WorkflowDiagram({
  workflow,
  selection,
  onSelect,
  onRemoveStep,
  onMoveStep,
  imageName,
}: WorkflowCanvasProps): React.JSX.Element {
  const thumbnails = useShownWorkflowThumbnails(workflow.id)
  const items = useLayerNames(workflow.id)
  const names = useMemo<LayerNames>(
    () => ({ ...items, image: imageName }),
    [items, imageName],
  )
  const lutName = useLutNames(workflow)
  const frameRef = useRef<HTMLDivElement>(null)
  const { screenToFlowPosition } = useReactFlow()
  const graph = useMemo(() => workflowGraph(workflow), [workflow])

  const toDiagram = useCallback(
    (client: DiagramPoint): DiagramPoint | undefined => {
      const box = frameRef.current?.getBoundingClientRect()
      if (box === undefined) return undefined
      const inside =
        client.x >= box.left &&
        client.x <= box.right &&
        client.y >= box.top &&
        client.y <= box.bottom
      return inside ? screenToFlowPosition(client) : undefined
    },
    [screenToFlowPosition],
  )
  const drag = useDiagramDrag({ workflow, graph, toDiagram, onMoveStep })

  const { withSizes, recordSizes } = useNodeSizes()
  const built = useMemo(
    () =>
      toFlowNodes(
        workflow,
        graph.nodes,
        selection,
        names,
        lutName,
        thumbnails,
        onRemoveStep,
        drag.positionOf,
      ),
    [
      workflow,
      graph.nodes,
      selection,
      names,
      lutName,
      thumbnails,
      onRemoveStep,
      drag.positionOf,
    ],
  )
  const nodes = useMemo(() => withSizes(built), [withSizes, built])
  const edges = useMemo(() => toFlowEdges(graph.edges), [graph])

  const handleNodeClick = useCallback(
    (_event: React.MouseEvent, node: DiagramNode): void => {
      onSelect(selectionOf(node.id))
    },
    [onSelect],
  )

  const handlePaneClick = useCallback((): void => {
    onSelect(NO_SELECTION)
  }, [onSelect])

  const { handleDragStart, handleDrag, handleDragStop, handleNodesChange } =
    drag
  const handleNodeDragStart = useCallback(
    (event: MouseEvent | TouchEvent, node: DiagramNode): void => {
      handleDragStart(event, node.id)
    },
    [handleDragStart],
  )
  const handleNodeDrag = useCallback(
    (event: MouseEvent | TouchEvent, node: DiagramNode): void => {
      handleDrag(event, node.id)
    },
    [handleDrag],
  )
  const handleNodeDragStop = useCallback(
    (event: MouseEvent | TouchEvent, node: DiagramNode): void => {
      handleDragStop(event, node.id)
    },
    [handleDragStop],
  )
  const handleChanges = useCallback(
    (changes: NodeChange<DiagramNode>[]): void => {
      recordSizes(changes)
      handleNodesChange(changes)
    },
    [recordSizes, handleNodesChange],
  )

  return (
    <div
      ref={frameRef}
      role="application"
      aria-label="Workflow canvas"
      className="relative size-full min-w-0"
    >
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={NODE_TYPES}
        colorMode="dark"
        fitView
        nodesConnectable={false}
        edgesFocusable={false}
        deleteKeyCode={null}
        selectNodesOnDrag={false}
        nodeDragThreshold={DRAG_THRESHOLD}
        fitViewOptions={FIT_VIEW_OPTIONS}
        proOptions={PRO_OPTIONS}
        onNodeClick={handleNodeClick}
        onPaneClick={handlePaneClick}
        onNodeDragStart={handleNodeDragStart}
        onNodeDrag={handleNodeDrag}
        onNodeDragStop={handleNodeDragStop}
        onNodesChange={handleChanges}
      >
        <Background />
        <Controls showInteractive={false} />
        {drag.target !== undefined && (
          <ViewportPortal>
            <DropMarker
              rect={drag.target.marker}
              refusal={drag.target.problem}
            />
          </ViewportPortal>
        )}
      </ReactFlow>
    </div>
  )
}
