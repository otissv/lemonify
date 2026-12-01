/**
 * The programs a pass can run. Each engine has its own shader for every one
 * (decision 1); what a program reads and takes is stated once, here.
 */
export const RenderProgram = {
  /** A picture as it is. */
  Copy: 'copy',
  /** One colour everywhere, from four uniforms: red, green, blue and alpha, each 0 to 1. */
  Fill: 'fill',
  /** A picture with its alpha premultiplied, as a canvas shows it. Only an engine's present uses it. */
  Present: 'present',
} as const

export type RenderProgram = (typeof RenderProgram)[keyof typeof RenderProgram]

export interface ProgramLayout {
  /** How many pictures it reads. */
  inputs: number
  /** How many numbers it takes. */
  uniforms: number
}

export const PROGRAM_LAYOUTS: Readonly<Record<RenderProgram, ProgramLayout>> = {
  [RenderProgram.Copy]: { inputs: 1, uniforms: 0 },
  [RenderProgram.Fill]: { inputs: 0, uniforms: 4 },
  [RenderProgram.Present]: { inputs: 1, uniforms: 0 },
}
