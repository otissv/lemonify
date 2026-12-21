// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { ImageOptionsError } from '../../../src/lib/images/errors.ts'
import {
  documentStepPortraitFocusAddCommand,
  documentStepPortraitFocusDepthCommand,
  documentStepPortraitFocusSetCommand,
  focusChoice,
  focusPointFromFlag,
  settingsFromFlags,
} from './document-step-portrait-focus.ts'

describe('document step portrait-focus (AI tools decisions 25 to 30)', () => {
  it('reads a point on the canvas to focus on', () => {
    expect(focusPointFromFlag('12,34.5')).toEqual({ x: 12, y: 34.5 })
    expect(focusPointFromFlag(undefined)).toBeUndefined()
    for (const text of ['12', 'a,b', '-1,2', '1,2,3'])
      expect(() => focusPointFromFlag(text)).toThrow(ImageOptionsError)
  })

  it('takes the focus, blur strength and depth of field it is given, and leaves the rest', () => {
    expect(
      settingsFromFlags({ focus: 0.4, strength: undefined, depthOfField: 0.2 }),
    ).toEqual({ focus: 0.4, depthOfField: 0.2 })
    expect(settingsFromFlags({})).toEqual({})
  })

  it('refuses a typed focus and a point to focus on together', () => {
    expect(() => focusChoice({ focus: 0.5, focusAt: '1,2' })).toThrow(
      ImageOptionsError,
    )
    expect(focusChoice({ focus: 0.5 })).toEqual({ focus: 0.5 })
    expect(focusChoice({ focusAt: '1,2' })).toEqual({ point: { x: 1, y: 2 } })
  })

  it('adds with every setting as a flag', () => {
    const parsed = documentStepPortraitFocusAddCommand.parse([
      'doc-1',
      '--focus',
      '0.8',
      '--strength',
      '60',
      '--depth-of-field',
      '0.25',
      '--parent',
      'group-1',
      '--index',
      '0',
    ])
    if (parsed.kind !== 'run') throw new Error('Expected a command to run.')
    expect(parsed.options).toMatchObject({
      documentId: 'doc-1',
      focus: 0.8,
      strength: 60,
      depthOfField: 0.25,
      parent: 'group-1',
      index: 0,
    })
  })

  it('sets the settings of a step, and works its depth out again', () => {
    const set = documentStepPortraitFocusSetCommand.parse([
      'doc-1',
      'step-1',
      '--focus-at',
      '3,4',
    ])
    if (set.kind !== 'run') throw new Error('Expected a command to run.')
    expect(set.options).toMatchObject({ stepId: 'step-1', focusAt: '3,4' })
    const depth = documentStepPortraitFocusDepthCommand.parse([
      'doc-1',
      'step-1',
      '--model',
      'depth-anything-v2-small',
    ])
    if (depth.kind !== 'run') throw new Error('Expected a command to run.')
    expect(depth.options).toMatchObject({
      stepId: 'step-1',
      model: 'depth-anything-v2-small',
    })
  })
})
