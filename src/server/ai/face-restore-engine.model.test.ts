// @vitest-environment node
import { access, mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { AiToolId } from '@/features/ai/ai-tools'
import {
  FaceRestoreRunsOn,
  defaultFaceRestoreModel,
} from '@/lib/ai/face-restore-catalogue'
import { ONNX_MODELS_ROOT } from '@/lib/ai/onnx-models'

import { ONNX_DEVICES } from '../config/config.ts'
import { FaceRestoreEngine } from './face-restore-engine.ts'

/** YuNet's own example photo of many people, from the same pinned commit as the model (MIT). */
const PHOTO =
  'https://huggingface.co/opencv/face_detection_yunet/resolve/3cc26e7f1014a5ee5d74a42acee58bafc9d0a310/example_outputs/largest_selfie.jpg'
const LOAD_AND_RUN_MS = 900_000
/** A pixel counts as changed when one of its channels moved by more than this. */
const CHANGED = 8

const device =
  ONNX_DEVICES.find(
    (candidate) => candidate === process.env.LEMONIFY_ONNX_DEVICE,
  ) ?? 'cpu'

async function rgb(file: string): Promise<Buffer> {
  return sharp(file).removeAlpha().raw().toBuffer()
}

function changedShare(before: Buffer, after: Buffer): number {
  let changed = 0
  for (let at = 0; at < before.length; at += 3) {
    let moved = 0
    for (let channel = 0; channel < 3; channel += 1)
      moved = Math.max(
        moved,
        Math.abs((before[at + channel] ?? 0) - (after[at + channel] ?? 0)),
      )
    if (moved > CHANGED) changed += 1
  }
  return changed / (before.length / 3)
}

/**
 * RestoreFormer++ and YuNet themselves, on the CPU so it runs on any
 * machine, or on the GPU with LEMONIFY_ONNX_DEVICE=webgpu. The models are
 * downloaded into ${ONNX_MODELS_ROOT} the first time, as the app does.
 */
describe('Face restoration with RestoreFormer++ and YuNet', () => {
  let root = ''
  let input = ''
  const model = defaultFaceRestoreModel(FaceRestoreRunsOn.Server)
  const engine = new FaceRestoreEngine({
    modelsRoot: path.resolve(ONNX_MODELS_ROOT),
    device,
  })

  async function restore(strength: number, name: string): Promise<string> {
    const output = path.join(root, name)
    const done = await engine.run(
      {
        tool: AiToolId.FaceRestore,
        settings: { model: model.name, strength },
        requests: [{ id: name, input, output }],
      },
      () => {},
    ).result
    const { width, height } = await sharp(input).metadata()
    expect(done).toEqual([{ id: name, width, height }])
    return output
  }

  beforeAll(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'face-restore-'))
    const response = await fetch(PHOTO)
    if (!response.ok)
      throw new Error(
        `The test photo could not be downloaded (${response.status}).`,
      )
    input = path.join(root, 'selfie.jpg')
    await writeFile(input, new Uint8Array(await response.arrayBuffer()))
  })

  afterAll(async () => {
    await engine.close()
    await rm(root, { recursive: true, force: true })
  })

  it(
    'restores the faces of a group photo, keeping its size, the rest of the picture and both licences beside the models',
    async () => {
      const started = performance.now()
      const output = await restore(100, 'restored.png')
      console.info(
        `Face restoration on ${device}: ${Math.round(performance.now() - started)} ms, the models' first load included`,
      )
      const share = changedShare(await rgb(input), await rgb(output))
      expect(share).toBeGreaterThan(0.01)
      expect(share).toBeLessThan(0.8)
      for (const file of [model.licenceFile, model.detector.licenceFile])
        await access(path.join(ONNX_MODELS_ROOT, model.directory, file.name))
    },
    LOAD_AND_RUN_MS,
  )

  it(
    'leaves the picture as it was at a Strength of 0',
    async () => {
      const output = await restore(0, 'untouched.png')
      expect(changedShare(await rgb(input), await rgb(output))).toBe(0)
    },
    LOAD_AND_RUN_MS,
  )
})
