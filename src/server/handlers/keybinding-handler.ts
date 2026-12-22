import type { KeybindingsView } from '@/features/keybindings/keybindings-view'

import type { KeybindingService } from '../services/keybinding-service.ts'
import type { HandlerContext } from './handler-context.ts'

export class KeybindingHandler {
  readonly #keybindings: KeybindingService

  constructor(keybindings: KeybindingService) {
    this.#keybindings = keybindings
  }

  get({ actor }: HandlerContext): Promise<KeybindingsView> {
    return this.#keybindings.get(actor)
  }

  save({ actor, body }: HandlerContext): Promise<KeybindingsView> {
    return this.#keybindings.save(actor, body)
  }
}
