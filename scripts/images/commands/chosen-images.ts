import type { ImageSelection } from '../../../src/features/sources/image-requests.ts'
import type { App } from '../../../src/server/composition.ts'
import { withWorkers } from '../job-workers.ts'
import { chosenHelp, chosenSynopsis, selectionOf } from './chosen-items.ts'
import type { ChosenOptions } from './chosen-items.ts'

export const CHOSEN_SYNOPSIS = chosenSynopsis('sourceId')

export const CHOSEN_HELP = chosenHelp({
  id: 'sourceId',
  one: 'source',
  command: 'source search',
})

/** Does something with the sources the arguments choose; a search by meaning needs a worker for its text. */
export function withChosen<T>(
  app: App,
  options: ChosenOptions,
  use: (images: ImageSelection) => Promise<T>,
): Promise<T> {
  const images = selectionOf(options, 'sources')
  return options.search === undefined
    ? use(images)
    : withWorkers(app, () => use(images))
}
