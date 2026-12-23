import type { CaptionHandler } from './caption-handler.ts'
import type { ChosenImagesHandler } from './chosen-images-handler.ts'
import type { CreateFromHandler } from './create-from-handler.ts'
import type { DocumentBundleHandler } from './document-bundle-handler.ts'
import type { DocumentHandler } from './document-handler.ts'
import type { JobHandler } from './job-handler.ts'
import type { KeybindingHandler } from './keybinding-handler.ts'
import type { RenderHandler } from './render-handler.ts'
import type { SearchHandler } from './search-handler.ts'
import type { SourceHandler } from './source-handler.ts'
import type { TextReadingHandler } from './text-reading-handler.ts'
import type { WorkflowHandler } from './workflow-handler.ts'

/** The handler of every service the API reaches. */
export type Handlers = {
  bundles: DocumentBundleHandler
  captions: CaptionHandler
  chosenImages: ChosenImagesHandler
  createFrom: CreateFromHandler
  documents: DocumentHandler
  jobs: JobHandler
  keybindings: KeybindingHandler
  renders: RenderHandler
  search: SearchHandler
  sources: SourceHandler
  texts: TextReadingHandler
  workflows: WorkflowHandler
}
