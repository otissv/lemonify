import type { KeybindingHandler } from './keybinding-handler.ts'

/** The handler of every service the API reaches. */
export type Handlers = {
  keybindings: KeybindingHandler
}
