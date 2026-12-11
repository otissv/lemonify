// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { ImageOptionsError } from '../../../src/lib/images/errors.ts'
import {
  documentStepClickSelectCommand,
  promptFromFlags,
} from './document-step-click-select.ts'

describe('document step click-select (AI tools decision 15)', () => {
  it("reads points to add, points to leave out and a box, in the layer's own pixels", () => {
    expect(
      promptFromFlags({
        point: ['10,20', '30.5,4'],
        exclude: ['7,8'],
        box: '1,2,30,40',
      }),
    ).toEqual({
      points: [
        { x: 10, y: 20, include: true },
        { x: 30.5, y: 4, include: true },
        { x: 7, y: 8, include: false },
      ],
      box: { left: 1, top: 2, width: 30, height: 40 },
    })
    expect(promptFromFlags({ point: ['-3.5,-2'] }).points).toEqual([
      { x: -3.5, y: -2, include: true },
    ])
    expect(promptFromFlags({ box: '0,0,5,5' })).toEqual({
      points: [],
      box: { left: 0, top: 0, width: 5, height: 5 },
    })
  })

  it('refuses a point or box that is not numbers, and a selection with nowhere to start', () => {
    for (const flags of [
      { point: ['10'] },
      { point: ['a,b'] },
      { point: ['1,2,3'] },
      { box: '1,2,3' },
      { box: '1,2,0,4' },
      {},
      { exclude: ['1,1'] },
    ])
      expect(() => promptFromFlags(flags)).toThrow()
  })

  it('takes --point and --exclude more than once', () => {
    const parsed = documentStepClickSelectCommand.parse([
      'doc-1',
      'step-1',
      '--point',
      '1,2',
      '--point',
      '3,4',
      '--exclude',
      '5,6',
    ])
    if (parsed.kind !== 'run') throw new Error('Expected a command to run.')
    expect(parsed.options).toMatchObject({
      documentId: 'doc-1',
      stepId: 'step-1',
      point: ['1,2', '3,4'],
      exclude: ['5,6'],
      mode: 'add',
      strength: 100,
    })
    expect(promptFromFlags(parsed.options).points).toHaveLength(3)
  })

  it('says where the object is is missing, in plain words', () => {
    expect(() => promptFromFlags({ point: [], exclude: [] })).toThrow(
      ImageOptionsError,
    )
    expect(() => promptFromFlags({ point: [], exclude: [] })).toThrow(
      /drag a box/,
    )
  })
})
