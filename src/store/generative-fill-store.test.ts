import { beforeEach, describe, expect, it } from 'vitest'

import {
  INITIAL_GENERATIVE_FILL_STATE,
  useGenerativeFillStore,
} from './generative-fill-store'

const AREA = {
  strokes: [{ radius: 2, points: [{ x: 1, y: 1 }] }],
  rectangles: [],
}

describe('what generative fill remembers on each document (AI tools decision 104)', () => {
  beforeEach(() => {
    useGenerativeFillStore.setState(INITIAL_GENERATIVE_FILL_STATE)
  })

  it('keeps the prompt being written', () => {
    useGenerativeFillStore.getState().setPrompt('doc', 'a bench')
    expect(useGenerativeFillStore.getState().documents.doc?.prompt).toBe(
      'a bench',
    )
  })

  it('remembers the last fill, so "Try again" fills the same area with the same prompt', () => {
    const { setPrompt, filled } = useGenerativeFillStore.getState()
    setPrompt('doc', 'a bench')
    filled('doc', { layerId: 'layer', area: AREA, prompt: 'a bench', seed: 7 })
    expect(useGenerativeFillStore.getState().documents.doc).toEqual({
      prompt: 'a bench',
      lastFill: { layerId: 'layer', area: AREA, prompt: 'a bench', seed: 7 },
    })
  })

  it('keeps each document apart', () => {
    useGenerativeFillStore.getState().setPrompt('one', 'a bench')
    expect(useGenerativeFillStore.getState().documents.two).toBeUndefined()
  })
})
