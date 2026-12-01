import { beforeEach, describe, expect, it, vi } from 'vitest'

import { useColourPickStore } from './colour-pick'

const RED = { r: 255, g: 0, b: 0, alpha: 1 }

describe('picking a colour from the picture', () => {
  beforeEach(() => {
    useColourPickStore.getState().reset()
  })

  it('hands the colour picked to the eyedropper that asked, once', () => {
    const picked = vi.fn()
    useColourPickStore.getState().start('a', picked)
    expect(useColourPickStore.getState().owner).toBe('a')

    useColourPickStore.getState().finish(RED)
    useColourPickStore.getState().finish(RED)

    expect(picked).toHaveBeenCalledTimes(1)
    expect(picked).toHaveBeenCalledWith(RED)
    expect(useColourPickStore.getState().owner).toBeUndefined()
  })

  it('lets a new eyedropper take over, and the old one never hears back', () => {
    const first = vi.fn()
    const second = vi.fn()
    useColourPickStore.getState().start('a', first)
    useColourPickStore.getState().start('b', second)

    useColourPickStore.getState().finish(RED)

    expect(first).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledWith(RED)
  })

  it('is dropped by Escape or by the eyedropper that asked, and not by another', () => {
    const picked = vi.fn()
    useColourPickStore.getState().start('a', picked)
    useColourPickStore.getState().cancel('b')
    expect(useColourPickStore.getState().owner).toBe('a')

    useColourPickStore.getState().cancel('a')
    expect(useColourPickStore.getState().owner).toBeUndefined()

    useColourPickStore.getState().start('a', picked)
    useColourPickStore.getState().cancel()
    useColourPickStore.getState().finish(RED)
    expect(picked).not.toHaveBeenCalled()
  })

  it('knows whether a picture to pick from is on screen', () => {
    expect(useColourPickStore.getState().surfaces).toBe(0)
    const leave = useColourPickStore.getState().addSurface()
    const leaveToo = useColourPickStore.getState().addSurface()
    expect(useColourPickStore.getState().surfaces).toBe(2)

    leave()
    leave()
    leaveToo()

    expect(useColourPickStore.getState().surfaces).toBe(0)
  })

  it('drops a pick when the last picture leaves the screen', () => {
    const leave = useColourPickStore.getState().addSurface()
    useColourPickStore.getState().start('a', vi.fn())

    leave()

    expect(useColourPickStore.getState().owner).toBeUndefined()
  })
})
