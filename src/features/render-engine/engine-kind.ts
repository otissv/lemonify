/** The browser engines, in the order the editor tries them (decision 1). */
export const RenderEngineKind = {
  WebGpu: 'webgpu',
  WebGl2: 'webgl2',
} as const

export type RenderEngineKind =
  (typeof RenderEngineKind)[keyof typeof RenderEngineKind]

/** What draws the canvas's pictures in this tab. */
export const EngineStatus = {
  /** Trying the engines, or making a lost one again. */
  Starting: 'starting',
  ...RenderEngineKind,
  /** Neither engine started, so the canvas shows the server's previews (decision 13). */
  Server: 'server',
} as const

export type EngineStatus = (typeof EngineStatus)[keyof typeof EngineStatus]
