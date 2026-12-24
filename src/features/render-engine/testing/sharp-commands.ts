import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import sharp from 'sharp'
import type { Sharp } from 'sharp'
import type { BrowserCommand, BrowserCommandContext } from 'vitest/node'

import { makeParityImages } from '../../../../e2e/fixtures.ts'
import type {
  PlanBase,
  PlanEngineStep,
  PlanLut,
} from '../../pipeline/plan/plan-steps.ts'
import type { RawImage } from '../../../server/tools/layer-compositor.ts'
import type {
  SharpFill,
  SharpLayer,
  SharpPicture,
  SharpPixels,
  SharpReference,
  SharpRender,
} from './sharp-picture.ts'
import { SharpPicture as SharpPictures } from './sharp-picture.ts'
import { encodeLut } from '../../luts/lut.ts'
import { TEST_LUTS, testLut } from './test-luts.ts'

const ALPHA_MAX = 255

type CompositeImage =
  typeof import('../../../server/tools/layer-compositor.ts')['compositeImage']

/** The server's layer compositor, loaded by the test project's module runner, which resolves the app's `@/` imports that loading this config does not. */
async function serverCompositeImage(
  context: BrowserCommandContext,
): Promise<CompositeImage> {
  const loaded = await context.project.import<Record<string, unknown>>(
    '/src/server/tools/layer-compositor.ts',
  )
  const { compositeImage } = loaded
  if (typeof compositeImage !== 'function') {
    throw new Error('The layer compositor has no compositeImage.')
  }
  // The module is the one CompositeImage is read from, loaded at run time.
  return compositeImage as CompositeImage
}

type ImageEngineModule = typeof import('../../../server/tools/image-engine.ts')

/** The server's image engine, loaded as the layer compositor is. */
async function serverImageEngine(
  context: BrowserCommandContext,
): Promise<ImageEngineModule> {
  const loaded = await context.project.import<Record<string, unknown>>(
    '/src/server/tools/image-engine.ts',
  )
  if (typeof loaded.SharpImageEngine !== 'function') {
    throw new Error('The image engine module has no SharpImageEngine.')
  }
  // The module is the one ImageEngineModule is read from, loaded at run time.
  return loaded as unknown as ImageEngineModule
}

const PICTURE_NAMES: ReadonlySet<string> = new Set(Object.values(SharpPictures))

/** The file a step names by its test picture's name. */
function fileOf(name: string, folder: string): string {
  if (!PICTURE_NAMES.has(name)) {
    throw new Error(`${name} is not a test picture.`)
  }
  return path.join(folder, `${name}.png`)
}

function baseFiles(base: PlanBase, folder: string): PlanBase {
  return base.kind === 'file'
    ? { kind: 'file', path: fileOf(base.path, folder) }
    : base
}

/** A mask's images, each test picture's name made its file. */
function imageFiles(
  images: Readonly<Record<string, string>>,
  folder: string,
): Record<string, string> {
  const files: Record<string, string> = {}
  for (const [sourceId, name] of Object.entries(images)) {
    files[sourceId] = fileOf(name, folder)
  }
  return files
}

/** A LUT step with its test LUT's name made its file. */
function lutFile(step: PlanLut, folder: string): PlanLut {
  testLut(step.lut)
  return { ...step, lut: path.join(folder, `${step.lut}.lut`) }
}

/** The steps with each test picture's name made its file. */
function stepFiles(
  steps: ReadonlyArray<PlanEngineStep>,
  folder: string,
): PlanEngineStep[] {
  const resolved: PlanEngineStep[] = []
  for (const step of steps) {
    if (step.kind === 'layer') {
      resolved.push(
        step.path === undefined
          ? step
          : { ...step, path: fileOf(step.path, folder) },
      )
      continue
    }
    if (step.kind === 'embedded-document') {
      resolved.push({
        ...step,
        input: baseFiles(step.input, folder),
        steps: stepFiles(step.steps, folder),
      })
      continue
    }
    if (step.kind === 'masked') {
      resolved.push({
        ...step,
        mask: { ...step.mask, images: imageFiles(step.mask.images, folder) },
        steps: stepFiles(step.steps, folder),
      })
      continue
    }
    if (step.kind === 'mask') {
      resolved.push({ ...step, images: imageFiles(step.images, folder) })
      continue
    }
    if (step.kind === 'clipped') {
      resolved.push({
        ...step,
        base: stepFiles(step.base, folder),
        steps: stepFiles(step.steps, folder),
      })
      continue
    }
    if (step.kind === 'lut') {
      resolved.push(lutFile(step, folder))
      continue
    }
    if (step.kind === 'recipe') {
      const steps = step.steps.map((held) =>
        held.kind === 'lut' ? lutFile(held, folder) : held,
      )
      resolved.push({ ...step, steps })
      continue
    }
    resolved.push(step)
  }
  return resolved
}

async function writeLuts(folder: string): Promise<void> {
  for (const [name, lut] of Object.entries(TEST_LUTS)) {
    await writeFile(path.join(folder, `${name}.lut`), encodeLut(lut))
  }
}

async function writePictures(folder: string): Promise<void> {
  const images = await makeParityImages()
  for (const name of PICTURE_NAMES) {
    const picture = images[name as SharpPicture]
    await writeFile(fileOf(name, folder), picture)
  }
}

async function rawOf(image: Sharp): Promise<SharpPixels> {
  const { data, info } = await image
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  return {
    width: info.width,
    height: info.height,
    raw: data.toString('base64'),
  }
}

async function rawImageOf(name: SharpPicture): Promise<RawImage> {
  const images = await makeParityImages()
  const { data, info } = await sharp(images[name])
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  return { data, width: info.width, height: info.height }
}

function pixelsOf(image: RawImage): SharpPixels {
  return {
    width: image.width,
    height: image.height,
    raw: image.data.toString('base64'),
  }
}

/** Sharp's own pixels of a test picture, and the lossless WebP the browser decodes, run in Node for the browser tests. */
export const sharpPicture: BrowserCommand<[name: SharpPicture]> = async (
  _context,
  name,
): Promise<SharpReference> => {
  const images = await makeParityImages()
  const source = images[name]
  const pixels = await rawOf(sharp(source))
  const webp = await sharp(source).webp({ lossless: true }).toBuffer()
  return { ...pixels, webp: webp.toString('base64') }
}

/** A canvas Sharp creates filled with one colour. */
export const sharpFill: BrowserCommand<[fill: SharpFill]> = async (
  _context,
  fill,
): Promise<SharpPixels> => {
  const [r, g, b, alpha] = fill.rgba
  return rawOf(
    sharp({
      create: {
        width: fill.width,
        height: fill.height,
        channels: 4,
        background: { r, g, b, alpha: alpha / ALPHA_MAX },
      },
    }),
  )
}

/**
 * A layer put on a picture by the server's own layer compositor, and, when
 * `preview` is given, the result shrunk to that size, as a view zoomed out
 * is compared with it (decision 26).
 */
export const sharpLayer: BrowserCommand<[layer: SharpLayer]> = async (
  context,
  layer,
): Promise<SharpPixels> => {
  const compositeImage = await serverCompositeImage(context)
  const canvas = await rawImageOf(layer.canvas)
  const image = await rawImageOf(layer.image)
  const result = await compositeImage(canvas, image, layer.settings)
  if (layer.preview === undefined) return pixelsOf(result)
  return rawOf(
    sharp(result.data, {
      raw: { width: result.width, height: result.height, channels: 4 },
    }).resize(layer.preview.width, layer.preview.height, { fit: 'fill' }),
  )
}

/**
 * Steps drawn by the server's own image engine, as a document's picture is
 * (decision 26): layers, painted layers and pictures of their own, at full
 * size, and, when `preview` is given, shrunk to that size as a server
 * preview is.
 */
export const sharpRender: BrowserCommand<[render: SharpRender]> = async (
  context,
  render,
): Promise<SharpPixels> => {
  const { SharpImageEngine, EngineTargetKind } =
    await serverImageEngine(context)
  const folder = await mkdtemp(path.join(tmpdir(), 'sharp-render-'))
  try {
    await writePictures(folder)
    await writeLuts(folder)
    const output = path.join(folder, 'picture.png')
    await new SharpImageEngine().render({
      input: baseFiles(render.input, folder),
      steps: stepFiles(render.steps, folder),
      target: { kind: EngineTargetKind.Intermediate },
      output,
    })
    const picture = sharp(output)
    if (render.preview === undefined) return await rawOf(picture)
    const full = await rawOf(picture)
    return rawOf(
      sharp(Buffer.from(full.raw, 'base64'), {
        raw: { width: full.width, height: full.height, channels: 4 },
      }).resize(render.preview.width, render.preview.height, { fit: 'fill' }),
    )
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
}
