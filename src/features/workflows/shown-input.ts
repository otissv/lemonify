/**
 * The input image a workflow's diagram pictures draw in its Input layer: the
 * one chosen in the filmstrip while it is still an input, else the last added.
 * Undefined when the workflow has no input images.
 */
export function shownInputOf(
  inputs: ReadonlyArray<string>,
  chosen: string | undefined,
): string | undefined {
  if (chosen !== undefined && inputs.includes(chosen)) return chosen
  return inputs.at(-1)
}
