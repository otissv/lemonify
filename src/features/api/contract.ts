import { keybindingsContract } from '@/features/keybindings/keybindings-contract'

export const API_VERSION = '1'
export const API_PREFIX = `/api/v${API_VERSION}` as const

/** Every endpoint of the API: its address, what it takes and what it answers. The server implements it and the client is typed by it. */
export const apiContract = {
  keybindings: keybindingsContract,
}
