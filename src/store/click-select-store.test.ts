import { beforeEach, describe, expect, it } from 'vitest'

import {
  INITIAL_CLICK_SELECT_STATE,
  marksPrompt,
  useClickSelectStore,
} from './click-select-store.ts'

const ADD = { x: 1, y: 2, include: true }
const LEAVE_OUT = { x: 3, y: 4, include: false }
const BOX = { left: 0, top: 0, width: 5, height: 6 }
const OTHER_BOX = { left: 1, top: 1, width: 2, height: 2 }
const SELECTION = {
  greys: Uint8Array.of(9),
  width: 1,
  height: 1,
  left: 0,
  top: 0,
}

function session() {
  return useClickSelectStore.getState().sessions.doc
}

function prompt() {
  return marksPrompt(session()?.marks ?? [])
}

describe('the clicks of Click to select on each document (AI tools decision 15)', () => {
  beforeEach(() => {
    useClickSelectStore.setState(INITIAL_CLICK_SELECT_STATE)
  })

  it("starts with no clicks on a pixel layer for a step's mask, and stops", () => {
    const { start, stop } = useClickSelectStore.getState()
    start('doc', 'step', 'layer')
    expect(session()).toEqual({
      stepId: 'step',
      fromId: 'layer',
      marks: [],
      selection: undefined,
    })
    stop('doc')
    expect(session()).toBeUndefined()
  })

  it('keeps points and the last box dragged, and takes them back last first', () => {
    const { start, addPoint, setBox, undo } = useClickSelectStore.getState()
    start('doc', 'step', 'layer')
    addPoint('doc', ADD)
    setBox('doc', BOX)
    addPoint('doc', LEAVE_OUT)
    setBox('doc', OTHER_BOX)
    expect(prompt()).toEqual({ points: [ADD, LEAVE_OUT], box: OTHER_BOX })
    undo('doc')
    expect(prompt()).toEqual({ points: [ADD, LEAVE_OUT], box: BOX })
    undo('doc')
    expect(prompt()).toEqual({ points: [ADD], box: BOX })
    undo('doc')
    expect(prompt()).toEqual({ points: [ADD], box: undefined })
    undo('doc')
    undo('doc')
    expect(prompt()).toEqual({ points: [], box: undefined })
  })

  it('forgets what was selected when the clicks change, and clears everything', () => {
    const { start, addPoint, showSelection, clear } =
      useClickSelectStore.getState()
    start('doc', 'step', 'layer')
    addPoint('doc', ADD)
    showSelection('doc', SELECTION)
    expect(session()?.selection).toBe(SELECTION)
    addPoint('doc', LEAVE_OUT)
    expect(session()?.selection).toBeUndefined()
    showSelection('doc', SELECTION)
    clear('doc')
    expect(session()).toMatchObject({ marks: [], selection: undefined })
  })

  it('starts again with no clicks on another layer', () => {
    const { start, addPoint } = useClickSelectStore.getState()
    start('doc', 'step', 'one')
    addPoint('doc', ADD)
    start('doc', 'step', 'two')
    expect(session()).toMatchObject({ fromId: 'two', marks: [] })
  })

  it('ignores clicks on a document where it is not open', () => {
    const { addPoint, setBox, showSelection } = useClickSelectStore.getState()
    addPoint('doc', ADD)
    setBox('doc', BOX)
    showSelection('doc', SELECTION)
    expect(session()).toBeUndefined()
  })
})
