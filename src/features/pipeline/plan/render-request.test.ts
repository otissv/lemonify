import { describe, expect, it } from 'vitest'

import { MaskSchema } from '@/features/masks/mask'
import { canvasOfSize } from '@/features/pipeline/canvas'
import { DEFAULT_LAYER_SETTINGS } from '@/features/pipeline/layer'
import { createSharpStep } from '@/features/pipeline/pipeline'
import type { SharpStep } from '@/features/pipeline/pipeline'
import { BrowserStartKind } from '@/features/pipeline/plan/browser-plan'
import type {
  BrowserRenderPlan,
  BrowserStep,
} from '@/features/pipeline/plan/browser-plan'
import {
  StartPictureKind,
  enginePicture,
  combinedRequest,
  engineRender,
  planImagePaths,
  planLutPaths,
  thumbnailRender,
} from '@/features/pipeline/plan/render-request'
import { BROWSER_VERSIONS } from '@/features/pipeline/plan/browser-versions'
import type { BrowserVersion } from '@/features/render-engine/browser-version'
import type { TiledImageSource } from '@/features/render-engine/pictures/tiled-image'
import { RenderProgram } from '@/features/render-engine/programs'
import { RenderPlanError } from '@/features/render-engine/render-engine-errors'
import { RenderNodeKind } from '@/features/render-engine/render-graph'
import { TILE_SIZE } from '@/lib/images/tile-pyramid'

const NO_IMAGES: ReadonlyMap<string, TiledImageSource> = new Map()
const FIRST = { level: 0, column: 0, row: 0 }

function plan(overrides: Partial<BrowserRenderPlan>): BrowserRenderPlan {
  return {
    start: { kind: BrowserStartKind.Canvas, canvas: canvasOfSize(40, 30) },
    steps: [],
    pending: [],
    standIns: [],
    waitingLayerIds: [],
    depthSteps: [],
    skipped: [],
    ...overrides,
  }
}

/** A browser version that copies each region of the picture it draws on, named by what it copies. */
const COPY: BrowserVersion = {
  draw: (_step, input) => ({
    size: input.size,
    drawn: input.drawn,
    region(area) {
      const before = input.region(area)
      const key = `${before.drawn.key}>copy`
      return {
        nodes: [
          ...before.nodes,
          {
            kind: RenderNodeKind.Pass,
            key,
            program: RenderProgram.Copy,
            inputs: [before.drawn.key],
            uniforms: [],
            width: area.width,
            height: area.height,
          },
        ],
        drawn: { key, width: area.width, height: area.height },
      }
    },
  }),
}

/** A browser version that draws the image at `path` in place of the picture. */
function drawImage(path: string): BrowserVersion {
  return {
    draw: (_step, _input, context) => context.image(path).at(context.level),
  }
}

function stepOf(step: SharpStep, version = COPY): BrowserStep {
  return { stepId: step.id, step, version }
}

const IMAGE: TiledImageSource = {
  key: 'image:/copy',
  size: { width: 40, height: 30 },
}

describe('the render the browser engine draws for a plan (sections 4 and 5 of the browser preview to-do)', () => {
  it('draws each tile asked for at the level asked for, a blank canvas filled with its background', () => {
    const canvas = { ...canvasOfSize(4000, 2000), background: '#ff0000' }
    const render = engineRender(
      enginePicture(
        plan({ start: { kind: BrowserStartKind.Canvas, canvas } }),
        { kind: StartPictureKind.Canvas },
        NO_IMAGES,
        new Map(),
        new Map(),
      ),
      {
        level: 2,
        tiles: [
          { level: 2, column: 0, row: 0 },
          { level: 2, column: 1, row: 0 },
        ],
      },
    )

    expect(render.size).toEqual({ width: 4000, height: 2000 })
    expect(render.level).toBe(2)
    expect(render.drawn).toEqual({ width: 1000, height: 500 })
    expect(render.tiles.map(({ area }) => area)).toEqual([
      { left: 0, top: 0, width: 512, height: 500 },
      { left: 512, top: 0, width: 488, height: 500 },
    ])
    expect(render.request.targets).toEqual(render.tiles.map(({ key }) => key))
    expect(render.request.nodes).toMatchObject([
      {
        program: RenderProgram.Fill,
        uniforms: [1, 0, 0, 1],
        width: 512,
        height: 500,
      },
      {
        program: RenderProgram.Fill,
        uniforms: [1, 0, 0, 1],
        width: 488,
        height: 500,
      },
    ])
  })

  it('fills a transparent canvas with nothing', () => {
    const render = engineRender(
      enginePicture(
        plan({}),
        { kind: StartPictureKind.Canvas },
        NO_IMAGES,
        new Map(),
        new Map(),
      ),
      { level: 0, tiles: [FIRST] },
    )

    expect(render.request.nodes[0]).toMatchObject({
      uniforms: [0, 0, 0, 0],
      width: 40,
      height: 30,
    })
  })

  it('starts from a picture kept as tiles, each tile sent only if the engine asks', () => {
    const render = engineRender(
      enginePicture(
        plan({
          start: {
            kind: BrowserStartKind.Server,
            throughStepId: 'step-1',
            key: 'k'.repeat(64),
          },
        }),
        {
          kind: StartPictureKind.Image,
          image: { key: 'server:abc', size: { width: 100, height: 50 } },
        },
        NO_IMAGES,
        new Map(),
        new Map(),
      ),
      { level: 0, tiles: [FIRST] },
    )

    expect(render.request).toEqual({
      nodes: [{ kind: RenderNodeKind.Image, key: 'server:abc@0_0_0' }],
      targets: ['server:abc@0_0_0'],
    })
    expect(render.size).toEqual({ width: 100, height: 50 })
  })

  it('draws the browser steps after the start, each on the picture before it', () => {
    const render = engineRender(
      enginePicture(
        plan({
          steps: [
            stepOf(createSharpStep('blur', { sigma: 1 })),
            stepOf(createSharpStep('flip', {})),
          ],
        }),
        { kind: StartPictureKind.Canvas },
        NO_IMAGES,
        new Map(),
        new Map(),
      ),
      { level: 0, tiles: [FIRST] },
    )

    const [fill] = render.request.nodes
    expect(render.request.nodes.map((node) => node.key)).toEqual([
      fill?.key,
      `${fill?.key}>copy`,
      `${fill?.key}>copy>copy`,
    ])
    expect(render.request.targets).toEqual([`${fill?.key}>copy>copy`])
  })

  it('gives a step the picture before it at another level, so it can be drawn finer and shrunk (decision 26)', () => {
    const levels: number[] = []
    const finer: BrowserVersion = {
      draw: (_step, input, context) => {
        levels.push(input.drawn.width)
        return context.before(0)
      },
    }
    const render = engineRender(
      enginePicture(
        plan({
          start: {
            kind: BrowserStartKind.Canvas,
            canvas: canvasOfSize(80, 60),
          },
          steps: [
            stepOf(createSharpStep('flip', {})),
            stepOf(createSharpStep('convolve', {}), finer),
          ],
        }),
        { kind: StartPictureKind.Canvas },
        NO_IMAGES,
        new Map(),
        new Map(),
      ),
      { level: 1, tiles: [{ level: 1, column: 0, row: 0 }] },
    )

    expect(levels).toContain(40)
    expect(render.drawn).toEqual({ width: 80, height: 60 })
    const [fill, flipped] = render.request.nodes
    expect(fill).toMatchObject({ width: 80, height: 60 })
    expect(flipped?.key).toBe(`${fill?.key}>copy`)
  })

  it('refuses a start that is not the one the plan starts from', () => {
    expect(() =>
      engineRender(
        enginePicture(
          plan({ start: { kind: BrowserStartKind.Image, path: '/copy' } }),
          { kind: StartPictureKind.Canvas },
          NO_IMAGES,
          new Map(),
          new Map(),
        ),
        { level: 0, tiles: [FIRST] },
      ),
    ).toThrow('starts from an image')
  })

  it('refuses a tile the level does not have', () => {
    expect(() =>
      engineRender(
        enginePicture(
          plan({}),
          { kind: StartPictureKind.Canvas },
          NO_IMAGES,
          new Map(),
          new Map(),
        ),
        { level: 0, tiles: [{ level: 0, column: 1, row: 0 }] },
      ),
    ).toThrow(RenderPlanError)
    expect(() =>
      engineRender(
        enginePicture(
          plan({}),
          { kind: StartPictureKind.Canvas },
          NO_IMAGES,
          new Map(),
          new Map(),
        ),
        { level: 0, tiles: [{ level: 1, column: 0, row: 0 }] },
      ),
    ).toThrow(RenderPlanError)
  })

  it('keeps the picture as it was when a step draws nothing on it', () => {
    const nothing: BrowserVersion = { draw: (_step, input) => input }
    const render = engineRender(
      enginePicture(
        plan({ steps: [stepOf(createSharpStep('flip', {}), nothing)] }),
        { kind: StartPictureKind.Canvas },
        NO_IMAGES,
        new Map(),
        new Map(),
      ),
      { level: 0, tiles: [FIRST] },
    )
    expect(render.request.targets).toEqual([render.request.nodes[0]?.key])
  })

  it('puts each tile the steps draw from in the render once, sent only if the engine asks', () => {
    const render = engineRender(
      enginePicture(
        plan({
          steps: [
            stepOf(createSharpStep('flip', {}), drawImage('/copy')),
            stepOf(createSharpStep('flop', {}), drawImage('/copy')),
          ],
        }),
        { kind: StartPictureKind.Canvas },
        new Map([['/copy', IMAGE]]),
        new Map(),
        new Map(),
      ),
      { level: 0, tiles: [FIRST] },
    )
    expect(render.request).toEqual({
      nodes: [{ kind: RenderNodeKind.Image, key: 'image:/copy@0_0_0' }],
      targets: ['image:/copy@0_0_0'],
    })
  })

  it('refuses a step that draws from an image the browser does not know', () => {
    expect(() =>
      engineRender(
        enginePicture(
          plan({
            steps: [
              stepOf(createSharpStep('flip', {}), drawImage('/elsewhere')),
            ],
          }),
          { kind: StartPictureKind.Canvas },
          new Map([['/copy', IMAGE]]),
          new Map(),
          new Map(),
        ),
        { level: 0, tiles: [FIRST] },
      ),
    ).toThrow(RenderPlanError)
  })

  it('draws a picture of its own from its start, at the level it is asked for', () => {
    const picture: BrowserVersion = {
      draw: (step, _input, context) =>
        context
          .picture(
            { kind: 'canvas', canvas: canvasOfSize(80, 60) },
            step.inner ?? [],
          )
          .at(context.level),
    }
    const outer = createSharpStep('flop', {})
    const render = engineRender(
      enginePicture(
        plan({
          steps: [
            {
              stepId: outer.id,
              step: outer,
              version: picture,
              inner: [stepOf(createSharpStep('flip', {}))],
            },
          ],
        }),
        { kind: StartPictureKind.Canvas },
        NO_IMAGES,
        new Map(),
        new Map(),
      ),
      { level: 1, tiles: [{ level: 1, column: 0, row: 0 }] },
    )
    expect(render.request.nodes).toMatchObject([
      { program: RenderProgram.Fill, width: 40, height: 30 },
      { program: RenderProgram.Copy, width: 40, height: 30 },
    ])
    expect(render.size).toEqual({ width: 80, height: 60 })
  })
})

describe('the images a browser plan draws from', () => {
  it('are its layers’ images and the files its pictures start from, each once, empty layers having none', () => {
    const layer = (path?: string): BrowserStep => ({
      stepId: `layer-${path ?? 'empty'}`,
      step: {
        kind: 'layer',
        ...DEFAULT_LAYER_SETTINGS,
        ...(path === undefined ? {} : { path }),
      },
      version: COPY,
    })
    const picture: BrowserStep = {
      stepId: 'picture',
      step: {
        kind: 'embedded-document',
        input: { kind: 'file', path: '/result' },
        steps: [],
        ...DEFAULT_LAYER_SETTINGS,
      },
      version: COPY,
      inner: [layer('/inner'), layer('/a')],
    }
    expect(
      planImagePaths(plan({ steps: [layer('/a'), layer(), picture] })),
    ).toEqual(['/a', '/result', '/inner'])
  })

  it('are also those of the layers drawn through their own mask (masks decision 3)', () => {
    const inner: BrowserStep = {
      stepId: 'layer',
      step: { kind: 'layer', ...DEFAULT_LAYER_SETTINGS, path: '/masked' },
      version: COPY,
    }
    const masked: BrowserStep = {
      stepId: 'layer',
      step: {
        kind: 'masked',
        mask: {
          mask: { density: 100, steps: [] },
          canvas: { width: 40, height: 30 },
          images: {},
        },
        steps: [inner.step],
        stepIds: ['layer'],
      },
      version: COPY,
      inner: [inner],
    }
    expect(planImagePaths(plan({ steps: [masked] }))).toEqual(['/masked'])
  })

  it('are also those of the base of a clip and the steps clipped to it (masks decision 14)', () => {
    const base: BrowserStep = {
      stepId: 'base',
      step: { kind: 'layer', ...DEFAULT_LAYER_SETTINGS, path: '/base' },
      version: COPY,
    }
    const top: BrowserStep = {
      stepId: 'top',
      step: { kind: 'layer', ...DEFAULT_LAYER_SETTINGS, path: '/top' },
      version: COPY,
    }
    const clip: BrowserStep = {
      stepId: 'base',
      step: {
        kind: 'clipped',
        base: [base.step],
        baseStepIds: ['base'],
        steps: [top.step],
        stepIds: ['top'],
      },
      version: COPY,
      base: [base],
      inner: [top],
    }
    expect(planImagePaths(plan({ steps: [clip] }))).toEqual(['/base', '/top'])
  })
})

describe('the LUTs a browser plan draws with', () => {
  it('are those of its LUT steps, inside masks and clips too, each once', () => {
    const lut = (path: string): BrowserStep => ({
      stepId: path,
      step: { kind: 'lut', lut: path, input: 'srgb' },
      version: COPY,
    })
    const masked: BrowserStep = {
      ...lut('/outer'),
      step: { kind: 'replace' } as BrowserStep['step'],
      base: [lut('/base')],
      inner: [lut('/a')],
    }
    expect(planLutPaths(plan({ steps: [lut('/a'), masked] }))).toEqual([
      '/a',
      '/base',
    ])
  })

  it('are also those a recipe looks colours up in', () => {
    const recipe: BrowserStep = {
      stepId: 'recipe',
      step: {
        kind: 'recipe',
        steps: [
          createSharpStep('negate'),
          { kind: 'lut', lut: '/a', input: 'srgb' },
          { kind: 'lut', lut: '/b', input: 'linear' },
        ],
      },
      version: COPY,
    }
    expect(planLutPaths(plan({ steps: [recipe] }))).toEqual(['/a', '/b'])
  })
})

describe('drawing only what the screen does not keep already', () => {
  const canvas = { ...canvasOfSize(1000, 500), background: '#ff0000' }
  const picture = enginePicture(
    plan({ start: { kind: BrowserStartKind.Canvas, canvas } }),
    { kind: StartPictureKind.Canvas },
    NO_IMAGES,
    new Map(),
    new Map(),
  )
  const BOTH = {
    level: 0,
    tiles: [FIRST, { level: 0, column: 1, row: 0 }],
  }

  it('leaves out the tiles kept already, while still naming every tile of the view', () => {
    const whole = engineRender(picture, BOTH)
    const first = whole.tiles[0]?.key ?? ''

    const render = engineRender(picture, BOTH, new Set([first]))

    expect(render.tiles).toEqual(whole.tiles)
    expect(render.request.targets).toEqual([whole.tiles[1]?.key])
    expect(render.request.nodes.map(({ key }) => key)).not.toContain(first)
  })

  it('puts the renders of several views in one request, every node once', () => {
    const overview = engineRender(picture, {
      level: 1,
      tiles: [{ level: 1, column: 0, row: 0 }],
    })
    const detail = engineRender(picture, BOTH)
    const again = engineRender(picture, BOTH)

    const request = combinedRequest([overview, detail, again])

    expect(request?.targets).toEqual([
      ...overview.request.targets,
      ...detail.request.targets,
    ])
    const keys = request?.nodes.map(({ key }) => key) ?? []
    expect(new Set(keys).size).toBe(keys.length)
    expect(new Set(keys)).toEqual(
      new Set(
        [...overview.request.nodes, ...detail.request.nodes].map(
          ({ key }) => key,
        ),
      ),
    )
  })

  it('has nothing to ask for when every tile is kept', () => {
    const whole = engineRender(picture, BOTH)
    const kept = new Set(whole.tiles.map(({ key }) => key))

    expect(combinedRequest([engineRender(picture, BOTH, kept)])).toBeUndefined()
  })
})

describe('a step’s small picture drawn by the engine (decision 12 of the browser preview to-do)', () => {
  it('is drawn inside 96 px, from the coarsest level of its pyramid as sharp as that, as one target', () => {
    const picture = enginePicture(
      plan({
        start: {
          kind: BrowserStartKind.Canvas,
          canvas: canvasOfSize(4000, 3000),
        },
      }),
      { kind: StartPictureKind.Canvas },
      NO_IMAGES,
      new Map(),
      new Map(),
    )

    const render = thumbnailRender(picture)

    expect(render.size).toEqual({ width: 4000, height: 3000 })
    expect(render.drawn).toEqual({ width: 96, height: 72 })
    expect(render.request.targets).toEqual([render.key])
    const target = render.request.nodes.find(({ key }) => key === render.key)
    expect(target).toMatchObject({ width: 96, height: 72 })
    const widest = Math.max(
      ...render.request.nodes.map((node) => ('width' in node ? node.width : 0)),
    )
    expect(widest).toBeLessThanOrEqual(TILE_SIZE)
  })

  it('is the picture itself at full size when it is small already', () => {
    const picture = enginePicture(
      plan({
        start: { kind: BrowserStartKind.Canvas, canvas: canvasOfSize(40, 30) },
      }),
      { kind: StartPictureKind.Canvas },
      NO_IMAGES,
      new Map(),
      new Map(),
    )
    const full = engineRender(picture, {
      level: 0,
      tiles: [FIRST],
    })

    const render = thumbnailRender(picture)

    expect(render.drawn).toEqual({ width: 40, height: 30 })
    expect(render.key).toBe(full.tiles[0]?.key)
  })

  it('is the same key for the same picture, so a picture drawn already is known', () => {
    const steps: BrowserStep[] = [
      {
        stepId: 'copy',
        step: createSharpStep('flip') as SharpStep,
        version: COPY,
      },
    ]
    const drawn = (): string =>
      thumbnailRender(
        enginePicture(
          plan({
            start: {
              kind: BrowserStartKind.Canvas,
              canvas: canvasOfSize(500, 500),
            },
            steps,
          }),
          { kind: StartPictureKind.Canvas },
          NO_IMAGES,
          new Map(),
          new Map(),
        ),
      ).key

    expect(drawn()).toBe(drawn())
  })
})

/**
 * Each of these steps reads the picture before it more than once, so without
 * sharing it the work doubles at every step and 40 would never finish.
 */
describe('a long run of steps that read the picture before them more than once', () => {
  const MANY = 40

  function negate(index: number, blended: boolean): BrowserStep {
    const step = createSharpStep('negate')
    const blend = { mode: 'multiply' as const, opacity: index + 1 }
    const version = BROWSER_VERSIONS.sharp.negate
    if (version === undefined) throw new Error('No version of negate.')
    return stepOf(blended ? { ...step, blend } : step, version)
  }

  function masked(index: number): BrowserStep {
    const inner = negate(index, false)
    return {
      stepId: inner.stepId,
      step: {
        kind: 'masked',
        mask: {
          mask: MaskSchema.parse({ steps: [] }),
          canvas: { width: 40, height: 30 },
          images: {},
        },
        steps: [inner.step],
        stepIds: [inner.stepId],
      },
      version: versionOf('stepMask'),
      inner: [inner],
    }
  }

  function clipped(base: BrowserStep[], inner: BrowserStep[]): BrowserStep {
    return {
      stepId: 'clip',
      step: {
        kind: 'clipped',
        base: base.map(({ step }) => step),
        baseStepIds: base.map(({ stepId }) => stepId),
        steps: inner.map(({ step }) => step),
        stepIds: inner.map(({ stepId }) => stepId),
      },
      version: versionOf('clip'),
      base,
      inner,
    }
  }

  function versionOf(name: 'stepMask' | 'clip'): BrowserVersion {
    const version = BROWSER_VERSIONS[name]
    if (version === undefined) throw new Error(`No version of ${name}.`)
    return version
  }

  const run = (step: (index: number) => BrowserStep): BrowserStep[] =>
    Array.from({ length: MANY }, (_, index) => step(index))

  it.each([
    { name: 'blended', steps: run((index) => negate(index, true)) },
    { name: 'masked', steps: run(masked) },
    {
      name: 'clipped',
      steps: run((index) =>
        clipped([negate(index, true)], [negate(index, false)]),
      ),
    },
    {
      name: 'blended inside a clip',
      steps: [
        clipped(
          [negate(0, false)],
          run((index) => negate(index, true)),
        ),
      ],
    },
  ])('plans $name steps with a few nodes each', ({ steps }) => {
    const { request } = engineRender(
      enginePicture(
        plan({ steps }),
        { kind: StartPictureKind.Canvas },
        NO_IMAGES,
        new Map(),
        new Map(),
      ),
      { level: 0, tiles: [FIRST] },
    )
    expect(request.nodes.length).toBeGreaterThan(MANY)
    expect(request.nodes.length).toBeLessThan(MANY * 10)
  })
})
