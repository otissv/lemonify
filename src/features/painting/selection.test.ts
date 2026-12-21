import { describe, expect, it } from 'vitest'

import {
  MAX_SELECTION_STEPS,
  SelectionEditError,
  SelectionSchema,
  canvasSelection,
  editedSelection,
  selectionProblem,
} from './selection'
import type { Selection, SelectionShape } from './selection'

const RECTANGLE: Selection = {
  steps: [
    {
      op: 'shape',
      mode: 'add',
      strength: 100,
      shape: { kind: 'rectangle', from: [2, 2], to: [8, 6] },
    },
  ],
}

describe('a selection (painting decisions 36 and 41)', () => {
  it('is a list of steps in the layer coordinates: shapes added, taken away or intersected, then inverted, feathered, grown or shrunk', () => {
    const selection: Selection = {
      steps: [
        {
          op: 'shape',
          mode: 'add',
          strength: 100,
          shape: { kind: 'ellipse', centre: [10, 10], radii: [5, 4] },
        },
        {
          op: 'shape',
          mode: 'subtract',
          strength: 100,
          shape: {
            kind: 'lasso',
            points: [
              [0, 0],
              [4, 0],
              [2, 3],
            ],
          },
        },
        {
          op: 'shape',
          mode: 'intersect',
          strength: 100,
          shape: { kind: 'area', area: { top: 0, rows: [[0, 20]] } },
        },
        { op: 'invert' },
        { op: 'feather', radius: 2.5 },
        { op: 'grow', by: -3 },
      ],
    }

    expect(SelectionSchema.parse(selection)).toEqual(selection)
  })

  it('starts with a shape, since there is nothing yet to invert, feather or grow', () => {
    expect(selectionProblem({ steps: [{ op: 'invert' }] })).toBe(
      'steps: A selection starts with a shape.',
    )
    expect(selectionProblem({ steps: [] })).toBe(
      'steps: A selection starts with a shape.',
    )
  })

  it('has at most so many steps', () => {
    const steps = Array.from(
      { length: MAX_SELECTION_STEPS + 1 },
      () => RECTANGLE.steps[0],
    )
    expect(selectionProblem({ steps })).toBe(
      `steps: A selection can have at most ${MAX_SELECTION_STEPS} steps.`,
    )
  })

  it('refuses a lasso of fewer than three points, a feather of no width and a grow of nothing', () => {
    expect(
      selectionProblem({
        steps: [
          {
            op: 'shape',
            mode: 'add',
            strength: 100,
            shape: {
              kind: 'lasso',
              points: [
                [0, 0],
                [1, 1],
              ],
            },
          },
        ],
      }),
    ).toBe('steps.0.shape.points: A lasso needs at least three points.')
    expect(
      selectionProblem({
        steps: [...RECTANGLE.steps, { op: 'feather', radius: 0 }],
      }),
    ).toMatch(/^steps\.1\.radius: /)
    expect(
      selectionProblem({ steps: [...RECTANGLE.steps, { op: 'grow', by: 0 }] }),
    ).toBe('steps.1.by: Grow or shrink by at least one pixel.')
  })

  it('refuses a rectangle or an ellipse with no size', () => {
    expect(
      selectionProblem({
        steps: [
          {
            op: 'shape',
            mode: 'add',
            strength: 100,
            shape: { kind: 'rectangle', from: [2, 2], to: [2, 8] },
          },
        ],
      }),
    ).toBe('steps.0.shape: A rectangle needs a width and a height.')
    expect(
      selectionProblem({
        steps: [
          {
            op: 'shape',
            mode: 'add',
            strength: 100,
            shape: { kind: 'ellipse', centre: [2, 2], radii: [0, 3] },
          },
        ],
      }),
    ).toMatch(/^steps\.0\.shape\.radii\.0: /)
  })
})

const BOX: SelectionShape = { kind: 'rectangle', from: [0, 0], to: [10, 10] }
const DOT: SelectionShape = { kind: 'ellipse', centre: [5, 5], radii: [2, 2] }

describe('refining the edge, as Select and Mask does (masks decision 13)', () => {
  it('keeps smooth, contrast and shift edge steps, within their limits', () => {
    const refined: Selection = {
      steps: [
        ...RECTANGLE.steps,
        { op: 'smooth', radius: 3 },
        { op: 'contrast', amount: 40 },
        { op: 'shift-edge', by: -25 },
      ],
    }

    expect(SelectionSchema.parse(refined)).toEqual(refined)
    for (const step of [
      { op: 'smooth', radius: 0 },
      { op: 'contrast', amount: 0 },
      { op: 'contrast', amount: 101 },
      { op: 'shift-edge', by: 0 },
      { op: 'shift-edge', by: 101 },
    ])
      expect(
        SelectionSchema.safeParse({ steps: [...RECTANGLE.steps, step] })
          .success,
      ).toBe(false)
  })

  it('adds the refinements given in the order Select and Mask works them: smooth, feather, contrast, then shift edge', () => {
    const next = editedSelection(RECTANGLE, {
      shiftEdge: 20,
      contrast: 30,
      feather: 2,
      smooth: 1,
    })

    expect(next.steps.slice(1)).toEqual([
      { op: 'smooth', radius: 1 },
      { op: 'feather', radius: 2 },
      { op: 'contrast', amount: 30 },
      { op: 'shift-edge', by: 20 },
    ])
  })

  it('refuses refining when nothing is selected', () => {
    expect(() => editedSelection(undefined, { contrast: 30 })).toThrow(
      SelectionEditError,
    )
  })
})

describe('editing a selection, as both front doors do (painting decisions 37 and 41)', () => {
  it('starts a new selection from a shape, whatever was selected before', () => {
    const before = editedSelection(undefined, {
      shape: { mode: 'new', shape: DOT, strength: 100 },
    })
    expect(
      editedSelection(before, {
        shape: { mode: 'new', shape: BOX, strength: 100 },
      }),
    ).toEqual({
      steps: [{ op: 'shape', mode: 'add', strength: 100, shape: BOX }],
    })
  })

  it('adds, takes away or keeps the overlap of a shape with what is selected', () => {
    const before = editedSelection(undefined, {
      shape: { mode: 'new', shape: BOX, strength: 100 },
    })
    expect(
      editedSelection(before, {
        shape: { mode: 'subtract', shape: DOT, strength: 100 },
      }).steps,
    ).toEqual([
      { op: 'shape', mode: 'add', strength: 100, shape: BOX },
      { op: 'shape', mode: 'subtract', strength: 100, shape: DOT },
    ])
    expect(
      editedSelection(undefined, {
        shape: { mode: 'add', shape: DOT, strength: 100 },
      }).steps,
    ).toEqual([{ op: 'shape', mode: 'add', strength: 100, shape: DOT }])
  })

  it("keeps the shape's strength (masks decision 19), whether it starts a selection or joins one", () => {
    const started = editedSelection(undefined, {
      shape: { mode: 'new', shape: BOX, strength: 30 },
    })
    const joined = editedSelection(started, {
      shape: { mode: 'subtract', shape: DOT, strength: 40 },
    })

    expect(joined.steps).toEqual([
      { op: 'shape', mode: 'add', strength: 30, shape: BOX },
      { op: 'shape', mode: 'subtract', strength: 40, shape: DOT },
    ])
    expect(() =>
      editedSelection(started, {
        shape: { mode: 'add', shape: DOT, strength: 101 },
      }),
    ).toThrow(SelectionEditError)
  })

  it('inverts, then feathers, then grows or shrinks, in that order', () => {
    const edited = editedSelection(undefined, {
      shape: { mode: 'new', shape: BOX, strength: 100 },
      invert: true,
      feather: 3,
      grow: -2,
    })
    expect(edited.steps.slice(1)).toEqual([
      { op: 'invert' },
      { op: 'feather', radius: 3 },
      { op: 'grow', by: -2 },
    ])
  })

  it('refuses to change a selection there is not, or to take from or overlap nothing', () => {
    expect(() => editedSelection(undefined, { invert: true })).toThrow(
      new SelectionEditError('Select an area first.'),
    )
    expect(() =>
      editedSelection(undefined, {
        shape: { mode: 'intersect', shape: DOT, strength: 100 },
      }),
    ).toThrow(SelectionEditError)
  })

  it('refuses an edit that changes nothing, and one past the limits, naming the field', () => {
    expect(() => editedSelection(undefined, {})).toThrow(SelectionEditError)
    expect(() =>
      editedSelection(undefined, {
        shape: { mode: 'new', shape: BOX, strength: 100 },
        feather: 0,
      }),
    ).toThrow(/^steps\.1\.radius: /)
  })

  it('selects all of the layer over the canvas as the clip outlines it', () => {
    const clip = [
      [0, 0],
      [8, 0],
      [8, 6],
      [0, 6],
    ] as const
    expect(canvasSelection(clip)).toEqual({
      steps: [
        {
          op: 'shape',
          mode: 'add',
          strength: 100,
          shape: {
            kind: 'lasso',
            points: [
              [0, 0],
              [8, 0],
              [8, 6],
              [0, 6],
            ],
          },
        },
      ],
    })
  })
})
