/**
 * Switches WebGPU on in headless Chromium on the SwiftShader adapter
 * (decision 15). WebGPU alone draws, but presenting a WebGPU canvas loses the
 * device unless Vulkan and ANGLE run on SwiftShader too.
 */
export const CHROMIUM_WEBGPU_ARGS: ReadonlyArray<string> = [
  '--enable-unsafe-webgpu',
  '--enable-unsafe-swiftshader',
  '--enable-features=Vulkan',
  '--use-vulkan=swiftshader',
  '--use-angle=swiftshader',
  '--use-webgpu-adapter=swiftshader',
]

/** Starts Chromium with no GPU and no software rasteriser, so neither WebGPU nor WebGL 2 starts (decision 13). */
export const CHROMIUM_NO_GPU_ARGS: ReadonlyArray<string> = [
  '--disable-gpu',
  '--disable-software-rasterizer',
]
