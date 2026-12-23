import type { CreateFromHandler } from './create-from-handler.ts'
import type { DocumentBundleHandler } from './document-bundle-handler.ts'
import type { DocumentHandler } from './document-handler.ts'
import type { KeybindingHandler } from './keybinding-handler.ts'
import type { RenderHandler } from './render-handler.ts'

/** The handler of every service the API reaches. */
export type Handlers = {
  bundles: DocumentBundleHandler
  createFrom: CreateFromHandler
  documents: DocumentHandler
  keybindings: KeybindingHandler
  renders: RenderHandler
}
