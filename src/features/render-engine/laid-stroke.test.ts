import { describe, expect, it } from 'vitest'

import { ChangePictures } from '@/features/render-engine/change-pictures'
import { KeptDabs } from '@/features/render-engine/kept-dabs'
import { RenderProgram } from '@/features/render-engine/programs'
import { RenderCache } from '@/features/render-engine/render-cache'
import {
  RenderPlanError,
  UnsentNodesError,
} from '@/features/render-engine/render-engine-errors'
import { executeRender } from '@/features/render-engine/render-executor'
import type { RenderResources } from '@/features/render-engine/render-executor'
import { RenderNodeKind } from '@/features/render-engine/render-graph'
import type { RenderNode } from '@/features/render-engine/render-graph'
import {
  PixelSourceKind,
  TextureFormat,
} from '@/features/render-engine/renderer'
import { StrokeDrawKind } from '@/features/render-engine/stroke-draws'
import type { LayDraw, StrokeDraw } from '@/features/render-engine/stroke-draws'
import {
  FakeRenderer,
  solidPixels,
} from '@/features/render-engine/testing/fake-renderer'
import { TexturePool } from '@/features/render-engine/texture-pool'

const SIZE = { width: 3, height: 2 }
const EVERYWHERE = [-10, -10, 10, -10, 10, 10, -10, 10]
const FIRST_DAB = [1, 1, 1, 1]
const SECOND_DAB = [2, 1, 1, 1]
const THIRD_DAB = [0, 1, 1, 1]

function setUp(): RenderResources & { renderer: FakeRenderer } {
  const renderer = new FakeRenderer()
  const pool = new TexturePool(renderer, 1024 * 1024)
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

const IMAGE: RenderNode = {
  kind: RenderNodeKind.Image,
  key: 'image',
  source: {
    kind: PixelSourceKind.Pixels,
    pixels: solidPixels(SIZE, [255, 0, 0, 128]),
  },
}

function lay(
  dabs: ReadonlyArray<number>,
  colour: LayDraw['colour'] = [1, 0, 0],
  rest: ReadonlyArray<number> = [],
): LayDraw {
  return {
    kind: StrokeDrawKind.Lay,
    erase: false,
    colour,
    hardness: 1,
    flow: 1,
    opacity: 1,
    clip: EVERYWHERE,
    dabs: new Float32Array(dabs),
    ...(rest.length === 0 ? {} : { rest: new Float32Array(rest) }),
  }
}

const RED: LayDraw['colour'] = [1, 0, 0]

function unrounded(
  draws: ReadonlyArray<StrokeDraw>,
  key = 'held',
  input = 'image',
): RenderNode {
  return {
    kind: RenderNodeKind.Strokes,
    key,
    input,
    ...SIZE,
    unrounded: true,
    draws,
  }
}

function laid(
  key: string,
  input: string,
  draw?: LayDraw,
  heldDabs?: number,
): RenderNode {
  return {
    kind: RenderNodeKind.Laid,
    key,
    input,
    ...SIZE,
    series: 'stroke',
    ...(draw === undefined ? {} : { draw }),
    ...(heldDabs === undefined ? {} : { heldDabs }),
  }
}

function programs(renderer: FakeRenderer, from = 0): string[] {
  return renderer.passes.slice(from).map((pass) => pass.program)
}

/** Lays one revision of the stroke on the image and gives the passes it ran. */
function layRevision(
  resources: RenderResources & { renderer: FakeRenderer },
  key: string,
  draw: LayDraw,
): string[] {
  const from = resources.renderer.passes.length
  executeRender(
    { nodes: [IMAGE, laid(key, 'image', draw)], targets: [key] },
    resources,
  )
  return programs(resources.renderer, from)
}

describe('the changes of a stroke being drawn', () => {
  it('leave no picture behind: once a change is drawn the one before it is freed, and its textures are used again', () => {
    const resources = setUp()
    const over = (revision: number): RenderNode => ({
      kind: RenderNodeKind.Pass,
      key: `over-${revision}`,
      program: RenderProgram.Copy,
      inputs: [`stroke-${revision}`],
      uniforms: [],
      ...SIZE,
    })
    const drawChange = (revision: number): void => {
      const draw = lay([...FIRST_DAB, ...SECOND_DAB], RED, [
        revision % 3,
        0,
        1,
        1,
      ])
      executeRender(
        {
          nodes: [
            IMAGE,
            laid(`stroke-${revision}`, 'image', draw),
            over(revision),
          ],
          targets: [`over-${revision}`],
        },
        resources,
      )
    }
    for (let revision = 1; revision <= 3; revision += 1) drawChange(revision)
    const created = resources.renderer.created
    const used = resources.pool.usedBytes

    for (let revision = 4; revision <= 60; revision += 1) drawChange(revision)

    expect(resources.cache.has('stroke-59')).toBe(false)
    expect(resources.cache.has('over-59')).toBe(false)
    expect(resources.cache.has('over-60')).toBe(true)
    expect(resources.renderer.created).toBe(created)
    expect(resources.renderer.destroyed).toBe(0)
    expect(resources.pool.usedBytes).toBe(used)
  })
})

describe('a stroke laid on the strokes before it, kept unrounded (decision 40)', () => {
  it('leaves a run of strokes unrounded in float colour, for a stroke to be laid on it', () => {
    const resources = setUp()
    const drawn = executeRender(
      {
        nodes: [IMAGE, unrounded([lay(FIRST_DAB), lay(SECOND_DAB)])],
        targets: ['held'],
      },
      resources,
    ).get('held')
    expect(programs(resources.renderer)).toEqual([
      RenderProgram.StrokeOpen,
      RenderProgram.Fill,
      RenderProgram.Dab,
      RenderProgram.LayStroke,
      RenderProgram.Fill,
      RenderProgram.Dab,
      RenderProgram.LayStroke,
    ])
    expect(drawn?.format).toBe(TextureFormat.Rgba32Float)
    expect(resources.renderer.passes.at(-1)?.output).toBe(drawn)
  })

  it('lays an unrounded stroke on the unrounded strokes before it as they are, without opening them or laying them again', () => {
    const resources = setUp()
    const first = unrounded([lay(FIRST_DAB)])
    executeRender({ nodes: [IMAGE, first], targets: ['held'] }, resources)
    const held = resources.cache.get('held')
    const from = resources.renderer.passes.length

    const drawn = executeRender(
      {
        nodes: [IMAGE, first, unrounded([lay(SECOND_DAB)], 'next', 'held')],
        targets: ['next'],
      },
      resources,
    ).get('next')

    expect(programs(resources.renderer, from)).toEqual([
      RenderProgram.Fill,
      RenderProgram.Dab,
      RenderProgram.LayStroke,
    ])
    const layOn = resources.renderer.passes.at(-1)
    expect(layOn?.inputs[0]).toBe(held)
    expect(layOn?.output).toBe(drawn)
    expect(drawn?.format).toBe(TextureFormat.Rgba32Float)
    expect(resources.cache.get('held')).toBe(held)
  })

  it('never draws on the unrounded picture it is given, however many strokes it lays on it', () => {
    const resources = setUp()
    executeRender(
      { nodes: [IMAGE, unrounded([lay(FIRST_DAB)])], targets: ['held'] },
      resources,
    )
    const held = resources.cache.get('held')
    const from = resources.renderer.passes.length

    executeRender(
      {
        nodes: [
          IMAGE,
          unrounded([lay(FIRST_DAB)]),
          unrounded(
            [lay(SECOND_DAB), lay(THIRD_DAB), lay(FIRST_DAB)],
            'next',
            'held',
          ),
        ],
        targets: ['next'],
      },
      resources,
    )

    const outputs = resources.renderer.passes
      .slice(from)
      .map((pass) => pass.output)
    expect(outputs).toHaveLength(9)
    expect(outputs).not.toContain(held)
  })

  it('refuses to leave a smudge unrounded, since a smudge is not laid in a run', () => {
    const resources = setUp()
    const smudge: StrokeDraw = {
      kind: StrokeDrawKind.Smudge,
      keep: 0.8,
      hardness: 0.5,
      clip: EVERYWHERE,
      painting: { left: 0, top: 0, right: 3, bottom: 2 },
      reach: [1, 1],
      dabs: new Float32Array([0, 0, 1, 1, 1, 0, 1, 1]),
    }
    expect(() =>
      executeRender(
        { nodes: [IMAGE, unrounded([smudge])], targets: ['held'] },
        resources,
      ),
    ).toThrow(RenderPlanError)
  })

  it('lays a stroke on the unrounded strokes before it and rounds the picture once', () => {
    const resources = setUp()
    const drawn = executeRender(
      {
        nodes: [
          IMAGE,
          unrounded([lay(FIRST_DAB)]),
          laid('laid', 'held', lay(SECOND_DAB)),
        ],
        targets: ['laid'],
      },
      resources,
    ).get('laid')
    expect(programs(resources.renderer, 4)).toEqual([
      RenderProgram.Fill,
      RenderProgram.Dab,
      RenderProgram.LayStroke,
      RenderProgram.StrokeClose,
    ])
    const [, , layOn, close] = resources.renderer.passes.slice(4)
    expect(layOn?.inputs[0]).toBe(resources.cache.get('held'))
    expect(close?.output).toBe(drawn)
    expect(drawn?.format).toBe(TextureFormat.Rgba8)
  })

  it('opens an 8-bit picture before laying a stroke on it', () => {
    expect(layRevision(setUp(), 'laid', lay(FIRST_DAB))).toEqual([
      RenderProgram.StrokeOpen,
      RenderProgram.Fill,
      RenderProgram.Dab,
      RenderProgram.LayStroke,
      RenderProgram.StrokeClose,
    ])
  })

  it('draws all its dabs the first time, keeping none, since a stroke drawn once has no next change', () => {
    const resources = setUp()
    layRevision(resources, 'first', lay(FIRST_DAB))
    expect(resources.cache.has('first')).toBe(true)
    expect(
      resources.renderer.passes.filter(
        (pass) => pass.program === RenderProgram.Dab,
      ),
    ).toHaveLength(1)
    const made = resources.renderer.created
    layRevision(resources, 'again', lay(FIRST_DAB, [0, 1, 0]))
    expect(resources.renderer.created).toBe(made + 1)
  })

  it('keeps the settled dabs, drawing on them only the ones that settled since, and the rest on a copy', () => {
    const resources = setUp()
    layRevision(resources, 'first', lay(FIRST_DAB))
    layRevision(resources, 'second', lay(FIRST_DAB, RED, SECOND_DAB))
    const kept = [...resources.renderer.passes]
      .reverse()
      .find(
        (pass) =>
          pass.program === RenderProgram.Dab &&
          pass.instances?.[0] === FIRST_DAB[0] &&
          pass.instances.length === FIRST_DAB.length,
      )?.output
    const from = resources.renderer.passes.length
    expect(
      layRevision(
        resources,
        'third',
        lay([...FIRST_DAB, ...SECOND_DAB], RED, THIRD_DAB),
      ),
    ).toEqual([
      RenderProgram.StrokeOpen,
      RenderProgram.Dab,
      RenderProgram.Dab,
      RenderProgram.LayStroke,
      RenderProgram.StrokeClose,
    ])
    const [, settled, tail, layOn] = resources.renderer.passes.slice(from)
    expect(settled?.instances).toEqual(new Float32Array(SECOND_DAB))
    expect(settled?.output).toBe(kept)
    expect(tail?.instances).toEqual(new Float32Array(THIRD_DAB))
    expect(tail?.output).not.toBe(kept)
    expect(layOn?.inputs[1]).toBe(tail?.output)
  })

  it('lays the dabs it kept as they are when a change adds none', () => {
    const resources = setUp()
    layRevision(resources, 'first', lay(FIRST_DAB))
    layRevision(resources, 'second', lay(FIRST_DAB))
    expect(layRevision(resources, 'third', lay(FIRST_DAB))).toEqual([
      RenderProgram.StrokeOpen,
      RenderProgram.LayStroke,
      RenderProgram.StrokeClose,
    ])
  })

  it('draws the settled dabs again when a change settles fewer than it kept', () => {
    const resources = setUp()
    layRevision(resources, 'first', lay(FIRST_DAB))
    layRevision(resources, 'second', lay([...FIRST_DAB, ...SECOND_DAB]))
    const from = resources.renderer.passes.length
    expect(
      layRevision(resources, 'third', lay(FIRST_DAB, RED, THIRD_DAB)),
    ).toContain(RenderProgram.Fill)
    const dabs = resources.renderer.passes
      .slice(from)
      .filter((pass) => pass.program === RenderProgram.Dab)
    expect(dabs.map((pass) => pass.instances)).toEqual([
      new Float32Array(FIRST_DAB),
      new Float32Array(THIRD_DAB),
    ])
  })

  it('draws a change sent without its settled dabs with the ones it keeps of the series', () => {
    const resources = setUp()
    layRevision(resources, 'first', lay(FIRST_DAB))
    const from = resources.renderer.passes.length
    executeRender(
      {
        nodes: [IMAGE, laid('second', 'image', lay(SECOND_DAB), 1)],
        targets: ['second'],
      },
      resources,
    )
    const dabs = resources.renderer.passes
      .slice(from)
      .filter((pass) => pass.program === RenderProgram.Dab)
    expect(dabs.map((pass) => pass.instances)).toEqual([
      new Float32Array([...FIRST_DAB, ...SECOND_DAB]),
    ])
  })

  it('names a laid stroke sent without settled dabs it does not keep, before drawing anything', () => {
    const resources = setUp()
    expect(() =>
      executeRender(
        {
          nodes: [IMAGE, laid('laid', 'image', lay(SECOND_DAB), 1)],
          targets: ['laid'],
        },
        resources,
      ),
    ).toThrow(new UnsentNodesError(['laid']))
    expect(resources.renderer.created).toBe(0)
  })

  it('draws every dab again for a stroke drawn another way', () => {
    const resources = setUp()
    layRevision(resources, 'first', lay(FIRST_DAB))
    layRevision(resources, 'second', lay([...FIRST_DAB, ...SECOND_DAB]))
    expect(
      layRevision(
        resources,
        'third',
        lay([...FIRST_DAB, ...SECOND_DAB], [0, 1, 0]),
      ),
    ).toContain(RenderProgram.Fill)
  })

  it('draws the settled dabs again once the ones it kept have been freed for room', () => {
    const resources = setUp()
    layRevision(resources, 'first', lay(FIRST_DAB))
    layRevision(resources, 'second', lay([...FIRST_DAB, ...SECOND_DAB]))
    while (resources.cache.evictLeastRecent()) {}
    const from = resources.renderer.passes.length
    layRevision(
      resources,
      'third',
      lay([...FIRST_DAB, ...SECOND_DAB], RED, THIRD_DAB),
    )
    const dabs = resources.renderer.passes
      .slice(from)
      .filter((pass) => pass.program === RenderProgram.Dab)
    expect(dabs.map((pass) => pass.instances)).toEqual([
      new Float32Array([...FIRST_DAB, ...SECOND_DAB]),
      new Float32Array(THIRD_DAB),
    ])
  })

  it('keeps the laid picture by its key, needing no stroke it was not sent once it has it', () => {
    const resources = setUp()
    layRevision(resources, 'laid', lay(FIRST_DAB))
    const from = resources.renderer.passes.length
    executeRender(
      { nodes: [IMAGE, laid('laid', 'image')], targets: ['laid'] },
      resources,
    )
    expect(resources.renderer.passes.length).toBe(from)
  })

  it('names a laid stroke it needs and was not sent, before drawing anything', () => {
    const resources = setUp()
    expect(() =>
      executeRender(
        { nodes: [IMAGE, laid('laid', 'image')], targets: ['laid'] },
        resources,
      ),
    ).toThrow(new UnsentNodesError(['laid']))
    expect(resources.renderer.created).toBe(0)
  })

  it('refuses a stroke laid on a picture of another size', () => {
    const resources = setUp()
    const node = { ...laid('laid', 'image', lay(FIRST_DAB)), width: 2 }
    expect(() =>
      executeRender({ nodes: [IMAGE, node], targets: ['laid'] }, resources),
    ).toThrow(RenderPlanError)
  })

  it('makes no texture once two changes are drawn: its picture takes the one the change before last left, and the rest is borrowed and given back', () => {
    const resources = setUp()
    layRevision(resources, 'first', lay(FIRST_DAB))
    layRevision(resources, 'second', lay([...FIRST_DAB, ...SECOND_DAB]))
    const made = resources.renderer.created
    layRevision(
      resources,
      'third',
      lay([...FIRST_DAB, ...SECOND_DAB, ...THIRD_DAB]),
    )
    expect(resources.renderer.created).toBe(made)
  })
})
