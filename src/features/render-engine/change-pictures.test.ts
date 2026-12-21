import { describe, expect, it } from 'vitest'

import {
  ChangePictures,
  FOLLOWED_SERIES,
} from '@/features/render-engine/change-pictures'
import { RenderProgram } from '@/features/render-engine/programs'
import { RenderCache } from '@/features/render-engine/render-cache'
import { RenderNodeKind } from '@/features/render-engine/render-graph'
import type {
  RenderNode,
  RenderRequest,
} from '@/features/render-engine/render-graph'
import { FakeRenderer } from '@/features/render-engine/testing/fake-renderer'
import { TexturePool } from '@/features/render-engine/texture-pool'

const SIZE = { width: 3, height: 2 }

const IMAGE: RenderNode = { kind: RenderNodeKind.Image, key: 'image' }

function laid(key: string, series: string, input = 'image'): RenderNode {
  return { kind: RenderNodeKind.Laid, key, input, ...SIZE, series }
}

function pass(key: string, ...inputs: string[]): RenderNode {
  return {
    kind: RenderNodeKind.Pass,
    key,
    program: RenderProgram.Copy,
    inputs,
    uniforms: [],
    ...SIZE,
  }
}

/** A change of the stroke `series`: the stroke laid on the image, a pass over it, and a pass that reads only the image. */
function change(series: string, revision: number): RenderRequest {
  const stroke = `${series}-laid-${revision}`
  const over = `${series}-over-${revision}`
  return {
    nodes: [
      IMAGE,
      laid(stroke, series),
      pass(over, stroke),
      pass('beside', 'image'),
    ],
    targets: [over, 'beside'],
  }
}

function setUp(): { cache: RenderCache; pool: TexturePool } {
  const pool = new TexturePool(new FakeRenderer(), 1024 * 1024)
  const cache = new RenderCache(pool)
  pool.setEvictor(cache)
  return { cache, pool }
}

/** Puts a picture in the cache for every node of the request, as drawing it would, then says it is drawn. */
function draw(
  request: RenderRequest,
  pictures: ChangePictures,
  { cache, pool }: { cache: RenderCache; pool: TexturePool },
): void {
  for (const { key } of request.nodes) {
    if (!cache.has(key)) cache.put(key, pool.acquire(SIZE))
  }
  pictures.drawn(request, cache)
}

describe('the pictures of a stroke being drawn', () => {
  it('are freed once the next change of the stroke is drawn: the stroke laid and everything that read it, and nothing else', () => {
    const resources = setUp()
    const pictures = new ChangePictures()

    draw(change('a', 1), pictures, resources)
    expect(resources.cache.has('a-laid-1')).toBe(true)
    draw(change('a', 2), pictures, resources)

    expect(resources.cache.has('a-laid-1')).toBe(false)
    expect(resources.cache.has('a-over-1')).toBe(false)
    expect(resources.cache.has('a-laid-2')).toBe(true)
    expect(resources.cache.has('a-over-2')).toBe(true)
    expect(resources.cache.has('image')).toBe(true)
    expect(resources.cache.has('beside')).toBe(true)
  })

  it('give their textures back, so the changes of a stroke make no more textures than the first two', () => {
    const resources = setUp()
    const pictures = new ChangePictures()
    draw(change('a', 1), pictures, resources)
    draw(change('a', 2), pictures, resources)
    const used = resources.pool.usedBytes

    for (let revision = 3; revision < 40; revision += 1) {
      draw(change('a', revision), pictures, resources)
    }

    expect(resources.pool.usedBytes).toBe(used)
  })

  it('stay when the next change draws them too', () => {
    const resources = setUp()
    const pictures = new ChangePictures()
    const first = change('a', 1)
    draw(first, pictures, resources)

    draw(
      {
        nodes: [...first.nodes, pass('more', 'a-over-1')],
        targets: ['more'],
      },
      pictures,
      resources,
    )

    expect(resources.cache.has('a-laid-1')).toBe(true)
    expect(resources.cache.has('a-over-1')).toBe(true)
  })

  it('stay while another stroke, or none, is drawn', () => {
    const resources = setUp()
    const pictures = new ChangePictures()
    draw(change('a', 1), pictures, resources)

    draw(change('b', 1), pictures, resources)
    draw(
      { nodes: [IMAGE, pass('beside', 'image')], targets: ['beside'] },
      pictures,
      resources,
    )

    expect(resources.cache.has('a-laid-1')).toBe(true)
    expect(resources.cache.has('a-over-1')).toBe(true)
    draw(change('b', 2), pictures, resources)
    expect(resources.cache.has('b-over-1')).toBe(false)
    expect(resources.cache.has('a-over-1')).toBe(true)
  })

  it('are freed when they read two strokes and either has changed', () => {
    const resources = setUp()
    const pictures = new ChangePictures()
    const both = (a: number, b: number): RenderRequest => ({
      nodes: [
        IMAGE,
        laid(`a-${a}`, 'a'),
        laid(`b-${b}`, 'b', `a-${a}`),
        pass(`top-${a}-${b}`, `b-${b}`),
      ],
      targets: [`top-${a}-${b}`],
    })

    draw(both(1, 1), pictures, resources)
    draw(both(1, 2), pictures, resources)

    expect(resources.cache.has('a-1')).toBe(true)
    expect(resources.cache.has('b-1')).toBe(false)
    expect(resources.cache.has('top-1-1')).toBe(false)
    expect(resources.cache.has('top-1-2')).toBe(true)
  })

  it('stay while a render still reads them', () => {
    const resources = setUp()
    const pictures = new ChangePictures()
    draw(change('a', 1), pictures, resources)
    const unpin = resources.cache.pin(['a-over-1'])

    draw(change('a', 2), pictures, resources)

    expect(resources.cache.has('a-over-1')).toBe(true)
    expect(resources.cache.has('a-laid-1')).toBe(false)
    unpin()
  })

  it('are left to the cache once more strokes have been drawn since than are followed', () => {
    const resources = setUp()
    const pictures = new ChangePictures()
    draw(change('a', 1), pictures, resources)
    for (let other = 0; other < FOLLOWED_SERIES; other += 1) {
      pictures.drawn(change(`other-${other}`, 1), resources.cache)
    }

    draw(change('a', 2), pictures, resources)

    expect(resources.cache.has('a-laid-1')).toBe(true)
  })
})
