/** The Select menu's actions (decision 38 of the painting to-do), named apart from what they do so the keybindings can list them without loading it; the ids are what keys are saved under. */
export const SELECT_ACTIONS = {
  all: 'select.all',
  deselect: 'select.deselect',
  invert: 'select.invert',
  feather: 'select.feather',
  grow: 'select.grow',
  shrink: 'select.shrink',
  refine: 'select.refine',
  colourRange: 'select.colourRange',
  quickMask: 'select.quickMask',
  delete: 'select.delete',
} as const

export function isSelectAction(id: string): boolean {
  return id.startsWith('select.')
}
