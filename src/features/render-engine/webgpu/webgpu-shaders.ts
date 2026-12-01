import { RenderProgram } from '@/features/render-engine/programs'

/** One triangle that covers the whole target, so every pixel runs the fragment shader once. */
const FULL_TARGET_VERTEX = /* wgsl */ `
@vertex
fn vertexMain(@builtin(vertex_index) index: u32) -> @builtin(position) vec4f {
  let corners = array(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  return vec4f(corners[index], 0.0, 1.0);
}
`

const COPY = /* wgsl */ `
@group(0) @binding(0) var source: texture_2d<f32>;

@fragment
fn fragmentMain(@builtin(position) position: vec4f) -> @location(0) vec4f {
  return textureLoad(source, vec2i(position.xy), 0);
}
`

const FILL = /* wgsl */ `
@group(0) @binding(0) var<uniform> colour: vec4f;

@fragment
fn fragmentMain() -> @location(0) vec4f {
  return colour;
}
`

const PRESENT = /* wgsl */ `
@group(0) @binding(0) var source: texture_2d<f32>;

@fragment
fn fragmentMain(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let colour = textureLoad(source, vec2i(position.xy), 0);
  return vec4f(colour.rgb * colour.a, colour.a);
}
`

/** The WGSL of every program (decision 1: shaders are each engine's own). Inputs bind first, from 0, then the uniforms. */
export const WEBGPU_SHADERS: Readonly<Record<RenderProgram, string>> = {
  [RenderProgram.Copy]: FULL_TARGET_VERTEX + COPY,
  [RenderProgram.Fill]: FULL_TARGET_VERTEX + FILL,
  [RenderProgram.Present]: FULL_TARGET_VERTEX + PRESENT,
}
