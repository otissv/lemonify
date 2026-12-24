import { describe, expect, it } from 'vitest'

import { ChangePictures } from '@/features/render-engine/change-pictures'
import { KeptDabs } from '@/features/render-engine/kept-dabs'
import { RenderCache } from '@/features/render-engine/render-cache'
import { executeRender } from '@/features/render-engine/render-executor'
import { RenderNodeKind } from '@/features/render-engine/render-graph'
import type {
  RenderNode,
  RenderRequest,
} from '@/features/render-engine/render-graph'
import {
  UnsentNodesError,
  RenderPlanError,
  TextureMemoryError,
  TextureSizeError,
} from '@/features/render-engine/render-engine-errors'
import { RenderProgram } from '@/features/render-engine/programs'
import {
  PassBlend,
  PixelSourceKind,
  TextureFormat,
} from '@/features/render-engine/renderer'
import { StrokeDrawKind } from '@/features/render-engine/stroke-draws'
import type { StrokeDraw } from '@/features/render-engine/stroke-draws'
import type { RendererTexture } from '@/features/render-engine/renderer'
import { TexturePool } from '@/features/render-engine/texture-pool'
import {
  FakeRenderer,
  solidPixels,
} from '@/features/render-engine/testing/fake-renderer'

const SIZE = { width: 3, height: 2 }

function setUp(limitBytes = 1024 * 1024): {
  renderer: FakeRenderer
  pool: TexturePool
  cache: RenderCache
  dabs: KeptDabs
  changes: ChangePictures
} {
  const renderer = new FakeRenderer()
  const pool = new TexturePool(renderer, limitBytes)
  const cache = new RenderCache(pool)
  pool.setEvictor(cache)
  return {
    renderer,
    pool,
    cache,
    dabs: new KeptDabs(),
    changes: new ChangePictures(),
  }
}

const RED = solidPixels(SIZE, [255, 0, 0, 128])

/** Renders a request for one target and gives its texture. */
function drawOne(
  request: RenderRequest,
  resources: Parameters<typeof executeRender>[1],
): RendererTexture {
  const [key] = request.targets
  const texture =
    key === undefined ? undefined : executeRender(request, resources).get(key)
  if (texture === undefined) throw new Error('The target was not drawn.')
  return texture
}

const NODES: ReadonlyArray<RenderNode> = [
  {
    kind: RenderNodeKind.Image,
    key: 'image',
    source: { kind: PixelSourceKind.Pixels, pixels: RED },
  },
  {
    kind: RenderNodeKind.Pass,
    key: 'copy',
    program: RenderProgram.Copy,
    inputs: ['image'],
    uniforms: [],
    ...SIZE,
  },
]

describe('executeRender', () => {
  it('names the images it needs and was not sent, before drawing anything', () => {
    const { renderer, pool, cache, dabs, changes } = setUp()
    const nodes: RenderNode[] = [
      { kind: RenderNodeKind.Image, key: 'image' },
      ...NODES.slice(1),
    ]
    let thrown: unknown
    try {
      executeRender(
        { nodes, targets: ['copy'] },
        { renderer, pool, cache, dabs, changes },
      )
    } catch (error) {
      thrown = error
    }
    expect(thrown).toBeInstanceOf(UnsentNodesError)
    expect(thrown).toMatchObject({ keys: ['image'] })
    expect(renderer.created).toBe(0)
    expect(renderer.passes).toEqual([])
  })

  it('needs no image it was not sent when it keeps that picture already', () => {
    const { renderer, pool, cache, dabs, changes } = setUp()
    executeRender(
      { nodes: NODES, targets: ['image'] },
      { renderer, pool, cache, dabs, changes },
    )
    const nodes: RenderNode[] = [
      { kind: RenderNodeKind.Image, key: 'image' },
      ...NODES.slice(1),
    ]
    const target = drawOne(
      { nodes, targets: ['copy'] },
      { renderer, pool, cache, dabs, changes },
    )
    expect(target).toMatchObject(SIZE)
  })

  it('uploads, runs the passes and keeps each picture by its key', async () => {
    const { renderer, pool, cache, dabs, changes } = setUp()
    const target = drawOne(
      { nodes: NODES, targets: ['copy'] },
      { renderer, pool, cache, dabs, changes },
    )
    expect(target).toMatchObject(SIZE)
    expect(cache.get('copy')).toBe(target)
    expect(cache.has('image')).toBe(true)
    expect((await renderer.readPixels(target)).data).toEqual(RED.data)
  })

  it('runs no pass for a picture already cached', () => {
    const { renderer, pool, cache, dabs, changes } = setUp()
    executeRender(
      { nodes: NODES, targets: ['copy'] },
      { renderer, pool, cache, dabs, changes },
    )
    const before = renderer.passes.length
    const created = renderer.created
    executeRender(
      { nodes: NODES, targets: ['copy'] },
      { renderer, pool, cache, dabs, changes },
    )
    expect(renderer.passes.length).toBe(before)
    expect(renderer.created).toBe(created)
  })

  it('draws a pass into the format its program is written in', () => {
    const { renderer, pool, cache, dabs, changes } = setUp()
    const target = drawOne(
      {
        nodes: [
          ...NODES.slice(0, 1),
          {
            kind: RenderNodeKind.Pass,
            key: 'float',
            program: RenderProgram.RecipeBlend,
            inputs: ['image', 'image'],
            uniforms: [1, 0],
            ...SIZE,
          },
          {
            kind: RenderNodeKind.Pass,
            key: 'closed',
            program: RenderProgram.RecipeClose,
            inputs: ['float'],
            uniforms: [],
            ...SIZE,
          },
        ],
        targets: ['closed'],
      },
      { renderer, pool, cache, dabs, changes },
    )
    expect(cache.get('float')?.format).toBe(TextureFormat.Rgba32Float)
    expect(target.format).toBe(TextureFormat.Rgba8)
  })

  it('draws a pass at its own size with its uniforms', async () => {
    const { renderer, pool, cache, dabs, changes } = setUp()
    const target = drawOne(
      {
        nodes: [
          {
            kind: RenderNodeKind.Pass,
            key: 'fill',
            program: RenderProgram.Fill,
            inputs: [],
            uniforms: [0, 1, 0, 1],
            width: 4,
            height: 1,
          },
        ],
        targets: ['fill'],
      },
      { renderer, pool, cache, dabs, changes },
    )
    expect(target).toMatchObject({ width: 4, height: 1 })
    expect(Array.from((await renderer.readPixels(target)).data)).toEqual([
      0, 255, 0, 255, 0, 255, 0, 255, 0, 255, 0, 255, 0, 255, 0, 255,
    ])
  })

  it('frees a picture of this render once nothing left in it reads it', async () => {
    const textureBytes = SIZE.width * SIZE.height * 4
    const { renderer, pool, cache, dabs, changes } = setUp(textureBytes * 2)
    const chain: RenderNode[] = [...NODES]
    for (const [key, input] of [
      ['second', 'copy'],
      ['third', 'second'],
    ]) {
      chain.push({
        kind: RenderNodeKind.Pass,
        key,
        program: RenderProgram.Copy,
        inputs: [input],
        uniforms: [],
        ...SIZE,
      })
    }
    const target = drawOne(
      { nodes: chain, targets: ['third'] },
      { renderer, pool, cache, dabs, changes },
    )
    expect(renderer.textures.size).toBe(2)
    expect(cache.has('second')).toBe(true)
    expect(cache.has('image')).toBe(false)
    expect((await renderer.readPixels(target)).data).toEqual(RED.data)
  })

  it('refuses a render that needs more memory at once than the limit, and leaves the cache usable', () => {
    const textureBytes = SIZE.width * SIZE.height * 4
    const { renderer, pool, cache, dabs, changes } = setUp(textureBytes)
    expect(() =>
      executeRender(
        { nodes: NODES, targets: ['copy'] },
        { renderer, pool, cache, dabs, changes },
      ),
    ).toThrow(TextureMemoryError)
    expect(cache.evictLeastRecent()).toBe(true)
    expect(pool.usedBytes).toBe(textureBytes)
  })

  it('frees older pictures to make room for a new render', () => {
    const textureBytes = SIZE.width * SIZE.height * 4
    const { renderer, pool, cache, dabs, changes } = setUp(textureBytes * 2)
    executeRender(
      { nodes: NODES, targets: ['copy'] },
      { renderer, pool, cache, dabs, changes },
    )
    const other: RenderNode = {
      kind: RenderNodeKind.Pass,
      key: 'other',
      program: RenderProgram.Fill,
      inputs: [],
      uniforms: [0, 0, 0, 1],
      ...SIZE,
    }
    executeRender(
      { nodes: [other], targets: ['other'] },
      { renderer, pool, cache, dabs, changes },
    )
    expect(cache.has('image')).toBe(false)
    expect(cache.has('copy')).toBe(true)
    expect(cache.has('other')).toBe(true)
    expect(renderer.textures.size).toBe(2)
  })

  it('refuses an image whose pixels do not match its size', () => {
    const { renderer, pool, cache, dabs, changes } = setUp()
    const broken: RenderNode = {
      kind: RenderNodeKind.Image,
      key: 'image',
      source: {
        kind: PixelSourceKind.Pixels,
        pixels: { width: 2, height: 2, data: new Uint8Array(4) },
      },
    }
    expect(() =>
      executeRender(
        { nodes: [broken], targets: ['image'] },
        { renderer, pool, cache, dabs, changes },
      ),
    ).toThrow(/2 × 2 picture needs 16 bytes, not 4/)
    expect(renderer.textures.size).toBe(0)
  })

  it('refuses a picture bigger than the GPU can hold', () => {
    const renderer = new FakeRenderer(undefined, 4)
    const pool = new TexturePool(renderer, 1024 * 1024)
    const cache = new RenderCache(pool)
    const dabs = new KeptDabs()
    const changes = new ChangePictures()
    const big: RenderNode = {
      kind: RenderNodeKind.Pass,
      key: 'big',
      program: RenderProgram.Fill,
      inputs: [],
      uniforms: [0, 0, 0, 1],
      width: 5,
      height: 1,
    }
    expect(() =>
      executeRender(
        { nodes: [big], targets: ['big'] },
        { renderer, pool, cache, dabs, changes },
      ),
    ).toThrow(TextureSizeError)
  })

  it('hands a texture back when its pass fails, and keeps nothing for that key', () => {
    const { renderer, pool, cache, dabs, changes } = setUp()
    renderer.runPass = () => {
      throw new Error('driver error')
    }
    expect(() =>
      executeRender(
        { nodes: NODES, targets: ['copy'] },
        { renderer, pool, cache, dabs, changes },
      ),
    ).toThrow('driver error')
    expect(cache.has('copy')).toBe(false)
    expect(cache.has('image')).toBe(true)
    expect(pool.acquire(SIZE)).toBeDefined()
    expect(renderer.created).toBe(2)
  })

  it('puts a mosaic together by copying each piece where it goes', async () => {
    const { renderer, pool, cache, dabs, changes } = setUp()
    const left = solidPixels({ width: 2, height: 2 }, [255, 0, 0, 255])
    const right = solidPixels({ width: 3, height: 2 }, [0, 0, 255, 255])
    const nodes: RenderNode[] = [
      {
        kind: RenderNodeKind.Image,
        key: 'left',
        source: { kind: PixelSourceKind.Pixels, pixels: left },
      },
      {
        kind: RenderNodeKind.Image,
        key: 'right',
        source: { kind: PixelSourceKind.Pixels, pixels: right },
      },
      {
        kind: RenderNodeKind.Mosaic,
        key: 'mosaic',
        width: 3,
        height: 1,
        pieces: [
          {
            input: 'left',
            region: { left: 1, top: 1, width: 1, height: 1 },
            at: { left: 0, top: 0 },
          },
          {
            input: 'right',
            region: { left: 0, top: 0, width: 2, height: 1 },
            at: { left: 1, top: 0 },
          },
        ],
      },
    ]

    const target = drawOne(
      { nodes, targets: ['mosaic'] },
      { renderer, pool, cache, dabs, changes },
    )

    expect(Array.from((await renderer.readPixels(target)).data)).toEqual([
      255, 0, 0, 255, 0, 0, 255, 255, 0, 0, 255, 255,
    ])
  })

  it('refuses a mosaic piece that reaches past the picture it is cut from', () => {
    const { renderer, pool, cache, dabs, changes } = setUp()
    const nodes: RenderNode[] = [
      NODES[0] as RenderNode,
      {
        kind: RenderNodeKind.Mosaic,
        key: 'mosaic',
        width: 4,
        height: 2,
        pieces: [
          {
            input: 'image',
            region: { left: 0, top: 0, width: 4, height: 2 },
            at: { left: 0, top: 0 },
          },
        ],
      },
    ]
    expect(() =>
      executeRender(
        { nodes, targets: ['mosaic'] },
        { renderer, pool, cache, dabs, changes },
      ),
    ).toThrow(RenderPlanError)
  })

  it('draws every target of a request, what they share once, and gives each by its key', async () => {
    const { renderer, pool, cache, dabs, changes } = setUp()
    const fill = (key: string, width: number): RenderNode => ({
      kind: RenderNodeKind.Pass,
      key,
      program: RenderProgram.Fill,
      inputs: [],
      uniforms: [0, 0, 1, 1],
      width,
      height: 1,
    })
    const drawn = executeRender(
      {
        nodes: [fill('wide', 3), fill('narrow', 1)],
        targets: ['wide', 'narrow', 'wide'],
      },
      { renderer, pool, cache, dabs, changes },
    )
    expect([...drawn.keys()]).toEqual(['wide', 'narrow'])
    expect(drawn.get('wide')).toMatchObject({ width: 3, height: 1 })
    expect(renderer.passes).toHaveLength(2)
  })

  describe('strokes', () => {
    const EVERYWHERE = [-10, -10, 10, -10, 10, 10, -10, 10]

    function lay(erase: boolean): StrokeDraw {
      return {
        kind: StrokeDrawKind.Lay,
        erase,
        colour: [1, 0, 0],
        hardness: 1,
        flow: 1,
        opacity: 1,
        clip: EVERYWHERE,
        dabs: new Float32Array([1, 1, 1, 1]),
      }
    }

    const SMUDGE: StrokeDraw = {
      kind: StrokeDrawKind.Smudge,
      keep: 0.8,
      hardness: 0.5,
      clip: EVERYWHERE,
      painting: { left: 0, top: 0, right: 3, bottom: 2 },
      reach: [1, 1],
      dabs: new Float32Array([0, 0, 1, 1, 1, 0, 1, 1, 2, 1, 0.5, 0.5]),
    }

    function painted(draws?: ReadonlyArray<StrokeDraw>): RenderNode[] {
      return [
        NODES[0] as RenderNode,
        {
          kind: RenderNodeKind.Strokes,
          key: 'painted',
          input: 'image',
          ...SIZE,
          ...(draws === undefined ? {} : { draws }),
        },
      ]
    }

    it('names the strokes it needs and was not sent, with the images, before drawing anything', () => {
      const { renderer, pool, cache, dabs, changes } = setUp()
      const nodes: RenderNode[] = [
        { kind: RenderNodeKind.Image, key: 'image' },
        ...painted().slice(1),
      ]
      expect(() =>
        executeRender(
          { nodes, targets: ['painted'] },
          { renderer, pool, cache, dabs, changes },
        ),
      ).toThrow(expect.objectContaining({ keys: ['image', 'painted'] }))
      expect(renderer.created).toBe(0)
    })

    it('needs no strokes it was not sent when it keeps what they drew', () => {
      const { renderer, pool, cache, dabs, changes } = setUp()
      executeRender(
        { nodes: painted([lay(false)]), targets: ['painted'] },
        { renderer, pool, cache, dabs, changes },
      )
      expect(
        drawOne(
          { nodes: painted(), targets: ['painted'] },
          { renderer, pool, cache, dabs, changes },
        ),
      ).toMatchObject(SIZE)
    })

    it('lays a run of paint and eraser strokes one after another, unrounded between them, on a copy of its input', async () => {
      const { renderer, pool, cache, dabs, changes } = setUp()
      const target = drawOne(
        { nodes: painted([lay(false), lay(true)]), targets: ['painted'] },
        { renderer, pool, cache, dabs, changes },
      )
      expect(renderer.passes.map((pass) => pass.program)).toEqual([
        RenderProgram.StrokeOpen,
        RenderProgram.Fill,
        RenderProgram.Dab,
        RenderProgram.LayStroke,
        RenderProgram.Fill,
        RenderProgram.Dab,
        RenderProgram.LayStroke,
        RenderProgram.StrokeClose,
      ])
      const [open, , dab, layOn, , , takeAway, close] = renderer.passes
      expect(open?.output.format).toBe(TextureFormat.Rgba32Float)
      expect(dab).toMatchObject({
        blend: PassBlend.Over,
        instances: new Float32Array([1, 1, 1, 1]),
        uniforms: [3, 2, 1, 0, 0, 1, 1, ...EVERYWHERE],
      })
      expect(layOn?.uniforms).toEqual([1, 0])
      expect(takeAway?.uniforms).toEqual([1, 1])
      expect(takeAway?.output.format).toBe(TextureFormat.Rgba32Float)
      expect(close?.output).toBe(target)
      const input = cache.get('image')
      if (input === undefined) throw new Error('The input is not kept.')
      expect((await renderer.readPixels(input)).data).toEqual(RED.data)
    })

    it('smudges one dab after another, the first picking the colour up, each later one laid only where it reaches', () => {
      const { renderer, pool, cache, dabs, changes } = setUp()
      drawOne(
        { nodes: painted([SMUDGE]), targets: ['painted'] },
        { renderer, pool, cache, dabs, changes },
      )
      expect(renderer.passes.map((pass) => pass.program)).toEqual([
        RenderProgram.SmudgePickUp,
        RenderProgram.SmudgeCarry,
        RenderProgram.SmudgeLay,
        RenderProgram.SmudgeCarry,
        RenderProgram.SmudgeLay,
      ])
      const [pickUp, , firstLay, , secondLay] = renderer.passes
      expect(pickUp).toMatchObject({
        uniforms: [0, 0, 1, 1, 0, 0, 3, 2],
        output: { width: 3, height: 3, format: TextureFormat.Rgba32Float },
      })
      expect(firstLay?.region).toEqual({ left: 0, top: 0, width: 3, height: 2 })
      expect(secondLay?.region).toEqual({
        left: 1,
        top: 0,
        width: 2,
        height: 2,
      })
      expect(secondLay?.uniforms).toEqual([
        2,
        1,
        0.5,
        0.5,
        1,
        1,
        0.8,
        0.5,
        ...EVERYWHERE,
        0,
        0,
        3,
        2,
      ])
    })

    it('gives back the textures it borrows for the strokes, so the next strokes use them again', () => {
      const { renderer, pool, cache, dabs, changes } = setUp()
      const nodes = painted([lay(false), SMUDGE])
      drawOne(
        { nodes, targets: ['painted'] },
        { renderer, pool, cache, dabs, changes },
      )
      const made = renderer.created
      const again = nodes.map((node) =>
        node.kind === RenderNodeKind.Strokes ? { ...node, key: 'again' } : node,
      )
      drawOne(
        { nodes: again, targets: ['again'] },
        { renderer, pool, cache, dabs, changes },
      )
      expect(renderer.created).toBe(made + 1)
    })

    it('refuses strokes on a picture of another size', () => {
      const { renderer, pool, cache, dabs, changes } = setUp()
      const nodes = painted([lay(false)]).map((node) =>
        node.kind === RenderNodeKind.Strokes ? { ...node, width: 2 } : node,
      )
      expect(() =>
        executeRender(
          { nodes, targets: ['painted'] },
          { renderer, pool, cache, dabs, changes },
        ),
      ).toThrow(RenderPlanError)
    })
  })
})
