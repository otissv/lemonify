import {
  PROGRAM_LAYOUTS,
  RenderProgram,
} from '@/features/render-engine/programs'

/** One triangle that covers the whole target, from the vertex index alone, so no vertex buffer is needed. */
export const WEBGL2_VERTEX_SHADER = /* glsl */ `#version 300 es
void main() {
  vec2 corner = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
}
`

function fragment(program: RenderProgram, body: string): string {
  const layout = PROGRAM_LAYOUTS[program]
  const inputs = Array.from(
    { length: layout.inputs },
    (_, index) => `uniform highp sampler2D u_input${index};`,
  )
  const uniforms =
    layout.uniforms > 0 ? [`uniform float u_uniforms[${layout.uniforms}];`] : []
  return [
    '#version 300 es',
    'precision highp float;',
    ...inputs,
    ...uniforms,
    'out vec4 colour;',
    `void main() {${body}}`,
  ].join('\n')
}

/**
 * The GLSL of every program (decision 1: shaders are each engine's own).
 * Textures keep their top row at row 0, as uploaded; only Present flips,
 * because the canvas's framebuffer has its bottom row at 0.
 */
export const WEBGL2_FRAGMENT_SHADERS: Readonly<Record<RenderProgram, string>> =
  {
    [RenderProgram.Copy]: fragment(
      RenderProgram.Copy,
      'colour = texelFetch(u_input0, ivec2(gl_FragCoord.xy), 0);',
    ),
    [RenderProgram.Fill]: fragment(
      RenderProgram.Fill,
      'colour = vec4(u_uniforms[0], u_uniforms[1], u_uniforms[2], u_uniforms[3]);',
    ),
    [RenderProgram.Present]: fragment(
      RenderProgram.Present,
      `
  ivec2 size = textureSize(u_input0, 0);
  ivec2 at = ivec2(int(gl_FragCoord.x), size.y - 1 - int(gl_FragCoord.y));
  vec4 texel = texelFetch(u_input0, at, 0);
  colour = vec4(texel.rgb * texel.a, texel.a);
`,
    ),
  }
