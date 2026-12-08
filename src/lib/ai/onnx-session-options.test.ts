import { describe, expect, it } from 'vitest'

import { onnxModelManifest } from './onnx-catalogue.ts'
import type { OnnxModel } from './onnx-catalogue.ts'
import { onnxSessionOptions } from './onnx-session-options.ts'

const MODEL: OnnxModel = {
  ...onnxModelManifest().models[0],
  cpuNodes: ['/decoder/Split_33', '/decoder/Split_34'],
}

describe('onnxSessionOptions', () => {
  it("runs the model's nodes that need more storage buffers than WebGPU allows on the CPU, and the rest on the GPU", () => {
    expect(onnxSessionOptions('webgpu', MODEL).executionProviders).toEqual([
      {
        name: 'webgpu',
        forceCpuNodeNames: ['/decoder/Split_33', '/decoder/Split_34'],
      },
    ])
  })

  it('runs the whole model on the CPU when asked', () => {
    expect(onnxSessionOptions('cpu', MODEL).executionProviders).toEqual(['cpu'])
  })
})
