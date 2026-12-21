import type { LayerToolOptionsProps } from '@/features/layer-tools/layer-tool'
import { ToolHint } from '@/features/painting/stroke-tool-options'

export const FOCUS_TOOL_HINT =
  'Click what should stay sharp. The focus becomes the depth there.'

/** The Focus tool's options: how to use it; it has no settings of its own. */
export function FocusToolOptions(
  _props: LayerToolOptionsProps,
): React.JSX.Element {
  return <ToolHint>{FOCUS_TOOL_HINT}</ToolHint>
}
