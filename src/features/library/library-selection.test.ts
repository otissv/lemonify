import { describe, expect, it } from 'vitest'

import {
  NO_SELECTION,
  atLeastOne,
  onlyAnchor,
  SelectMode,
  keepExisting,
  selectAll,
  selectImage,
} from '@/features/library/library-selection'

const SHOWN = ['a', 'b', 'c', 'd', 'e']

describe('selectAll', () => {
  it('selects every image shown, in order, keeping the anchor when it is one of them', () => {
    expect(selectAll(NO_SELECTION, SHOWN)).toEqual({
      ids: SHOWN,
      anchor: 'a',
    })
    expect(selectAll({ ids: ['c'], anchor: 'c' }, SHOWN)).toEqual({
      ids: SHOWN,
      anchor: 'c',
    })
    expect(selectAll(NO_SELECTION, [])).toEqual(NO_SELECTION)
  })
})

describe('selectImage', () => {
  it('selects only the image clicked', () => {
    const first = selectImage(NO_SELECTION, SHOWN, 'b', SelectMode.Only)
    expect(first).toEqual({ ids: ['b'], anchor: 'b' })
    expect(selectImage(first, SHOWN, 'd', SelectMode.Only)).toEqual({
      ids: ['d'],
      anchor: 'd',
    })
  })

  it('adds or takes out one image with Toggle, in the order shown', () => {
    const one = selectImage(NO_SELECTION, SHOWN, 'd', SelectMode.Toggle)
    const two = selectImage(one, SHOWN, 'b', SelectMode.Toggle)
    expect(two).toEqual({ ids: ['b', 'd'], anchor: 'b' })
    expect(selectImage(two, SHOWN, 'd', SelectMode.Toggle)).toEqual({
      ids: ['b'],
      anchor: 'd',
    })
  })

  it('selects every image from the anchor to the one clicked with Range, either way', () => {
    const anchored = selectImage(NO_SELECTION, SHOWN, 'b', SelectMode.Only)
    expect(selectImage(anchored, SHOWN, 'd', SelectMode.Range)).toEqual({
      ids: ['b', 'c', 'd'],
      anchor: 'b',
    })
    const back = selectImage(
      selectImage(NO_SELECTION, SHOWN, 'd', SelectMode.Only),
      SHOWN,
      'a',
      SelectMode.Range,
    )
    expect(back).toEqual({ ids: ['a', 'b', 'c', 'd'], anchor: 'd' })
  })

  it('treats Range with no anchor, or an anchor no longer shown, as selecting only the image', () => {
    expect(selectImage(NO_SELECTION, SHOWN, 'c', SelectMode.Range)).toEqual({
      ids: ['c'],
      anchor: 'c',
    })
    expect(
      selectImage({ ids: ['x'], anchor: 'x' }, SHOWN, 'c', SelectMode.Range),
    ).toEqual({ ids: ['c'], anchor: 'c' })
  })
})

describe('keepExisting', () => {
  it('drops the images that are gone, and the anchor with them', () => {
    expect(
      keepExisting({ ids: ['a', 'b', 'c'], anchor: 'b' }, ['a', 'c']),
    ).toEqual({ ids: ['a', 'c'], anchor: undefined })
  })

  it('gives back the same selection when nothing is gone', () => {
    const selection = { ids: ['a'], anchor: 'a' }
    expect(keepExisting(selection, ['a', 'b'])).toBe(selection)
  })
})

describe('atLeastOne', () => {
  it('selects the first shown when nothing is', () => {
    expect(atLeastOne(NO_SELECTION, ['a', 'b'])).toEqual({
      ids: ['a'],
      anchor: 'a',
    })
  })

  it('keeps a selection that has something', () => {
    const selection = { ids: ['b'], anchor: 'b' }
    expect(atLeastOne(selection, ['a', 'b'])).toBe(selection)
  })

  it('selects nothing when nothing is shown', () => {
    expect(atLeastOne(NO_SELECTION, [])).toBe(NO_SELECTION)
  })
})

describe('onlyAnchor', () => {
  it('keeps only the image last chosen', () => {
    expect(onlyAnchor({ ids: ['a', 'b'], anchor: 'b' })).toEqual({
      ids: ['b'],
      anchor: 'b',
    })
  })

  it('keeps nothing when nothing was chosen', () => {
    expect(onlyAnchor({ ids: ['a'], anchor: undefined })).toBe(NO_SELECTION)
  })
})
