import type { OnnxModel } from './onnx-catalogue.ts'

/** Where an ONNX model runs: on the GPU through WebGPU, or on the CPU. */
export type OnnxSessionDevice = 'webgpu' | 'cpu'

export type OnnxExecutionProvider =
  | 'cpu'
  | { name: 'webgpu'; forceCpuNodeNames: string[] }

export interface OnnxSessionOptions {
  executionProviders: OnnxExecutionProvider[]
}

/**
 * How a session is opened on each device, the same on the server and in the
 * browser. On WebGPU, the nodes that need more storage buffers in one shader
 * than WebGPU allows run on the CPU and the rest on the GPU: ONNX Runtime
 * for Node cannot raise the limit, because its binding copies the setting in
 * after it has created the WebGPU provider.
 */
export function onnxSessionOptions(
  device: OnnxSessionDevice,
  model: OnnxModel,
): OnnxSessionOptions {
  if (device === 'cpu') return { executionProviders: ['cpu'] }
  return {
    executionProviders: [
      { name: 'webgpu', forceCpuNodeNames: [...model.cpuNodes] },
    ],
  }
}
