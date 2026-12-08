/** Where an ONNX model runs: on the GPU through WebGPU, or on the CPU. */
export type OnnxSessionDevice = 'webgpu' | 'cpu'

/**
 * Storage buffers one WebGPU shader may use. WebGPU's default is 16, and
 * ONNX Runtime asks for no more unless told; BiRefNet's decoder splits a
 * tensor into enough parts that one shader needs 17. Desktop Vulkan drivers
 * allow far more, so 32 leaves room for the models after it.
 */
const WEBGPU_STORAGE_BUFFERS_PER_SHADER = 32

export interface OnnxSessionOptions {
  executionProviders: OnnxSessionDevice[]
  extra: Record<string, string>
}

/** How a session is opened on each device, the same on the server and in the browser. */
export function onnxSessionOptions(
  device: OnnxSessionDevice,
): OnnxSessionOptions {
  if (device === 'cpu') return { executionProviders: ['cpu'], extra: {} }
  return {
    executionProviders: ['webgpu'],
    extra: {
      'ep.webgpuexecutionprovider.maxStorageBuffersPerShaderStage': String(
        WEBGPU_STORAGE_BUFFERS_PER_SHADER,
      ),
    },
  }
}
