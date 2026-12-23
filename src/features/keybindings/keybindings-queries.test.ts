import { MutationObserver } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { createQueryClient } from '@/features/app/query-client'
import {
  getKeybindings,
  saveKeybindings,
} from '@/features/keybindings/keybindings-client'
import type { KeybindingsFile } from '@/features/keybindings/keybindings-file'
import {
  keybindingsChanged,
  keybindingsQuery,
  saveKeybindingsOptions,
} from '@/features/keybindings/keybindings-queries'
import { keybindingsView } from '@/features/keybindings/keybindings-view'

const FIRST: KeybindingsFile = {
  version: 1,
  bindings: { 'view.fit': ['alt+z'] },
}
const SECOND: KeybindingsFile = { version: 1, bindings: { 'edit.undo': [] } }
const FIRST_SAVED = keybindingsView(FIRST, '2026-01-01T00:00:00.000Z')
const SECOND_SAVED = keybindingsView(SECOND, '2026-01-02T00:00:00.000Z')

let client: QueryClient

function save(overrides: KeybindingsFile) {
  return new MutationObserver(client, saveKeybindingsOptions(client)).mutate(
    overrides,
  )
}

function held() {
  return client.getQueryData(keybindingsQuery.queryKey)
}

beforeEach(async () => {
  client = createQueryClient()
  vi.mocked(getKeybindings).mockClear()
  vi.mocked(saveKeybindings).mockReset()
  await client.prefetchQuery(keybindingsQuery)
})

describe('saving the shortcuts', () => {
  it('puts the new keys in force before the server has answered', async () => {
    vi.mocked(saveKeybindings).mockReturnValue(new Promise(() => undefined))

    void save(FIRST)

    await vi.waitFor(() => expect(held()?.overrides).toEqual(FIRST))
  })

  it('makes a second save on what the first left, and keeps its keys meanwhile', async () => {
    let answer: () => void = () => undefined
    vi.mocked(saveKeybindings)
      .mockReturnValueOnce(
        new Promise((resolve) => {
          answer = () => resolve(FIRST_SAVED)
        }),
      )
      .mockResolvedValueOnce(SECOND_SAVED)

    const first = save(FIRST)
    const second = save(SECOND)
    await vi.waitFor(() => expect(saveKeybindings).toHaveBeenCalledTimes(1))
    answer()
    await first
    expect(held()?.overrides).toEqual(SECOND)
    await second

    expect(saveKeybindings).toHaveBeenLastCalledWith({
      revision: FIRST_SAVED.updatedAt,
      overrides: SECOND,
    })
    expect(held()).toEqual(SECOND_SAVED)
  })

  it('reads the keys again when they are refused', async () => {
    vi.mocked(saveKeybindings).mockRejectedValue(new Error('Out of date.'))

    await expect(save(FIRST)).rejects.toThrow('Out of date.')

    expect(client.getQueryState(keybindingsQuery.queryKey)?.isInvalidated).toBe(
      true,
    )
  })
})

describe('shortcuts saved somewhere else', () => {
  it('are read again only once none are being saved here', async () => {
    let answer: () => void = () => undefined
    vi.mocked(saveKeybindings).mockReturnValue(
      new Promise((resolve) => {
        answer = () => resolve(FIRST_SAVED)
      }),
    )
    const isOld = () =>
      client.getQueryState(keybindingsQuery.queryKey)?.isInvalidated

    const saved = save(FIRST)
    await vi.waitFor(() => expect(saveKeybindings).toHaveBeenCalled())
    const changed = keybindingsChanged(client)
    expect(isOld()).toBe(false)
    answer()
    await Promise.all([saved, changed])

    expect(isOld()).toBe(true)
  })
})
