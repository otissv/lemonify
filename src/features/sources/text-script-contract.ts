import { describedInput } from '@/features/api/described'
import { endpoint } from '@/features/api/endpoint'
import {
  textScriptChangeSchema,
  textScriptViewSchema,
} from '@/features/sources/picture-text'

const PATH = '/text-script'
const TAGS = ['Images']

export const textScriptContract = {
  get: endpoint({
    method: 'GET',
    path: PATH,
    tags: TAGS,
    summary: 'The script the text in your images is read in, and the others',
  }).output(textScriptViewSchema),
  save: endpoint(
    {
      method: 'PUT',
      path: PATH,
      tags: TAGS,
      summary: 'Chooses the script the text in your images is read in',
      description:
        'Another script has all your images read again in the background; until then their old text is still found by search. Name the updatedAt the choice was made on as its revision.',
    },
    ['invalid_input', 'out_of_date'],
  )
    .input(describedInput(textScriptChangeSchema))
    .output(textScriptViewSchema),
}
