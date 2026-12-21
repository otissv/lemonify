import { describe, expect, it } from 'vitest'

import {
  BenchmarkTargetError,
  benchmarkTargets,
  drawsOnGpu,
} from './benchmark-targets.ts'

describe('benchmarkTargets', () => {
  it('runs Chromium on both engines and Firefox on WebGL 2 by default', () => {
    expect(
      benchmarkTargets(['chromium', 'firefox'], ['webgl2', 'webgpu']),
    ).toEqual([
      { browser: 'chromium', engine: 'webgl2' },
      { browser: 'chromium', engine: 'webgpu' },
      { browser: 'firefox', engine: 'webgl2' },
    ])
  })

  it('runs one browser or one engine alone', () => {
    expect(benchmarkTargets(['firefox'], ['webgl2', 'webgpu'])).toEqual([
      { browser: 'firefox', engine: 'webgl2' },
    ])
    expect(benchmarkTargets(['chromium', 'firefox'], ['webgpu'])).toEqual([
      { browser: 'chromium', engine: 'webgpu' },
    ])
  })

  it('refuses WebGPU in Firefox, which has none on Linux', () => {
    expect(() => benchmarkTargets(['firefox'], ['webgpu'])).toThrow(
      BenchmarkTargetError,
    )
    expect(() => benchmarkTargets(['firefox'], ['webgpu'])).toThrow(/Firefox/)
  })
})

describe('drawsOnGpu', () => {
  it('accepts a real GPU', () => {
    expect(
      drawsOnGpu(
        'ANGLE (Intel, Mesa Intel(R) UHD Graphics 770 (ADL-S GT1), OpenGL ES 3.2)',
      ),
    ).toBe(true)
    expect(drawsOnGpu('Mesa Intel(R) UHD Graphics 770 (ADL-S GT1)')).toBe(true)
  })

  it('refuses software rendering and a hidden renderer name', () => {
    expect(
      drawsOnGpu(
        'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)',
      ),
    ).toBe(false)
    expect(drawsOnGpu('llvmpipe (LLVM 19.1.7, 256 bits)')).toBe(false)
    expect(drawsOnGpu('Software Rasterizer')).toBe(false)
    expect(drawsOnGpu('Intel(R) HD Graphics 400, or similar')).toBe(false)
    expect(drawsOnGpu('none')).toBe(false)
  })
})
