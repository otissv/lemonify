import { describe, expect, it } from 'vitest'

import { AiToolId } from '@/features/ai/ai-tools'
import {
  FaceRestoreRunsOn,
  defaultFaceRestoreModel,
  faceRestoreModelFile,
  faceRestoreModelFiles,
  findFaceRestoreModel,
} from './face-restore-catalogue'

describe('the face restoration catalogue (AI tools decisions 41 and 44)', () => {
  it('pins RestoreFormer++ and YuNet by SHA-256, each with its licence file', () => {
    const model = defaultFaceRestoreModel(FaceRestoreRunsOn.Server)
    expect(model.name).toBe('restoreformer-pp')
    expect(model.tool).toBe(AiToolId.FaceRestore)
    expect(model.file).toEqual({
      name: 'RestoreFormer_PP.onnx',
      url: 'https://huggingface.co/MiCkSoftware/image_postprocess/resolve/b95051366f336f7fd8209408e1b788efb36205b2/RestoreFormer_PP.onnx',
      sha256:
        'f4db5a89902b6a2d452446f5721245a6f7185f699b6aec7b77285adb4d504337',
      bytes: 294264812,
    })
    expect(model.licence.name).toBe('Apache-2.0')
    expect(model.licenceFile.url).toContain(
      'wzhouxiff/RestoreFormerPlusPlus/70fdf30e5d79c5379db66699019180228f42f216/LICENSE',
    )
    expect(model.input).toEqual({ name: 'input', size: 512 })
    expect(model.output).toEqual({ name: '2701' })
    expect(model.detector.file.sha256).toBe(
      '8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4',
    )
    expect(model.detector.licence.name).toBe('MIT')
    expect(model.detector.input).toEqual({ name: 'input', size: 640 })
  })

  it('runs the same files on the server and in the browser', () => {
    expect(defaultFaceRestoreModel(FaceRestoreRunsOn.Browser)).toBe(
      defaultFaceRestoreModel(FaceRestoreRunsOn.Server),
    )
  })

  it('finds a model by name', () => {
    expect(
      findFaceRestoreModel('restoreformer-pp', FaceRestoreRunsOn.Browser)?.name,
    ).toBe('restoreformer-pp')
    expect(
      findFaceRestoreModel('other', FaceRestoreRunsOn.Server),
    ).toBeUndefined()
  })

  it('installs both models and both licence files into one folder, and gives the browser only the two models', () => {
    const model = defaultFaceRestoreModel(FaceRestoreRunsOn.Server)
    expect(faceRestoreModelFiles(model).map(({ name }) => name)).toEqual([
      'RestoreFormer_PP.onnx',
      'LICENSE',
      'face_detection_yunet_2023mar.onnx',
      'YUNET-LICENSE',
    ])
    expect(faceRestoreModelFile(model, 'RestoreFormer_PP.onnx')).toBe(
      model.file,
    )
    expect(
      faceRestoreModelFile(model, 'face_detection_yunet_2023mar.onnx'),
    ).toBe(model.detector.file)
    expect(faceRestoreModelFile(model, 'LICENSE')).toBeUndefined()
  })
})
