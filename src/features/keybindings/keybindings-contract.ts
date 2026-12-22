import { describedInput } from '@/features/api/described-input'
import { endpoint } from '@/features/api/endpoint'
import { keybindingsChangeShape } from '@/features/keybindings/keybindings-file'
import { keybindingsViewSchema } from '@/features/keybindings/keybindings-view'

const PATH = '/keybindings'
const TAGS = ['Keyboard shortcuts']

export const keybindingsContract = {
  get: endpoint({
    method: 'GET',
    path: PATH,
    tags: TAGS,
    summary: 'The keyboard shortcuts in force and what was changed',
  }).output(keybindingsViewSchema),
  save: endpoint(
    {
      method: 'PUT',
      path: PATH,
      tags: TAGS,
      summary: 'Replaces every change to the default keyboard shortcuts',
      description:
        'Name the updatedAt the change was made on as its revision. It is refused with out_of_date when the shortcuts were saved again since.',
    },
    ['invalid_input', 'unknown_action', 'key_in_use', 'out_of_date'],
  )
    .input(describedInput(keybindingsChangeShape))
    .output(keybindingsViewSchema),
}
