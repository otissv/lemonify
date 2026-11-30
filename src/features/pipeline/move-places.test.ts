import { describe, expect, it } from 'vitest'

import { applyChange } from '@/features/pipeline/document-change'
import {
  MAX_NESTING_DEPTH,
  createEmbeddedDocumentStep,
  createGroupStep,
  createSharpStep,
  findStep,
} from '@/features/pipeline/pipeline'
import type { GroupMember } from '@/features/pipeline/pipeline'
import { GROUP_HOLDS_NO_EMBEDDED } from '@/features/pipeline/pipeline'
import { TOO_DEEP } from '@/features/pipeline/pipeline-limits'
import {
  TOP_PLACE_LABEL,
  moveToChange,
  movePlaces,
} from '@/features/pipeline/move-places'
import { pipelineOf } from '@/test/pipelines'

function nestedGroups(depth: number, inner: GroupMember[]) {
  let group = createGroupStep(inner, 'Level 1')
  for (let level = 2; level <= depth; level += 1) {
    group = createGroupStep([group], `Level ${level}`)
  }
  return group
}

describe('movePlaces', () => {
  it('lists every other list a top-level step can go into, at its end, leaving out the list it is in', () => {
    const blur = createSharpStep('blur')
    const inGroup = createSharpStep('rotate')
    const group = createGroupStep([inGroup], 'Look')
    const embedded = createEmbeddedDocumentStep([], 'Badge')
    const pipeline = pipelineOf(blur, group, embedded)

    expect(movePlaces(pipeline, blur.id)).toEqual([
      { key: group.id, label: 'Look', parentId: group.id, index: 1 },
      { key: embedded.id, label: 'Badge', parentId: embedded.id, index: 0 },
    ])
  })

  it('puts a step taken out of a container just after that container in the list around it', () => {
    const inner = createSharpStep('blur')
    const group = createGroupStep([inner], 'Look')
    const after = createSharpStep('rotate')
    const pipeline = pipelineOf(group, after)

    const [top] = movePlaces(pipeline, inner.id)
    expect(top).toEqual({ key: 'top', label: TOP_PLACE_LABEL, index: 1 })
    if (top === undefined) throw new Error('expected a place')

    const moved = applyChange(pipeline, moveToChange(inner.id, top))
    expect(moved.steps.map(({ id }) => id)).toEqual([
      group.id,
      inner.id,
      after.id,
    ])
  })

  it('names a container inside another by its path, and goes just after the inner container when leaving it for the outer', () => {
    const leaf = createSharpStep('blur')
    const inner = createGroupStep([leaf], 'Inner')
    const sibling = createSharpStep('rotate')
    const outer = createEmbeddedDocumentStep([inner, sibling], 'Outer')
    const pipeline = pipelineOf(outer)

    expect(movePlaces(pipeline, leaf.id)).toEqual([
      { key: 'top', label: TOP_PLACE_LABEL, index: 1 },
      { key: outer.id, label: 'Outer', parentId: outer.id, index: 1 },
    ])
    expect(movePlaces(pipeline, sibling.id)).toEqual([
      { key: 'top', label: TOP_PLACE_LABEL, index: 1 },
      { key: inner.id, label: 'Outer › Inner', parentId: inner.id, index: 1 },
    ])
  })

  it('never offers a container itself or anything inside it', () => {
    const leaf = createSharpStep('blur')
    const inner = createGroupStep([leaf], 'Inner')
    const outer = createGroupStep([inner], 'Outer')
    const other = createGroupStep([], 'Other')
    const pipeline = pipelineOf(outer, other)

    expect(movePlaces(pipeline, outer.id).map(({ key }) => key)).toEqual([
      other.id,
    ])
  })

  it("gives the core's reason for a place that cannot take the step", () => {
    const embedded = createEmbeddedDocumentStep([], 'Badge')
    const group = createGroupStep([], 'Look')
    const pipeline = pipelineOf(embedded, group)

    expect(movePlaces(pipeline, embedded.id)).toEqual([
      {
        key: group.id,
        label: 'Look',
        parentId: group.id,
        index: 0,
        problem: GROUP_HOLDS_NO_EMBEDDED,
      },
    ])
  })

  it('refuses a place that would nest deeper than the limit', () => {
    const deepest = nestedGroups(MAX_NESTING_DEPTH, [])
    const group = createGroupStep([createSharpStep('blur')], 'Small')
    const pipeline = pipelineOf(deepest, group)

    const places = movePlaces(pipeline, group.id)
    const innermost = places.at(-1)
    expect(innermost?.problem).toBe(TOO_DEEP)
    expect(places[0]?.problem).toBeUndefined()
  })

  it('offers nothing for a step that is not in the pipeline', () => {
    expect(movePlaces(pipelineOf(createSharpStep('blur')), 'gone')).toEqual([])
  })
})

describe('moveToChange', () => {
  it('is the move-step change the core applies, as one change', () => {
    const blur = createSharpStep('blur')
    const group = createGroupStep([createSharpStep('rotate')], 'Look')
    const pipeline = pipelineOf(blur, group)
    const [place] = movePlaces(pipeline, blur.id)
    if (place === undefined) throw new Error('expected a place')

    const change = moveToChange(blur.id, place)
    expect(change).toEqual({
      type: 'move-step',
      stepId: blur.id,
      to: 1,
      parentId: group.id,
    })
    const moved = applyChange(pipeline, change)
    expect(findStep(moved, blur.id)).toMatchObject({
      parentId: group.id,
      index: 1,
    })
  })
})
