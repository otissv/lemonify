import type { LayerTarget } from '@/features/layer-tools/layer-target'
import type { LayerToolDefinition } from '@/features/layer-tools/layer-tool'
import { MaskViewOptions } from '@/features/masks/mask-view-options'

interface LayerToolOptionsProps {
  documentId: string
  /** The picked tool; the tab is disabled while there is none. */
  tool: LayerToolDefinition | undefined
  /** What the tools work on, a layer or a mask, which a tool's settings can differ by. */
  target: LayerTarget | undefined
}

/** The Tool options tab: the picked layer tool's name and its settings. */
export function LayerToolOptions({
  documentId,
  tool,
  target,
}: LayerToolOptionsProps): React.JSX.Element | null {
  if (tool === undefined) return null
  const { Options } = tool

  return (
    <section
      className="flex flex-col gap-3 p-4"
      aria-labelledby="layer-tool-options-heading"
    >
      <h3 id="layer-tool-options-heading" className="text-body-md font-medium">
        {tool.label}
      </h3>
      <Options documentId={documentId} target={target} />
      {target?.kind === 'mask' ? (
        <MaskViewOptions documentId={documentId} />
      ) : null}
    </section>
  )
}
