// @vitest-environment node
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { AiToolId } from '@/features/ai/ai-tools'
import { FACE_TEMPLATE, detectorOutputNames } from '@/lib/ai/face-restore'
import type { DetectorOutputs } from '@/lib/ai/face-restore'
import { faceRestoreModelManifest } from '@/lib/ai/face-restore-catalogue'
import type { FaceRestoreModel } from '@/lib/ai/face-restore-catalogue'

import { AiCancelledError, AiEngineError } from './ai-engine.ts'
import { CpuReason } from './placed-sessions.ts'
import { FaceRestoreEngine } from './face-restore-engine.ts'
import type {
  FaceRestoreSession,
  FaceRestoreSessionFactory,
} from './face-restore-engine.ts'

const BASE = faceRestoreModelManifest().models[0]
if (BASE === undefined)
  throw new Error('The catalogue has no face restoration model.')
const FACE = 16
const FINDER = 64
const MODEL: FaceRestoreModel = {
  ...BASE,
  input: { ...BASE.input, size: FACE },
  detector: {
    ...BASE.detector,
    input: { ...BASE.detector.input, size: FINDER },
  },
}
/** Where the fake finder puts the face: the template shrunk to the face's own size, moved 20 pixels in. */
const OFFSET = 20

function findings(faces: number): DetectorOutputs {
  const outputs: Record<string, Float32Array> = {}
  for (const name of detectorOutputNames()) {
    const [kind, strideText] = name.split('_')
    const stride = Number(strideText)
    const anchors = (FINDER / stride) ** 2
    const width = { cls: 1, obj: 1, bbox: 4, kps: 10 }[kind ?? 'cls'] ?? 1
    outputs[name] = new Float32Array(anchors * width)
  }
  for (let face = 0; face < faces; face += 1) {
    const row = face
    const at = row * (FINDER / 32)
    const down = face * 24
    ;(outputs.cls_32 as Float32Array)[at] = 1
    ;(outputs.obj_32 as Float32Array)[at] = 1
    ;(outputs.bbox_32 as Float32Array).set(
      [0.9, 0.9 - row + down / 32, Math.log(0.5), Math.log(0.5)],
      at * 4,
    )
    const kps = outputs.kps_32 as Float32Array
    for (const [mark, point] of FACE_TEMPLATE.entries()) {
      kps[at * 10 + mark * 2] = ((point.x * FACE) / 512 + OFFSET) / 32
      kps[at * 10 + mark * 2 + 1] =
        ((point.y * FACE) / 512 + OFFSET + down) / 32 - row
    }
  }
  return outputs
}

/** Finds `faces` faces and makes every face white, counting its runs. */
class WhiteSession implements FaceRestoreSession {
  faces = 1
  restores = 0
  released = false
  fail: Error | undefined
  onRestore: (() => void) | undefined

  async detect(input: Float32Array): Promise<DetectorOutputs> {
    expect(input).toHaveLength(3 * FINDER * FINDER)
    return findings(this.faces)
  }

  async restore(input: Float32Array): Promise<Float32Array> {
    expect(input).toHaveLength(3 * FACE * FACE)
    if (this.fail !== undefined) throw this.fail
    this.restores += 1
    this.onRestore?.()
    return new Float32Array(input.length).fill(1)
  }

  async release(): Promise<void> {
    this.released = true
  }
}

describe('FaceRestoreEngine (AI tools decisions 41 to 45)', () => {
  let root = ''
  let session: WhiteSession
  let loads: string[]
  const factory: FaceRestoreSessionFactory = async (paths, device) => {
    loads.push(`${device}:${paths.restorer}:${paths.detector}`)
    return session
  }

  function engine(
    options: Partial<ConstructorParameters<typeof FaceRestoreEngine>[0]> = {},
  ): FaceRestoreEngine {
    return new FaceRestoreEngine({
      modelsRoot: root,
      device: 'cpu',
      models: [MODEL],
      install: async (where, model) => ({
        restorer: path.join(where, model.directory, model.file.name),
        detector: path.join(where, model.directory, model.detector.file.name),
      }),
      createSession: factory,
      ...options,
    })
  }

  async function picture(name: string): Promise<string> {
    const file = path.join(root, name)
    await sharp({
      create: {
        width: 64,
        height: 64,
        channels: 4,
        background: { r: 100, g: 100, b: 100, alpha: 0.5 },
      },
    })
      .png()
      .toFile(file)
    return file
  }

  async function run(strength: number, output = 'out.png') {
    const input = await picture('in.png')
    const progress: number[] = []
    const results = await engine().run(
      {
        tool: AiToolId.FaceRestore,
        settings: { model: MODEL.name, strength },
        requests: [{ id: 'a', input, output: path.join(root, output) }],
      },
      (fraction) => progress.push(fraction),
    ).result
    const { data, info } = await sharp(path.join(root, output))
      .raw()
      .toBuffer({ resolveWithObject: true })
    const at = (x: number, y: number): number[] => [
      ...data.subarray((y * 64 + x) * 4, (y * 64 + x) * 4 + 4),
    ]
    return { results, info, at, progress }
  }

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'face-restore-engine-'))
    session = new WhiteSession()
    loads = []
  })

  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it('restores each face found and blends it back, keeping the size, the transparency and the rest of the picture, and loads the models once', async () => {
    const { results, info, at, progress } = await run(100)
    expect(results).toEqual([{ id: 'a', width: 64, height: 64 }])
    expect([info.width, info.height, info.channels]).toEqual([64, 64, 4])
    expect(at(OFFSET + 8, OFFSET + 8)).toEqual([255, 255, 255, 128])
    expect(at(60, 60)).toEqual([100, 100, 100, 128])
    expect(session.restores).toBe(1)
    expect(loads).toEqual([
      `cpu:${path.join(root, MODEL.directory, MODEL.file.name)}:${path.join(root, MODEL.directory, MODEL.detector.file.name)}`,
    ])
    expect(progress.at(-1)).toBe(1)
  })

  it('frees the GPU copy when the GPU runs out of memory and restores the picture again on the CPU (AI tools decision 49)', async () => {
    const input = await picture('in.png')
    const gpu = new WhiteSession()
    gpu.fail = new Error(
      'vkAllocateMemory failed with VK_ERROR_OUT_OF_DEVICE_MEMORY',
    )
    const heard: CpuReason[] = []
    const devices: string[] = []
    await engine({
      device: 'webgpu',
      freeGpuBytes: async () => undefined,
      createSession: async (_paths, device) => {
        devices.push(device)
        return device === 'webgpu' ? gpu : session
      },
    }).run(
      {
        tool: AiToolId.FaceRestore,
        settings: { model: MODEL.name, strength: 100 },
        requests: [{ id: 'a', input, output: path.join(root, 'a.png') }],
      },
      () => {},
      (reason) => heard.push(reason),
    ).result
    expect(devices).toEqual(['webgpu', 'cpu'])
    expect(gpu.released).toBe(true)
    expect(session.restores).toBe(1)
    expect(heard).toEqual([CpuReason.RanOut])
  })

  it('runs on the CPU and says so when the models need more graphics memory than is free (AI tools decision 49)', async () => {
    const input = await picture('in.png')
    const heard: CpuReason[] = []
    await engine({ device: 'webgpu', freeGpuBytes: async () => 0 }).run(
      {
        tool: AiToolId.FaceRestore,
        settings: { model: MODEL.name, strength: 100 },
        requests: [{ id: 'a', input, output: path.join(root, 'a.png') }],
      },
      () => {},
      (reason) => heard.push(reason),
    ).result
    expect(loads[0]?.startsWith('cpu:')).toBe(true)
    expect(heard).toEqual([CpuReason.NoRoom])
  })

  it('mixes the restored face with the original by Strength', async () => {
    const { at } = await run(50)
    expect(at(OFFSET + 8, OFFSET + 8)).toEqual([178, 178, 178, 128])
  })

  it('leaves a picture with no faces, or a Strength of 0, as it was without restoring anything', async () => {
    session.faces = 0
    expect((await run(100)).at(OFFSET + 8, OFFSET + 8)).toEqual([
      100, 100, 100, 128,
    ])
    session.faces = 1
    expect((await run(0, 'zero.png')).at(OFFSET + 8, OFFSET + 8)).toEqual([
      100, 100, 100, 128,
    ])
    expect(session.restores).toBe(0)
  })

  it('stops between faces when cancelled', async () => {
    session.faces = 2
    const input = await picture('in.png')
    const running = engine().run(
      {
        tool: AiToolId.FaceRestore,
        settings: { model: MODEL.name, strength: 100 },
        requests: [{ id: 'a', input, output: path.join(root, 'a.png') }],
      },
      () => {},
    )
    session.onRestore = () => running.cancel()
    await expect(running.result).rejects.toBeInstanceOf(AiCancelledError)
    expect(session.restores).toBe(1)
  })

  it('says Face restoration failed in plain words, keeping the reason for the log', async () => {
    session.fail = new Error('Vulkan device lost')
    const failure = run(100)
    await expect(failure).rejects.toBeInstanceOf(AiEngineError)
    await expect(failure).rejects.toMatchObject({
      message: 'Face restoration failed.',
      detail: expect.stringContaining('Vulkan device lost'),
    })
  })

  it("refuses settings that are not Face restoration's and a model it does not have", async () => {
    const input = await picture('in.png')
    const request = { id: 'a', input, output: path.join(root, 'a.png') }
    await expect(
      engine().run(
        {
          tool: AiToolId.FaceRestore,
          settings: { model: MODEL.name },
          requests: [request],
        },
        () => {},
      ).result,
    ).rejects.toThrow('Those are not Face restoration settings.')
    await expect(
      engine().run(
        {
          tool: AiToolId.FaceRestore,
          settings: { model: 'nope', strength: 100 },
          requests: [request],
        },
        () => {},
      ).result,
    ).rejects.toThrow('There is no face restoration model "nope".')
  })

  it('lists its models for Face restoration only, and frees them on close', async () => {
    const faces = engine()
    expect(await faces.catalogue(AiToolId.FaceRestore)).toEqual({
      tool: AiToolId.FaceRestore,
      defaultModel: MODEL.name,
      models: [{ name: MODEL.name, description: MODEL.description }],
    })
    await expect(faces.catalogue(AiToolId.Denoise)).rejects.toBeInstanceOf(
      AiEngineError,
    )
    await (await run(100)).results
    const used = engine()
    await used.run(
      {
        tool: AiToolId.FaceRestore,
        settings: { model: MODEL.name, strength: 100 },
        requests: [
          {
            id: 'b',
            input: await picture('b.png'),
            output: path.join(root, 'b-out.png'),
          },
        ],
      },
      () => {},
    ).result
    await used.close()
    expect(session.released).toBe(true)
  })
})
