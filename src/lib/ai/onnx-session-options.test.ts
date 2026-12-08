import { describe, expect, it } from 'vitest'

import { onnxSessionOptions } from './onnx-session-options.ts'

describe('onnxSessionOptions', () => {
  it('lets a WebGPU shader use more storage buffers than the WebGPU default of 16', () => {
    const options = onnxSessionOptions('webgpu')
    expect(options.executionProviders).toEqual(['webgpu'])
    expect(
      Number(
        options.extra[
          'ep.webgpuexecutionprovider.maxStorageBuffersPerShaderStage'
        ],
      ),
    ).toBeGreaterThan(16)
  })

  it('asks nothing of the GPU on the CPU', () => {
    const options = onnxSessionOptions('cpu')
    expect(options.executionProviders).toEqual(['cpu'])
    expect(options.extra).toEqual({})
  })
})
