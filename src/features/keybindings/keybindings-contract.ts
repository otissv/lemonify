import { oc } from '@orpc/contract'

import { describedInput } from '@/features/api/described-input'
import { keybindingsFileShape } from '@/features/keybindings/keybindings-file'
import { keybindingsViewSchema } from '@/features/keybindings/keybindings-view'

const PATH = '/keybindings'
const TAGS = ['Keyboard shortcuts']

export const keybindingsContract = {
  get: oc
    .route({
      method: 'GET',
      path: PATH,
      tags: TAGS,
      summary: 'The keyboard shortcuts in force and what was changed',
    })
    .output(keybindingsViewSchema),
  save: oc
    .route({
      method: 'PUT',
      path: PATH,
      tags: TAGS,
      summary: 'Replaces every change to the default keyboard shortcuts',
    })
    .input(describedInput(keybindingsFileShape))
    .output(keybindingsViewSchema),
}
