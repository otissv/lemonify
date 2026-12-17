/**
 * Finds which of generative fill's graphs this machine's graphics card computes
 * wrongly. It fills a made-up picture on the card, runs sampled calls of each
 * graph again on the CPU with the same input, and prints how far apart the two
 * are.
 *
 *   pnpm compare:fill-devices [--optimization=disabled] [--subject=cpu]
 *
 * `--optimization=disabled` runs the card without ONNX Runtime's graph
 * optimizations; `--subject=cpu` compares the CPU with itself, which checks
 * the script where there is no card.
 */
import { mkdtemp } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'
import sharp from 'sharp'
import { z } from 'zod'

import { AiToolId } from '@/features/ai/ai-tools'
import { defaultGenerativeFillModel } from '@/lib/ai/generative-fill-catalogue'
import { inpaintCrop } from '@/lib/ai/inpaint'
import { ONNX_MODELS_ROOT } from '@/lib/ai/onnx-models'

import { keptDifference, tensorDifference } from '@/server/ai/fill-measures'
import { GenerativeFillEngine } from '@/server/ai/generative-fill-engine'
import type { GraphLoader } from '@/server/ai/generative-fill-graphs'
import { onnxRuntimeGraph } from '@/server/ai/generative-fill-session'
import { storedAreaPng } from '@/server/ai/stored-area'

const WIDTH = 960
const HEIGHT = 640
const BOX = { left: 380, top: 380, width: 200, height: 160 }
/** The calls of a graph that are checked: its first two, and some along the UNet's and the prior's steps. */
const SAMPLED: ReadonlySet<number> = new Set([0, 1, 12, 24, 49])
/** Past this, the two devices disagree by more than their rounding: a card's fp16 is up to 7% from the CPU's on the text encoder and the prior and still fills well, and the wrongly computed UNet was 63% off. */
const TOLERANCE = 0.15
const SCENE = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}"><rect width="${WIDTH}" height="${HEIGHT}" fill="#8cbdea"/><rect y="288" width="${WIDTH}" height="352" fill="#468c3c"/></svg>`

const { values } = parseArgs({
  options: {
    subject: { type: 'string', default: 'webgpu' },
    optimization: { type: 'string', default: 'all' },
  },
})
const { subject, optimization } = z
  .strictObject({
    subject: z.enum(['webgpu', 'cpu']),
    optimization: z.enum(['all', 'disabled']),
  })
  .parse(values)

let wrong = 0

const compared: GraphLoader = async (graph, file, device) => {
  if (device === 'cpu') return onnxRuntimeGraph(graph, file, 'cpu')
  const tested = await onnxRuntimeGraph(graph, file, subject, optimization)
  const reference = await onnxRuntimeGraph(graph, file, 'cpu')
  let call = 0
  return {
    async run(feeds) {
      const found = await tested.run(feeds)
      const index = call++
      if (!SAMPLED.has(index)) return found
      const expected = await reference.run(feeds)
      for (const [name, value] of Object.entries(expected)) {
        const actual = found[name]
        if (actual === undefined) continue
        const { relative, nonFinite } = tensorDifference(value, actual)
        const bad = !(relative <= TOLERANCE)
        if (bad) wrong += 1
        console.log(
          `${bad ? 'WRONG' : 'ok   '} ${graph} call ${index} ${name}: off by ${(relative * 100).toFixed(2)}%, ${nonFinite} not finite`,
        )
      }
      return found
    },
    async release() {
      await tested.release()
      await reference.release()
    },
  }
}

const model = defaultGenerativeFillModel()
const folder = await mkdtemp(path.join(os.tmpdir(), 'fill-compare-'))
const input = path.join(folder, 'scene.png')
const output = path.join(folder, 'fill.png')
await sharp(Buffer.from(SCENE)).ensureAlpha().png().toFile(input)
const engine = new GenerativeFillEngine({
  modelsRoot: path.resolve(ONNX_MODELS_ROOT),
  device: 'webgpu',
  loadGraph: compared,
})
const greys = new Uint8Array(BOX.width * BOX.height).fill(255)
await engine.run(
  {
    tool: AiToolId.GenerativeFill,
    settings: {
      model: model.name,
      area: { ...BOX, png: await storedAreaPng(greys, BOX.width, BOX.height) },
      prompt: 'a red brick wall',
      seed: 42,
    },
    requests: [{ id: 'scene', input, output }],
  },
  () => {},
  (reason) => console.log(`A graph ran on the CPU instead (${reason}).`),
).result

const crop = inpaintCrop(BOX, { width: WIDTH, height: HEIGHT }, model.crop)
const kept = keptDifference(
  await sharp(input).extract(crop).raw().toBuffer(),
  await sharp(output).raw().toBuffer(),
)
await engine.close()
console.log(`Around the area the fill is off by ${kept.toFixed(1)} of 255.`)
console.log(`${wrong} outputs disagree. The fill is ${output}`)
