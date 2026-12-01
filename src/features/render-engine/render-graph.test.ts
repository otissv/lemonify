import { describe, expect, it } from 'vitest'

import { RenderPlanError } from '@/features/render-engine/render-engine-errors'
import {
  RenderNodeKind,
  planPasses,
} from '@/features/render-engine/render-graph'
import type {
  PassNode,
  RenderNode,
  RenderRequest,
} from '@/features/render-engine/render-graph'
import { RenderProgram } from '@/features/render-engine/programs'
import { PixelSourceKind } from '@/features/render-engine/renderer'
import { solidPixels } from '@/features/render-engine/testing/fake-renderer'

const SIZE = { width: 2, height: 2 }

function image(key: string): RenderNode {
  return {
    kind: RenderNodeKind.Image,
    key,
    source: {
      kind: PixelSourceKind.Pixels,
      pixels: solidPixels(SIZE, [0, 0, 0, 255]),
    },
  }
}

function copy(key: string, input: string): PassNode {
  return {
    kind: RenderNodeKind.Pass,
    key,
    program: RenderProgram.Copy,
    inputs: [input],
    uniforms: [],
    ...SIZE,
  }
}

function keys(
  request: RenderRequest,
  cached: ReadonlyArray<string> = [],
): string[] {
  return planPasses(request, (key) => cached.includes(key)).map(
    (node) => node.key,
  )
}

describe('planPasses: the passes a pipeline needs, worked out once for both engines', () => {
  it('orders each pass after the pictures it reads', () => {
    const request = {
      nodes: [copy('c', 'b'), copy('b', 'a'), image('a')],
      target: 'c',
    }
    expect(keys(request)).toEqual(['a', 'b', 'c'])
  })

  it('skips what is cached and everything only it needed', () => {
    const request = {
      nodes: [image('a'), copy('b', 'a'), copy('c', 'b')],
      target: 'c',
    }
    expect(keys(request, ['b'])).toEqual(['c'])
  })

  it('plans nothing when the target is cached', () => {
    const request = { nodes: [image('a'), copy('b', 'a')], target: 'b' }
    expect(keys(request, ['b'])).toEqual([])
  })

  it('leaves out nodes the target does not need', () => {
    const request = {
      nodes: [image('a'), copy('b', 'a'), copy('unused', 'a')],
      target: 'b',
    }
    expect(keys(request)).toEqual(['a', 'b'])
  })

  it('renders a picture read twice only once', () => {
    const fill: RenderNode = {
      kind: RenderNodeKind.Pass,
      key: 'fill',
      program: RenderProgram.Fill,
      inputs: [],
      uniforms: [0, 0, 0, 1],
      ...SIZE,
    }
    const request = {
      nodes: [
        fill,
        copy('left', 'fill'),
        copy('right', 'fill'),
        copy('top', 'left'),
      ],
      target: 'top',
    }
    expect(keys(request)).toEqual(['fill', 'left', 'top'])
  })

  it('refuses a target that is not in the request', () => {
    expect(() =>
      planPasses({ nodes: [image('a')], target: 'b' }, () => false),
    ).toThrow(new RenderPlanError('Nothing in the request makes "b".'))
  })

  it('refuses a pass that reads a picture nothing makes', () => {
    expect(() =>
      planPasses({ nodes: [copy('b', 'a')], target: 'b' }, () => false),
    ).toThrow(/"b" reads "a", which nothing in the request makes/)
  })

  it('accepts a pass reading a cached picture the request does not make', () => {
    expect(keys({ nodes: [copy('b', 'a')], target: 'b' }, ['a'])).toEqual(['b'])
  })

  it('refuses two nodes with one key', () => {
    expect(() =>
      planPasses({ nodes: [image('a'), image('a')], target: 'a' }, () => false),
    ).toThrow(/Two nodes make "a"/)
  })

  it('refuses a cycle', () => {
    expect(() =>
      planPasses(
        { nodes: [copy('a', 'b'), copy('b', 'a')], target: 'a' },
        () => false,
      ),
    ).toThrow(/"a" depends on itself/)
  })

  it('refuses a pass with the wrong number of inputs for its program', () => {
    const wrong: RenderNode = { ...copy('b', 'a'), inputs: [] }
    expect(() =>
      planPasses({ nodes: [image('a'), wrong], target: 'b' }, () => false),
    ).toThrow(/"b" gives copy 0 inputs; it reads 1/)
  })

  it('refuses a pass with the wrong number of uniforms for its program', () => {
    const wrong: RenderNode = {
      kind: RenderNodeKind.Pass,
      key: 'fill',
      program: RenderProgram.Fill,
      inputs: [],
      uniforms: [1],
      ...SIZE,
    }
    expect(() =>
      planPasses({ nodes: [wrong], target: 'fill' }, () => false),
    ).toThrow(/"fill" gives fill 1 uniforms; it takes 4/)
  })

  it('refuses a uniform that is not a finite number', () => {
    const wrong: RenderNode = {
      kind: RenderNodeKind.Pass,
      key: 'fill',
      program: RenderProgram.Fill,
      inputs: [],
      uniforms: [0, Number.NaN, 0, 1],
      ...SIZE,
    }
    expect(() =>
      planPasses({ nodes: [wrong], target: 'fill' }, () => false),
    ).toThrow(/"fill" has a uniform that is not a finite number/)
  })
})
