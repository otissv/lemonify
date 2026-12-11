import { useCallback, useState } from 'react'
import type { Node, NodeChange } from '@xyflow/react'

type NodeSize = NonNullable<Node['measured']>
type NodeSizes = ReadonlyMap<string, NodeSize>

export interface MeasuredNodes {
  /** The nodes with the size each was last measured at. */
  withSizes: <T extends Node>(nodes: ReadonlyArray<T>) => T[]
  /** Keeps the sizes React Flow measured. */
  recordSizes: (changes: ReadonlyArray<NodeChange>) => void
}

/** The sizes after `changes`; the same map when nothing was measured anew. */
function measuredSizes(
  sizes: NodeSizes,
  changes: ReadonlyArray<NodeChange>,
): NodeSizes {
  let next: Map<string, NodeSize> | undefined
  for (const change of changes) {
    if (change.type !== 'dimensions' || change.dimensions === undefined)
      continue
    const { width, height } = change.dimensions
    const known = (next ?? sizes).get(change.id)
    if (known?.width === width && known.height === height) continue
    next ??= new Map(sizes)
    next.set(change.id, { width, height })
  }
  return next ?? sizes
}

/**
 * A diagram whose nodes are built from the saved pipeline has to give React
 * Flow back the sizes it measured: a node built again without its size is
 * hidden until it is measured once more, and a press in that gap falls
 * through to the diagram and pans it instead of dragging the node.
 */
export function useNodeSizes(): MeasuredNodes {
  const [sizes, setSizes] = useState<NodeSizes>(() => new Map())
  const withSizes = useCallback(
    <T extends Node>(nodes: ReadonlyArray<T>): T[] =>
      nodes.map((node) => {
        const measured = sizes.get(node.id)
        return measured === undefined ? node : { ...node, measured }
      }),
    [sizes],
  )
  const recordSizes = useCallback(
    (changes: ReadonlyArray<NodeChange>): void => {
      setSizes((current) => measuredSizes(current, changes))
    },
    [],
  )
  return { withSizes, recordSizes }
}
