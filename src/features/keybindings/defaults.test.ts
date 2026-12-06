import { describe, expect, it } from 'vitest'

import { ACTIONS } from '@/features/keybindings/actions'
import { bindingProblem } from '@/features/keybindings/binding'
import { DEFAULT_KEYBINDINGS } from '@/features/keybindings/defaults'
import { bindingConflicts } from '@/features/keybindings/keybindings-file'

describe('the default key bindings', () => {
  it('name only actions that exist', () => {
    const ids = new Set(ACTIONS.map((action) => action.id))
    for (const id of Object.keys(DEFAULT_KEYBINDINGS.bindings)) {
      expect(ids.has(id), id).toBe(true)
    }
  })

  it('give no key to two actions', () => {
    expect(
      bindingConflicts(DEFAULT_KEYBINDINGS, { version: 1, bindings: {} }),
    ).toEqual([])
  })

  it('use no key the browser keeps', () => {
    for (const list of Object.values(DEFAULT_KEYBINDINGS.bindings)) {
      for (const binding of list)
        expect(bindingProblem(binding), binding).toBeUndefined()
    }
  })

  it('are already written in their canonical form', () => {
    const raw = JSON.stringify(DEFAULT_KEYBINDINGS)
    expect(JSON.parse(raw)).toEqual(DEFAULT_KEYBINDINGS)
  })

  it('bind New document to a key', () => {
    expect(DEFAULT_KEYBINDINGS.bindings['file.newDocument']).toEqual(['alt+n'])
  })

  it('bind undo and redo', () => {
    expect(DEFAULT_KEYBINDINGS.bindings['edit.undo']).toEqual(['mod+z'])
    expect(DEFAULT_KEYBINDINGS.bindings['edit.redo']).toContain('mod+shift+z')
  })

  it("bind the layer tools to Photoshop's letters, Smudge to none yet (agent painting decisions 10 and 11)", () => {
    const { bindings } = DEFAULT_KEYBINDINGS
    expect(bindings['layer.brush']).toEqual(['b'])
    expect(bindings['layer.eraser']).toEqual(['e'])
    expect(bindings['layer.clone']).toEqual(['s'])
    expect(bindings['layer.heal']).toEqual(['j'])
    expect(bindings['layer.shapes']).toEqual(['u'])
    expect(bindings['layer.shapes.next']).toEqual(['shift+u'])
    expect(bindings['layer.fills']).toEqual(['g'])
    expect(bindings['layer.fills.next']).toEqual(['shift+g'])
    expect(bindings['layer.smudge']).toBeUndefined()
  })

  it('give the actions that add a step or an AI tool no key', () => {
    for (const id of Object.keys(DEFAULT_KEYBINDINGS.bindings)) {
      expect(id.startsWith('tool.'), id).toBe(false)
    }
  })
})
