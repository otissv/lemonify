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

/**
 * Starts Chromium with no GPU but WebGL 2 on SwiftShader, so only the WebGL 2
 * engine starts, whatever GPU the machine has (decision 15). Chromium has no
 * switch that turns WebGPU off on its own, and on a machine with a GPU it
 * starts WebGPU unasked.
 */
export const CHROMIUM_WEBGL2_ONLY_ARGS: ReadonlyArray<string> = [
  '--disable-gpu',
  '--enable-unsafe-swiftshader',
]

/** Starts Chromium with no GPU and no software rasteriser, so neither WebGPU nor WebGL 2 starts (decision 13). */
export const CHROMIUM_NO_GPU_ARGS: ReadonlyArray<string> = [
  '--disable-gpu',
  '--disable-software-rasterizer',
]
