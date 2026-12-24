import {
  PROGRAM_LAYOUTS,
  RenderProgram,
} from '@/features/render-engine/programs'
import {
  COLOUR,
  CONVOLVE,
  FIXED_CONVOLVE,
  LIGHTNESS,
  LIGHTNESS_BLUR,
  LUT,
  MOVE,
  RECIPE_BLEND,
  RECIPE_CLOSE,
  RECIPE_COLOUR,
  RECIPE_LUT,
  SHARPEN,
  SRGB8,
} from '@/features/render-engine/webgpu/webgpu-step-shaders'

/** One triangle that covers the whole target, so every pixel runs the fragment shader once. */
const FULL_TARGET_VERTEX = /* wgsl */ `
@vertex
fn vertexMain(@builtin(vertex_index) index: u32) -> @builtin(position) vec4f {
  let corners = array(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  return vec4f(corners[index], 0.0, 1.0);
}
`

/** The bindings of a program: its inputs from 0, then its uniforms as vec4s, read one number at a time by param. */
function bindings(program: RenderProgram): string {
  const layout = PROGRAM_LAYOUTS[program]
  const lines: string[] = []
  for (let index = 0; index < layout.inputs; index += 1) {
    lines.push(
      `@group(0) @binding(${index}) var input${index}: texture_2d<f32>;`,
    )
  }
  if (layout.uniforms > 0) {
    const vectors = Math.ceil(layout.uniforms / 4)
    lines.push(
      `@group(0) @binding(${layout.inputs}) var<uniform> uniforms: array<vec4f, ${vectors}>;`,
      'fn param(index: u32) -> f32 { return uniforms[index / 4u][index % 4u]; }',
    )
  }
  return lines.join('\n')
}

/** Moving between straight colour and colour premultiplied by alpha, as a ColourEncoding uniform says each side holds it. */
const ENCODING = /* wgsl */ `
fn premultiply(colour: vec4f) -> vec4f {
  return vec4f(colour.rgb * colour.a, colour.a);
}

/** Half an 8-bit level: an alpha below it is written as 0, and libvips gives no colour to a pixel it writes see-through. */
const HALF_LEVEL = 0.5 / 255.0;

fn unpremultiply(colour: vec4f) -> vec4f {
  if (colour.a < HALF_LEVEL) { return vec4f(0.0); }
  return clamp(vec4f(colour.rgb / colour.a, colour.a), vec4f(0.0), vec4f(1.0));
}

/** Straight colour premultiplied as Sharp premultiplies before a resize: in whole 8-bit levels, cast down to a whole level, as libvips casts it back to 8 bits. */
fn premultiplyLevels(colour: vec4f) -> vec4f {
  let levels = vec4i(floor(colour * 255.0 + vec4f(0.5)));
  return vec4f(vec3f(levels.rgb * levels.a / 255), f32(levels.a)) / 255.0;
}

fn decode(colour: vec4f, premultiplied: f32) -> vec4f {
  if (premultiplied > 0.5) { return colour; }
  return premultiplyLevels(colour);
}

/** Whole numbers below 2^64 as two 32-bit halves, high then low, so a product of two floats can be compared exactly. */
fn wideFrom(value: u32) -> vec2u { return vec2u(0u, value); }

fn wideAdd(a: vec2u, b: vec2u) -> vec2u {
  let low = a.y + b.y;
  return vec2u(a.x + b.x + select(0u, 1u, low < a.y), low);
}

fn wideShift(a: vec2u, by: u32) -> vec2u {
  if (by == 0u) { return a; }
  if (by >= 32u) { return vec2u(a.y << (by - 32u), 0u); }
  return vec2u((a.x << by) | (a.y >> (32u - by)), a.y << by);
}

/** The product of two whole numbers below 2^24. */
fn wideProduct(a: u32, b: u32) -> vec2u {
  let aHigh = a >> 12u;
  let aLow = a & 0xfffu;
  let bHigh = b >> 12u;
  let bLow = b & 0xfffu;
  let middle = wideShift(wideFrom(aHigh * bLow + aLow * bHigh), 12u);
  return wideAdd(wideAdd(wideShift(wideFrom(aHigh * bHigh), 24u), middle), wideFrom(aLow * bLow));
}

fn wideLess(a: vec2u, b: vec2u) -> bool { return a.x < b.x || (a.x == b.x && a.y < b.y); }

fn wideDistance(a: vec2u, b: vec2u) -> vec2u {
  var big = a;
  var small = b;
  if (wideLess(a, b)) {
    big = b;
    small = a;
  }
  return vec2u(big.x - small.x - select(0u, 1u, big.y < small.y), big.y - small.y);
}

fn significand(bits: u32) -> u32 { return (bits & 0x7fffffu) | 0x800000u; }
fn binaryScale(bits: u32) -> i32 { return i32((bits >> 23u) & 0xffu) - 150; }

/**
 * A quotient as a 32-bit float rounded to nearest, ties to even, as IEEE
 * division and libvips give it: a GPU's division may be a little out, so the
 * floats either side of its answer are tried, each times the denominator
 * compared exactly with the numerator. Both must be normal floats.
 */
fn exactQuotient(numerator: f32, denominator: f32) -> f32 {
  if (numerator == 0.0) { return 0.0; }
  let n = bitcast<u32>(abs(numerator));
  let d = bitcast<u32>(abs(denominator));
  let guess = bitcast<u32>(abs(numerator) / abs(denominator));
  let base = min(binaryScale(guess - 3u) + binaryScale(d), binaryScale(n));
  let goal = wideShift(wideFrom(significand(n)), u32(binaryScale(n) - base));
  var best = guess;
  var least = vec2u(0xffffffffu);
  for (var offset = 0u; offset < 7u; offset++) {
    let candidate = guess + offset - 3u;
    let product = wideShift(wideProduct(significand(candidate), significand(d)), u32(binaryScale(candidate) + binaryScale(d) - base));
    let error = wideDistance(product, goal);
    let tie = all(error == least) && (candidate & 1u) == 0u;
    if (wideLess(error, least) || tie) {
      least = error;
      best = candidate;
    }
  }
  return sign(numerator) * sign(denominator) * bitcast<f32>(best);
}

fn exactQuotient4(numerator: vec4f, denominator: f32) -> vec4f {
  return vec4f(
    exactQuotient(numerator.x, denominator),
    exactQuotient(numerator.y, denominator),
    exactQuotient(numerator.z, denominator),
    exactQuotient(numerator.w, denominator),
  );
}

/** 255 over alpha as libvips works it out to unpremultiply: a 32-bit float rounded to nearest. */
fn unpremultiplyFactor(alpha: f32) -> f32 { return exactQuotient(255.0, alpha); }

/**
 * Premultiplied colour made straight as libvips makes it: in whole 8-bit
 * levels, as libvips holds it, each colour level times its 32-bit float of
 * 255 over alpha's, cast down to a whole level; no colour where alpha is 0.
 */
fn unpremultiplyLevels(colour: vec4f) -> vec4f {
  let levels = floor(colour * 255.0 + vec4f(0.5));
  if (levels.a <= 0.0) { return vec4f(0.0); }
  let straight = min(floor(levels.rgb * unpremultiplyFactor(levels.a)), vec3f(255.0));
  return vec4f(straight, levels.a) / 255.0;
}

fn encode(colour: vec4f, premultiplied: f32) -> vec4f {
  if (premultiplied > 0.5) { return colour; }
  return unpremultiplyLevels(colour);
}
`

const COPY = /* wgsl */ `
@fragment
fn fragmentMain(@builtin(position) position: vec4f) -> @location(0) vec4f {
  return textureLoad(input0, vec2i(position.xy), 0);
}
`

const FILL = /* wgsl */ `
@fragment
fn fragmentMain() -> @location(0) vec4f {
  return vec4f(param(0u), param(1u), param(2u), param(3u));
}
`

const PRESENT = /* wgsl */ `
@fragment
fn fragmentMain(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let corner = vec2i(i32(param(0u)), i32(param(1u)));
  let colour = textureLoad(input0, vec2i(position.xy) - corner, 0);
  return vec4f(colour.rgb * colour.a, colour.a);
}
`

const CONVERT = /* wgsl */ `
@fragment
fn fragmentMain(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let colour = decode(textureLoad(input0, vec2i(position.xy), 0), param(0u));
  return encode(colour, param(1u));
}
`

/** The window of a one-sided program: where its output starts in the output picture, where its input texture starts in the input picture, and the input picture's length. */
const WINDOW = /* wgsl */ `
fn outputStart() -> i32 { return i32(round(param(4u))); }
fn inputStart() -> i32 { return i32(round(param(5u))); }
fn inputLength() -> i32 { return i32(round(param(6u))); }

/** The input picture's pixel at index along one side, the other coordinate fixed, repeating the picture's edge past either end. */
fn along(here: vec2i, index: i32, down: bool, premultiplied: f32) -> vec4f {
  let inside = clamp(index, 0, inputLength() - 1) - inputStart();
  var at = here;
  if (down) { at.y = inside; } else { at.x = inside; }
  return decode(textureLoad(input0, at, 0), premultiplied);
}
`

const RESAMPLE = /* wgsl */ `
/** A number the lanczos mask keeps in two bytes, high then low, offset by 32768. */
fn maskNumber(pair: vec2f) -> f32 {
  let bytes = floor(pair * 255.0 + vec2f(0.5));
  return bytes.x * 256.0 + bytes.y - 32768.0;
}

/**
 * One output pixel of a lanczos3 shrink as libvips' reduce makes it for an
 * 8-bit picture: the whole-number weights of its column of the mask
 * (lanczosMask) over whole levels, the sum rounded back to a whole level.
 */
fn reduced(here: vec2i, column: i32, down: bool, premultiplied: f32) -> vec4f {
  let head = textureLoad(input1, vec2i(column, 0), 0);
  let first = inputStart() + i32(maskNumber(head.rg));
  let count = i32(maskNumber(head.ba));
  var sum = vec4f(0.0);
  for (var tap = 0; tap < count; tap++) {
    let pair = textureLoad(input1, vec2i(column, 1 + tap / 2), 0);
    var weight = maskNumber(pair.rg);
    if (tap % 2 == 1) { weight = maskNumber(pair.ba); }
    sum += weight * floor(along(here, first + tap, down, premultiplied) * 255.0 + vec4f(0.5));
  }
  return clamp(floor((sum + vec4f(2048.0)) / 4096.0), vec4f(0.0), vec4f(255.0)) / 255.0;
}

@fragment
fn fragmentMain(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let here = vec2i(position.xy);
  let down = param(0u) > 0.5;
  var column = here.x;
  if (down) { column = here.y; }
  return encode(reduced(here, column, down, param(2u)), param(3u));
}
`

const ENLARGE = /* wgsl */ `
fn catmullRom(value: f32) -> f32 {
  let x = abs(value);
  if (x < 1.0) { return 1.5 * x * x * x - 2.5 * x * x + 1.0; }
  if (x < 2.0) { return -0.5 * x * x * x + 2.5 * x * x - 4.0 * x + 2.0; }
  return 0.0;
}

/** A sample point as libvips' affine takes it: to the 1/128 of a pixel, cut toward zero, then rounded to the 1/64 above the pixel it lies in. */
fn quantised(place: f32) -> f32 {
  let corner = floor(place);
  let fine = trunc(place * 128.0) - corner * 128.0;
  return corner + floor((fine + 1.0) / 2.0) / 64.0;
}

/** The four Catmull-Rom weights about a sample point, cut down to whole numbers out of 4096. */
fn weights(part: f32) -> vec4f {
  return trunc(vec4f(catmullRom(1.0 + part), catmullRom(part), catmullRom(1.0 - part), catmullRom(2.0 - part)) * 4096.0);
}

/** The input picture's pixel in whole premultiplied levels, its edge repeated past it. */
fn level(at: vec2i) -> vec4f {
  let size = vec2i(i32(round(param(8u))), i32(round(param(9u))));
  let inside = clamp(at, vec2i(0), size - vec2i(1)) - vec2i(i32(round(param(6u))), i32(round(param(7u))));
  return floor(decode(textureLoad(input0, inside, 0), param(2u)) * 255.0 + vec4f(0.5));
}

@fragment
fn fragmentMain(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let output = vec2f(vec2i(position.xy) + vec2i(i32(round(param(4u))), i32(round(param(5u)))));
  let sampled = vec2f(quantised(output.x * param(0u) - 0.5), quantised(output.y * param(1u) - 0.5));
  let corner = floor(sampled);
  let across = weights(sampled.x - corner.x);
  let down = weights(sampled.y - corner.y);
  let first = vec2i(corner) - vec2i(1);
  var sum = vec4f(0.0);
  for (var row = 0; row < 4; row++) {
    var line = vec4f(0.0);
    for (var column = 0; column < 4; column++) {
      line += across[column] * level(first + vec2i(column, row));
    }
    sum += down[row] * floor((line + vec4f(2048.0)) / 4096.0);
  }
  let levels = clamp(floor((sum + vec4f(2048.0)) / 4096.0), vec4f(0.0), vec4f(255.0));
  return encode(levels / 255.0, param(3u));
}
`

const BOX_SHRINK = /* wgsl */ `
@fragment
fn fragmentMain(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let here = vec2i(position.xy);
  let down = param(0u) > 0.5;
  let factor = i32(param(1u) + 0.5);
  let premultiplied = param(2u);
  var first = (here.x + outputStart()) * factor;
  if (down) { first = (here.y + outputStart()) * factor; }
  var sum = vec4i(0);
  for (var offset = 0; offset < factor; offset++) {
    sum += vec4i(floor(along(here, first + offset, down, premultiplied) * 255.0 + vec4f(0.5)));
  }
  let amended = vec4u(sum + vec4i(factor / 2));
  // libvips averages whole levels, a half rounded up, by multiplying with 2^24 over the factor cut to a whole number, which takes some exact averages one level low.
  let average = (amended * vec4u(16777216u / u32(factor))) >> vec4u(24u);
  return encode(vec4f(average) / 255.0, param(3u));
}
`

const ROTATE = /* wgsl */ `
/** Below a hundredth of a level of alpha, libvips' affine gives a pixel no colour. */
const LEAST_ALPHA = 0.01 / 255.0;

/** Colour made straight as libvips' affine makes it: divided by alpha unless alpha is next to none, then each channel cast down to a whole level, so a pixel it writes see-through may keep a colour. */
fn straightened(colour: vec4f) -> vec4f {
  if (colour.a < LEAST_ALPHA) { return vec4f(0.0); }
  let straight = clamp(vec4f(colour.rgb / colour.a, colour.a), vec4f(0.0), vec4f(1.0));
  return floor(straight * 255.0 + vec4f(0.001)) / 255.0;
}

fn background() -> vec4f {
  return vec4f(param(9u), param(10u), param(11u), param(12u));
}

/** Whether a pixel of the input picture lies past its edges. */
fn outside(at: vec2i) -> bool {
  let size = vec2i(i32(round(param(7u))), i32(round(param(8u))));
  return at.x < 0 || at.y < 0 || at.x >= size.x || at.y >= size.y;
}

/**
 * The background where the picture reaches nowhere near, as libvips writes
 * it: as it is, into colour it takes as premultiplied, so a see-through
 * background comes out divided by its alpha, cast down to whole levels.
 */
fn unreached() -> vec4f {
  let levels = floor(background() * 255.0 + vec4f(0.5));
  if (levels.a <= 0.0) { return vec4f(0.0); }
  return vec4f(min(floor(levels.rgb * 255.0 / levels.a + vec3f(0.001)), vec3f(255.0)), levels.a) / 255.0;
}

/** The input picture's pixel, the background premultiplied past its edges, as libvips blends them, read from the region of it the texture holds. */
fn texel(at: vec2i) -> vec4f {
  if (outside(at)) { return premultiply(background()); }
  let start = vec2i(i32(round(param(5u))), i32(round(param(6u))));
  return premultiply(textureLoad(input0, at - start, 0));
}

@fragment
fn fragmentMain(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let here = vec2i(position.xy);
  let cosine = param(0u);
  let sine = param(1u);
  let turned = vec2f(param(2u) + f32(here.x), param(3u) + f32(here.y));
  let sampled = vec2f(cosine * turned.x + sine * turned.y, -sine * turned.x + cosine * turned.y);
  let corner = floor(sampled);
  let part = sampled - corner;
  let at = vec2i(corner);
  let nowhere = outside(at) && outside(at + vec2i(1, 0)) && outside(at + vec2i(0, 1)) && outside(at + vec2i(1, 1));
  if (nowhere) { return unreached(); }
  let top = mix(texel(at), texel(at + vec2i(1, 0)), part.x);
  let bottom = mix(texel(at + vec2i(0, 1)), texel(at + vec2i(1, 1)), part.x);
  let colour = straightened(mix(top, bottom, part.y));
  // A picture a resize left premultiplied in the same Sharp pipeline is
  // premultiplied again by libvips' rotate, which takes it as straight, and
  // so its colour is divided by alpha twice.
  if (param(4u) > 0.5) { return unpremultiply(colour); }
  return colour;
}
`

/** One channel of each blend mode, by its place in LAYER_BLENDS, source over below. */
const BLEND_CHANNEL = /* wgsl */ `
fn blendChannel(mode: i32, s: f32, b: f32) -> f32 {
  switch mode {
    case 1: { return s * b; }
    case 2: { return s + b - s * b; }
    case 3: { if (b <= 0.5) { return 2.0 * s * b; } return 1.0 - 2.0 * (1.0 - s) * (1.0 - b); }
    case 4: { return min(s, b); }
    case 5: { return max(s, b); }
    // Colour dodge and burn as libvips does them, by the source first: a full source dodges to full and an empty one burns to nothing, whatever is below.
    case 6: {
      if (s < 1.0) { return min(1.0, b / (1.0 - s)); }
      return 1.0;
    }
    case 7: {
      if (s > 0.0) { return 1.0 - min(1.0, (1.0 - b) / s); }
      return 0.0;
    }
    case 8: { if (s <= 0.5) { return 2.0 * s * b; } return 1.0 - 2.0 * (1.0 - s) * (1.0 - b); }
    case 9: {
      if (s <= 0.5) { return b - (1.0 - 2.0 * s) * b * (1.0 - b); }
      var d = sqrt(b);
      if (b <= 0.25) { d = ((16.0 * b - 12.0) * b + 4.0) * b; }
      return b + (2.0 * s - 1.0) * (d - b);
    }
    case 10: { return abs(s - b); }
    case 11: { return s + b - 2.0 * s * b; }
    default: { return s; }
  }
}
`

const COMPOSITE = /* wgsl */ `
/** Rounds down to a whole 8-bit level, as libvips casts its float result. */
fn level(value: f32) -> f32 {
  return clamp(floor(value * 255.0 + 0.001) / 255.0, 0.0, 1.0);
}

@fragment
fn fragmentMain(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let here = vec2i(position.xy);
  let base = textureLoad(input0, here, 0);
  let at = here - vec2i(i32(round(param(0u))), i32(round(param(1u))));
  let size = vec2i(textureDimensions(input1));
  if (at.x < 0 || at.y < 0 || at.x >= size.x || at.y >= size.y) { return base; }
  let layer = textureLoad(input1, at, 0);
  let alpha = floor(layer.a * 255.0 * param(2u) + 0.5) / 255.0;
  let mode = i32(round(param(3u)));
  let source = layer.rgb * alpha;
  let below = base.rgb * base.a;
  let result = alpha + base.a * (1.0 - alpha);
  var colour = source + (1.0 - alpha) * below;
  if (mode != 0) {
    let blended = vec3f(
      blendChannel(mode, source.r, below.r),
      blendChannel(mode, source.g, below.g),
      blendChannel(mode, source.b, below.b),
    );
    colour = (1.0 - base.a) * source + (1.0 - alpha) * below + alpha * base.a * blended;
  }
  if (result <= 0.0) { return vec4f(0.0); }
  let straightColour = colour / result;
  return vec4f(level(straightColour.r), level(straightColour.g), level(straightColour.b), level(result));
}
`

/** Rounds to the nearest whole 8-bit level, as cairo and pixman keep each step. */
const STROKE_LEVELS = /* wgsl */ `
fn nearestLevel(value: f32) -> f32 {
  return clamp(floor(value * 255.0 + 0.5), 0.0, 255.0) / 255.0;
}

fn nearestLevels(value: vec3f) -> vec3f {
  return clamp(floor(value * 255.0 + vec3f(0.5)), vec3f(0.0), vec3f(255.0)) / 255.0;
}

/** Rounds down to a whole 8-bit level, as libvips casts its float result. */
fn lowerLevel(value: f32) -> f32 {
  return clamp(floor(value * 255.0 + 0.001) / 255.0, 0.0, 1.0);
}
`

/** One quad per dab, over the dab and a pixel and more around it, carrying the dab to the fragments. */
const DAB_VERTEX = /* wgsl */ `
struct DabVertex {
  @builtin(position) position: vec4f,
  @location(0) @interpolate(flat) dab: vec4f,
}

@vertex
fn vertexMain(@builtin(vertex_index) index: u32, @location(0) dab: vec4f) -> DabVertex {
  let corners = array(
    vec2f(0.0, 0.0), vec2f(1.0, 0.0), vec2f(0.0, 1.0),
    vec2f(0.0, 1.0), vec2f(1.0, 0.0), vec2f(1.0, 1.0),
  );
  let size = vec2f(param(0u), param(1u));
  let at = dab.xy + (corners[index] * 2.0 - 1.0) * (dab.zw + vec2f(2.0));
  var out: DabVertex;
  out.position = vec4f(at.x / size.x * 2.0 - 1.0, 1.0 - at.y / size.y * 2.0, 0.0, 1.0);
  out.dab = dab;
  return out;
}
`

const DAB = /* wgsl */ `
/** Rows and columns of samples taken in a pixel an edge crosses, close to cairo's rasteriser, which takes 15 rows of 256 steps. */
const GRID = 16;

/** Rows cairo's rasteriser samples in each pixel; across a row it measures how much is covered exactly. */
const ROWS = 15;
/** Cairo's default tolerance, in pixels, to which it flattens curves into straight edges. */
const TOLERANCE_SQUARED = 0.01;
/** The control points of a quarter of librsvg's circle, as a share of the radius. */
const ARC = 0.5522847498;
/** How many times cairo may halve a quarter here; a dab whose quarters need more is drawn as the ellipse itself. */
const MOST_HALVINGS = 4u;
/** The most straight edges a flattened circle has here: four quarters, each halved at most \`MOST_HALVINGS\` times. */
const MOST_EDGES = 64u;
/** Past this radius a dab's edges are close enough to its ellipse that the ellipse is measured instead. */
const FLAT_RADIUS = 4.0;

/** The blossom of a quarter's cubic: with equal arguments, its control points over a part of it. */
fn blossom(quarter: u32, u: f32, v: f32, w: f32, radii: vec2f) -> vec2f {
  var points = array(vec2f(1.0, 0.0), vec2f(1.0, ARC), vec2f(ARC, 1.0), vec2f(0.0, 1.0));
  for (var index = 0u; index < 4u; index++) {
    let unit = points[index];
    var turned = unit;
    switch quarter {
      case 1u: { turned = vec2f(-unit.y, unit.x); }
      case 2u: { turned = vec2f(-unit.x, -unit.y); }
      case 3u: { turned = vec2f(unit.y, -unit.x); }
      default: {}
    }
    points[index] = turned * radii;
  }
  let a = mix(points[0], points[1], u);
  let b = mix(points[1], points[2], u);
  let c = mix(points[2], points[3], u);
  let d = mix(a, b, v);
  let e = mix(b, c, v);
  return mix(d, e, w);
}

/** How far the part of a quarter from \`start\` to \`end\` strays from the straight edge between its ends, squared, as cairo measures it. */
fn strayingSquared(quarter: u32, start: f32, end: f32, radii: vec2f) -> f32 {
  let a = blossom(quarter, start, start, start, radii);
  var b = blossom(quarter, start, start, end, radii) - a;
  var c = blossom(quarter, start, end, end, radii) - a;
  let d = blossom(quarter, end, end, end, radii) - a;
  let v = dot(d, d);
  if (v > 0.0) {
    let ub = dot(b, d);
    if (ub >= v) { b -= d; } else if (ub > 0.0) { b -= ub / v * d; }
    let uc = dot(c, d);
    if (uc >= v) { c -= d; } else if (uc > 0.0) { c -= uc / v * d; }
  }
  return max(dot(b, b), dot(c, c));
}

/** How much of a row, at \`y\` from the dab's middle, across the pixel from \`left\`, the flattened circle covers, given its corners. */
fn rowCover(corners: ptr<function, array<vec2f, 64>>, count: u32, y: f32, left: f32) -> f32 {
  var lowest = 1.0e9;
  var highest = -1.0e9;
  for (var index = 0u; index < count; index++) {
    let a = (*corners)[index];
    let b = (*corners)[(index + 1u) % count];
    if ((a.y <= y && b.y > y) || (b.y <= y && a.y > y)) {
      let x = a.x + (y - a.y) / (b.y - a.y) * (b.x - a.x);
      lowest = min(lowest, x);
      highest = max(highest, x);
    }
  }
  if (highest < lowest) { return 0.0; }
  return clamp(min(highest, left + 1.0) - max(lowest, left), 0.0, 1.0);
}

/** The corners of a small dab's circle as cairo flattens it, from its middle; how many, or 0 when it needs more than this draws. */
fn flatCorners(corners: ptr<function, array<vec2f, 64>>, radii: vec2f) -> u32 {
  var count = 0u;
  for (var quarter = 0u; quarter < 4u; quarter++) {
    var start = 0.0;
    while (start < 1.0) {
      var end = 1.0;
      var halvings = 0u;
      while (strayingSquared(quarter, start, end, radii) >= TOLERANCE_SQUARED) {
        if (halvings == MOST_HALVINGS) { return 0u; }
        end = start + (end - start) * 0.5;
        halvings++;
      }
      if (count == MOST_EDGES) { return 0u; }
      (*corners)[count] = blossom(quarter, start, start, start, radii);
      count++;
      start = end;
    }
  }
  return count;
}

/** How much of the pixel around \`here\` the dab covers, as cairo's rasteriser covers librsvg's circle: in rows, exactly across each, a small circle flattened into straight edges as cairo flattens it. */
fn ellipseCover(here: vec2f, dab: vec4f) -> f32 {
  let spread = length((here - dab.xy) / dab.zw);
  let shortest = min(dab.z, dab.w);
  if ((spread - 1.0) * shortest > 1.0) { return 0.0; }
  if ((1.0 - spread) * shortest > 1.0) { return 1.0; }
  let left = here.x - 0.5 - dab.x;
  var corners: array<vec2f, 64>;
  var count = 0u;
  if (max(dab.z, dab.w) < FLAT_RADIUS) { count = flatCorners(&corners, dab.zw); }
  var covered = 0.0;
  for (var row = 0; row < ROWS; row++) {
    let y = here.y - 0.5 + (f32(row) + 0.5) / f32(ROWS) - dab.y;
    if (count > 0u) {
      covered += rowCover(&corners, count, y, left);
      continue;
    }
    let across = y / dab.w;
    if (abs(across) >= 1.0) { continue; }
    let reach = dab.z * sqrt(1.0 - across * across);
    covered += clamp(min(reach, left + 1.0) - max(-reach, left), 0.0, 1.0);
  }
  return covered / f32(ROWS);
}

fn clipCorner(index: u32) -> vec2f {
  let at = 7u + (index % 4u) * 2u;
  return vec2f(param(at), param(at + 1u));
}

/** Whether a point is inside the clip by the non-zero rule, as SVG fills a clip path. */
fn insideClip(point: vec2f) -> bool {
  var winding = 0;
  for (var index = 0u; index < 4u; index++) {
    let a = clipCorner(index);
    let b = clipCorner(index + 1u);
    let side = (b.x - a.x) * (point.y - a.y) - (point.x - a.x) * (b.y - a.y);
    if (a.y <= point.y) {
      if (b.y > point.y && side > 0.0) { winding++; }
    } else if (b.y <= point.y && side < 0.0) {
      winding--;
    }
  }
  return winding != 0;
}

fn edgeDistance(point: vec2f, a: vec2f, b: vec2f) -> f32 {
  let edge = b - a;
  let lengthSquared = dot(edge, edge);
  if (lengthSquared <= 0.0) { return distance(point, a); }
  let along = clamp(dot(point - a, edge) / lengthSquared, 0.0, 1.0);
  return distance(point, a + edge * along);
}

/** How much of the pixel around \`here\` is inside the clip. */
fn clipCover(here: vec2f) -> f32 {
  var nearest = 1.0e9;
  for (var index = 0u; index < 4u; index++) {
    nearest = min(nearest, edgeDistance(here, clipCorner(index), clipCorner(index + 1u)));
  }
  if (nearest > 1.0) { return select(0.0, 1.0, insideClip(here)); }
  var inside = 0;
  for (var row = 0; row < GRID; row++) {
    for (var column = 0; column < GRID; column++) {
      let sample = here - vec2f(0.5) + (vec2f(f32(column), f32(row)) + 0.5) / f32(GRID);
      if (insideClip(sample)) { inside++; }
    }
  }
  return f32(inside) / f32(GRID * GRID);
}

/** The brush's opacity at a distance from the dab's middle, as a share of its radius: a radial gradient from the hardness to the edge, sampled at the pixel's middle; a hard brush is a solid fill. */
fn brushFalloff(spread: f32, hardness: f32) -> f32 {
  if (hardness >= 1.0 || spread <= hardness) { return 1.0; }
  if (spread >= 1.0) { return 0.0; }
  return 1.0 - (spread - hardness) / (1.0 - hardness);
}

@fragment
fn fragmentMain(input: DabVertex) -> @location(0) vec4f {
  let here = input.position.xy;
  let dab = input.dab;
  let cover = ellipseCover(here, dab) * clipCover(here);
  if (cover <= 0.0) { discard; }
  let falloff = brushFalloff(length((here - dab.xy) / dab.zw), param(5u));
  let source = nearestLevel(param(6u) * falloff);
  let alpha = nearestLevel(source * nearestLevel(cover));
  let colour = vec3f(param(2u), param(3u), param(4u));
  return vec4f(nearestLevels(colour * alpha), alpha);
}
`

const STROKE_OPEN = /* wgsl */ `
@fragment
fn fragmentMain(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let colour = textureLoad(input0, vec2i(position.xy), 0);
  return vec4f(colour.rgb * colour.a, colour.a);
}
`

const LAY_STROKE = /* wgsl */ `
@fragment
fn fragmentMain(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let here = vec2i(position.xy);
  let picture = textureLoad(input0, here, 0);
  let dabs = textureLoad(input1, here, 0);
  let faded = vec4f(nearestLevels(dabs.rgb * nearestLevel(param(0u))), nearestLevel(dabs.a * nearestLevel(param(0u))));
  if (faded.a <= 0.0) { return picture; }
  let straight = min(floor(faded.rgb / faded.a * 255.0 + vec3f(0.001)), vec3f(255.0)) / 255.0;
  let source = vec4f(straight * faded.a, faded.a);
  if (param(1u) > 0.5) { return picture * (1.0 - source.a); }
  return source + picture * (1.0 - source.a);
}
`

const STROKE_CLOSE = /* wgsl */ `
@fragment
fn fragmentMain(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let colour = textureLoad(input0, vec2i(position.xy), 0);
  if (colour.a <= 0.0) { return vec4f(0.0); }
  let straight = colour.rgb / colour.a;
  return vec4f(lowerLevel(straight.r), lowerLevel(straight.g), lowerLevel(straight.b), lowerLevel(colour.a));
}
`

/** The part of the picture that is the painting, from four uniforms starting at \`first\`; off it, a smudge reads nothing and changes nothing. */
const SMUDGE_HELPERS = /* wgsl */ `
fn onPainting(at: vec2i, first: u32) -> bool {
  let left = i32(round(param(first)));
  let top = i32(round(param(first + 1u)));
  let right = i32(round(param(first + 2u)));
  let bottom = i32(round(param(first + 3u)));
  let size = vec2i(textureDimensions(input1));
  return at.x >= max(left, 0) && at.y >= max(top, 0) && at.x < min(right, size.x) && at.y < min(bottom, size.y);
}

/** The picture's pixel in 0 to 255, as the server's smudge reads its bytes. */
fn bytesAt(at: vec2i) -> vec4f {
  return floor(textureLoad(input1, at, 0) * 255.0 + vec4f(0.5));
}
`

const SMUDGE_PICK_UP = /* wgsl */ `
fn onPainting(at: vec2i) -> bool {
  let size = vec2i(textureDimensions(input0));
  return at.x >= max(i32(round(param(4u))), 0) && at.y >= max(i32(round(param(5u))), 0)
    && at.x < min(i32(round(param(6u))), size.x) && at.y < min(i32(round(param(7u))), size.y);
}

@fragment
fn fragmentMain(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let reach = vec2i(i32(round(param(2u))), i32(round(param(3u))));
  let at = vec2i(i32(round(param(0u))), i32(round(param(1u)))) + vec2i(position.xy) - reach;
  if (!onPainting(at)) { return vec4f(0.0); }
  let bytes = floor(textureLoad(input0, at, 0) * 255.0 + vec4f(0.5));
  let share = bytes.a / 255.0;
  return vec4f(bytes.rgb * share, bytes.a);
}
`

/** One dab of a smudge at a pixel, as \`smudge.ts\` works it out: whether it acts there, what the brush holds after it, and how much it lays down. */
const SMUDGE_DAB = /* wgsl */ `
struct SmudgeStep {
  acts: bool,
  held: vec4f,
  landed: vec4f,
  weight: f32,
}

fn dabCentre() -> vec2i { return vec2i(i32(round(param(0u))), i32(round(param(1u)))); }
fn reach() -> vec2i { return vec2i(i32(round(param(4u))), i32(round(param(5u)))); }

fn smudgeClipCorner(index: u32) -> vec2f {
  let at = 8u + (index % 4u) * 2u;
  return vec2f(param(at), param(at + 1u));
}

/** Whether a point is inside the clip by counting the edges a ray from it crosses, as the server's smudge tests it. */
fn insideSmudgeClip(point: vec2f) -> bool {
  var crossings = false;
  for (var index = 0u; index < 4u; index++) {
    let a = smudgeClipCorner(index);
    let b = smudgeClipCorner(index + 3u);
    if ((a.y > point.y) != (b.y > point.y) && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) {
      crossings = !crossings;
    }
  }
  return crossings;
}

fn smudgeFalloff(squared: f32, hard: f32) -> f32 {
  if (squared >= 1.0) { return 0.0; }
  if (squared <= hard * hard) { return 1.0; }
  return (1.0 - sqrt(squared)) / (1.0 - hard);
}

fn smudgeStep(offset: vec2i, carried: vec4f) -> SmudgeStep {
  var dabStep: SmudgeStep;
  dabStep.acts = false;
  let radii = vec2f(param(2u), param(3u));
  let near = min(reach(), vec2i(ceil(radii)));
  if (abs(offset.x) > near.x || abs(offset.y) > near.y) { return dabStep; }
  let at = dabCentre() + offset;
  if (!onPainting(at, 16u)) { return dabStep; }
  let across = f32(offset.y) / radii.y;
  let acrossSquared = across * across;
  if (acrossSquared >= 1.0) { return dabStep; }
  let along = f32(offset.x) / radii.x;
  let weight = smudgeFalloff(along * along + acrossSquared, param(7u));
  if (weight <= 0.0) { return dabStep; }
  if (!insideSmudgeClip(vec2f(at) + vec2f(0.5))) { return dabStep; }
  let bytes = bytesAt(at);
  let landed = vec4f(bytes.rgb * (bytes.a / 255.0), bytes.a);
  let keep = param(6u);
  dabStep.acts = true;
  dabStep.held = carried * keep + landed * (1.0 - keep);
  dabStep.landed = landed;
  dabStep.weight = weight;
  return dabStep;
}
`

const SMUDGE_CARRY = /* wgsl */ `
@fragment
fn fragmentMain(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let here = vec2i(position.xy);
  let carried = textureLoad(input0, here, 0);
  let smudged = smudgeStep(here - reach(), carried);
  if (!smudged.acts) { return carried; }
  return smudged.held;
}
`

const SMUDGE_LAY = /* wgsl */ `
fn byte(value: f32) -> f32 {
  return clamp(floor(value + 0.5), 0.0, 255.0);
}

@fragment
fn fragmentMain(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let here = vec2i(position.xy);
  let offset = here - dabCentre();
  let picture = textureLoad(input1, here, 0);
  let span = reach();
  if (abs(offset.x) > span.x || abs(offset.y) > span.y) { return picture; }
  let smudged = smudgeStep(offset, textureLoad(input0, offset + span, 0));
  if (!smudged.acts) { return picture; }
  let alpha = smudged.landed.a + (smudged.held.a - smudged.landed.a) * smudged.weight;
  if (alpha < 0.5) { return vec4f(0.0); }
  let unshare = 255.0 / alpha;
  let colour = smudged.landed.rgb + (smudged.held.rgb - smudged.landed.rgb) * smudged.weight;
  return vec4f(byte(colour.r * unshare), byte(colour.g * unshare), byte(colour.b * unshare), byte(alpha)) / 255.0;
}
`

/** What clone and heal share, as `clone.ts` and `heal.ts` work it out: 8-bit straight colour read premultiplied, 0 to 255, and written back in whole levels. */
/** Premultiplied colour in whole 8-bit levels, and back to straight colour as a layer keeps it. */
const PREMULTIPLIED_HELPERS = /* wgsl */ `
fn premultiplied(texel: vec4f) -> vec4f {
  let bytes = floor(texel * 255.0 + vec4f(0.5));
  return vec4f(bytes.rgb * (bytes.a / 255.0), bytes.a);
}

fn byteOf(value: f32) -> f32 {
  return clamp(floor(value + 0.5), 0.0, 255.0);
}

fn written(mixed: vec4f) -> vec4f {
  if (mixed.a < 0.5) { return vec4f(0.0); }
  let unshare = 255.0 / min(mixed.a, 255.0);
  return vec4f(byteOf(mixed.r * unshare), byteOf(mixed.g * unshare), byteOf(mixed.b * unshare), byteOf(mixed.a)) / 255.0;
}
`

const SAMPLED_HELPERS =
  PREMULTIPLIED_HELPERS +
  /* wgsl */ `
fn within(at: vec2i, size: vec2u) -> bool {
  return at.x >= 0 && at.y >= 0 && at.x < i32(size.x) && at.y < i32(size.y);
}

/** How much the stroke's dabs, faded by its opacity as LayStroke fades them, cover a pixel, from 0 to 1. */
fn strokeCover(dabs: vec4f, opacity: f32) -> f32 {
  return nearestLevel(dabs.a * nearestLevel(opacity));
}

fn offsetOf(first: u32) -> vec2i {
  return vec2i(i32(round(param(first))), i32(round(param(first + 1u))));
}
`

/** One dab of a live clone at a pixel: how much it covers, by the falloff, the flow and the clip, as `cloneLive` works it out. */
const CLONE_DAB = /* wgsl */ `
fn cloneClipCorner(index: u32) -> vec2f {
  let at = 9u + (index % 4u) * 2u;
  return vec2f(param(at), param(at + 1u));
}

fn insideCloneClip(point: vec2f) -> bool {
  var crossings = false;
  for (var index = 0u; index < 4u; index++) {
    let a = cloneClipCorner(index);
    let b = cloneClipCorner(index + 3u);
    if ((a.y > point.y) != (b.y > point.y) && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) {
      crossings = !crossings;
    }
  }
  return crossings;
}

fn cloneFalloff(squared: f32, hard: f32) -> f32 {
  if (squared >= 1.0) { return 0.0; }
  if (squared <= hard * hard) { return 1.0; }
  return (1.0 - sqrt(squared)) / (1.0 - hard);
}

/** The coverage after a dab, rounded to a whole 8-bit level, as it is kept. */
fn coveredAfter(before: f32, cover: f32) -> f32 {
  return floor((before + cover * (1.0 - before)) * 255.0 + 0.5) / 255.0;
}

fn dabCover(here: vec2i) -> f32 {
  let point = vec2f(here) + vec2f(0.5);
  let fromMiddle = (point - vec2f(param(0u), param(1u))) / vec2f(param(2u), param(3u));
  let cover = cloneFalloff(dot(fromMiddle, fromMiddle), param(4u)) * param(5u);
  if (cover <= 0.0 || !insideCloneClip(point)) { return 0.0; }
  return cover;
}
`

const CLONE_MIX = /* wgsl */ `
@fragment
fn fragmentMain(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let here = vec2i(position.xy);
  let picture = textureLoad(input0, here, 0);
  let cover = strokeCover(textureLoad(input1, here, 0), param(0u));
  if (cover <= 0.0) { return picture; }
  let sourceAt = here + offsetOf(1u);
  var source = vec4f(0.0);
  if (within(sourceAt, textureDimensions(input0))) { source = premultiplied(textureLoad(input0, sourceAt, 0)); }
  let under = premultiplied(picture);
  return written(under + (source - under) * cover);
}
`

const SELECTION_MIX = /* wgsl */ `
@fragment
fn fragmentMain(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let here = vec2i(position.xy);
  let after = textureLoad(input1, here, 0);
  let share = floor(textureLoad(input2, here, 0).r * 255.0 + 0.5) / 255.0;
  if (share >= 1.0) { return after; }
  let before = premultiplied(textureLoad(input0, here, 0));
  return written(before + (premultiplied(after) - before) * share);
}
`

const CLIP_MIX = /* wgsl */ `
@fragment
fn fragmentMain(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let here = vec2i(position.xy);
  let after = textureLoad(input1, here, 0);
  let share = floor(textureLoad(input2, here, 0).a * 255.0 + 0.5) / 255.0;
  if (share >= 1.0) { return after; }
  let before = premultiplied(textureLoad(input0, here, 0));
  return written(before + (premultiplied(after) - before) * share);
}
`

const CLONE_LIVE_LAY = /* wgsl */ `
@fragment
fn fragmentMain(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let here = vec2i(position.xy);
  let picture = textureLoad(input0, here, 0);
  let cover = dabCover(here);
  let opacity = param(6u);
  let before = textureLoad(input1, here, 0).r;
  let left = 1.0 - opacity * before;
  let after = coveredAfter(before, cover);
  if (cover <= 0.0 || after == before || left <= 1e-6) { return picture; }
  let share = opacity * (after - before) / left;
  let sourceAt = here + offsetOf(7u);
  var source = vec4f(0.0);
  if (within(sourceAt, textureDimensions(input0))) { source = premultiplied(textureLoad(input0, sourceAt, 0)); }
  let under = premultiplied(picture);
  return written(under + (source - under) * share);
}
`

const CLONE_LIVE_COVER = /* wgsl */ `
@fragment
fn fragmentMain(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let here = vec2i(position.xy);
  let covered = textureLoad(input0, here, 0);
  let cover = dabCover(here);
  if (cover <= 0.0) { return covered; }
  return vec4f(coveredAfter(covered.r, cover), 0.0, 0.0, 0.0);
}
`

const HEAL_SEED = /* wgsl */ `
@fragment
fn fragmentMain(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let origin = offsetOf(4u);
  let step = i32(round(param(6u)));
  let size = offsetOf(7u);
  let offset = offsetOf(2u);
  let first = vec2i(position.xy) * step;
  var count = 0.0;
  var sum = vec4f(0.0);
  for (var dy = 0; dy < step; dy++) {
    for (var dx = 0; dx < step; dx++) {
      let at = first + vec2i(dx, dy);
      if (at.x >= size.x || at.y >= size.y) { continue; }
      let here = origin + at;
      if (strokeCover(textureLoad(input2, here, 0), param(1u)) > 0.0) { continue; }
      let sourceAt = here + offset;
      var source = vec4f(0.0);
      if (within(sourceAt, textureDimensions(input1))) { source = premultiplied(textureLoad(input1, sourceAt, 0)); }
      sum += premultiplied(textureLoad(input0, here, 0)) - source;
      count += 1.0;
    }
  }
  if (param(0u) > 0.5) { return vec4f(count / f32(step * step), 0.0, 0.0, 0.0); }
  if (count <= 0.0) { return vec4f(0.0); }
  return sum / count;
}
`

const HEAL_PULL = /* wgsl */ `
@fragment
fn fragmentMain(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let here = vec2i(position.xy);
  let size = vec2i(textureDimensions(input0));
  var weight = 0.0;
  var sum = vec4f(0.0);
  for (var corner = 0; corner < 4; corner++) {
    let at = here * 2 + vec2i(corner % 2, corner / 2);
    if (at.x >= size.x || at.y >= size.y) { continue; }
    let share = textureLoad(input1, at, 0).r;
    weight += share;
    sum += textureLoad(input0, at, 0) * share;
  }
  if (param(0u) > 0.5) { return vec4f(weight / 4.0, 0.0, 0.0, 0.0); }
  if (weight <= 0.0) { return vec4f(0.0); }
  return sum / weight;
}
`

const HEAL_PUSH = /* wgsl */ `
@fragment
fn fragmentMain(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let here = vec2i(position.xy);
  let share = textureLoad(input1, here, 0).r;
  return textureLoad(input0, here, 0) * share + textureLoad(input2, here / 2, 0) * (1.0 - share);
}
`

const HEAL_RELAX = /* wgsl */ `
@fragment
fn fragmentMain(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let here = vec2i(position.xy);
  let last = vec2i(textureDimensions(input2)) - vec2i(1);
  let share = textureLoad(input1, here, 0).r;
  let mean = (
    textureLoad(input2, vec2i(max(here.x - 1, 0), here.y), 0) +
    textureLoad(input2, vec2i(min(here.x + 1, last.x), here.y), 0) +
    textureLoad(input2, vec2i(here.x, max(here.y - 1, 0)), 0) +
    textureLoad(input2, vec2i(here.x, min(here.y + 1, last.y)), 0)
  ) / 4.0;
  return textureLoad(input0, here, 0) * share + mean * (1.0 - share);
}
`

/** The heal's answer at a pixel of its area, read bilinearly from its grid of step by step blocks, the grid's edge repeated past it, as `heal.ts` reads it. */
const HEAL_ANSWER = /* wgsl */ `
fn answerAt(pixel: vec2i, step: f32) -> vec4f {
  let last = vec2f(textureDimensions(input4)) - vec2f(1.0);
  let at = clamp((vec2f(pixel) + vec2f(0.5)) / step - vec2f(0.5), vec2f(0.0), last);
  let low = vec2i(floor(at));
  let high = min(low + vec2i(1), vec2i(last));
  let share = at - vec2f(low);
  let top = mix(textureLoad(input4, low, 0), textureLoad(input4, vec2i(high.x, low.y), 0), share.x);
  let bottom = mix(textureLoad(input4, vec2i(low.x, high.y), 0), textureLoad(input4, high, 0), share.x);
  return mix(top, bottom, share.y);
}
`

const HEAL_FINISH = /* wgsl */ `
@fragment
fn fragmentMain(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let here = vec2i(position.xy);
  let picture = textureLoad(input0, here, 0);
  let cover = strokeCover(textureLoad(input3, here, 0), param(0u));
  if (cover <= 0.0) { return picture; }
  let sourceAt = here + offsetOf(1u);
  var source = vec4f(0.0);
  if (param(5u) > 0.5 && textureLoad(input2, here, 0).r > 0.0) {
    source = premultiplied(textureLoad(input1, here, 0));
  } else if (within(sourceAt, textureDimensions(input1))) {
    source = premultiplied(textureLoad(input1, sourceAt, 0));
  }
  let filled = answerAt(here - offsetOf(3u), param(6u));
  let alpha = clamp(source.a + filled.a, 0.0, 255.0);
  let healed = vec4f(clamp(source.rgb + filled.rgb, vec3f(0.0), vec3f(alpha)), alpha);
  let under = premultiplied(picture);
  return written(under + (healed - under) * cover);
}
`

const BODIES: Readonly<Record<RenderProgram, string>> = {
  [RenderProgram.Copy]: COPY,
  [RenderProgram.Fill]: FILL,
  [RenderProgram.Present]: PRESENT,
  [RenderProgram.Convert]: ENCODING + CONVERT,
  [RenderProgram.Resample]: ENCODING + WINDOW + RESAMPLE,
  [RenderProgram.BoxShrink]: ENCODING + WINDOW + BOX_SHRINK,
  [RenderProgram.Enlarge]: ENCODING + ENLARGE,
  [RenderProgram.Rotate]: ENCODING + ROTATE,
  [RenderProgram.Move]: MOVE,
  [RenderProgram.Composite]: BLEND_CHANNEL + COMPOSITE,
  [RenderProgram.Dab]: STROKE_LEVELS + DAB_VERTEX + DAB,
  [RenderProgram.StrokeOpen]: STROKE_OPEN,
  [RenderProgram.LayStroke]: STROKE_LEVELS + LAY_STROKE,
  [RenderProgram.StrokeClose]: STROKE_LEVELS + STROKE_CLOSE,
  [RenderProgram.SmudgePickUp]: SMUDGE_PICK_UP,
  [RenderProgram.SmudgeCarry]: SMUDGE_HELPERS + SMUDGE_DAB + SMUDGE_CARRY,
  [RenderProgram.SmudgeLay]: SMUDGE_HELPERS + SMUDGE_DAB + SMUDGE_LAY,
  [RenderProgram.CloneMix]: STROKE_LEVELS + SAMPLED_HELPERS + CLONE_MIX,
  [RenderProgram.CloneLiveLay]:
    STROKE_LEVELS + SAMPLED_HELPERS + CLONE_DAB + CLONE_LIVE_LAY,
  [RenderProgram.CloneLiveCover]: CLONE_DAB + CLONE_LIVE_COVER,
  [RenderProgram.HealSeed]: STROKE_LEVELS + SAMPLED_HELPERS + HEAL_SEED,
  [RenderProgram.HealPull]: HEAL_PULL,
  [RenderProgram.HealPush]: HEAL_PUSH,
  [RenderProgram.HealRelax]: HEAL_RELAX,
  [RenderProgram.HealFinish]:
    STROKE_LEVELS + SAMPLED_HELPERS + HEAL_ANSWER + HEAL_FINISH,
  [RenderProgram.SelectionMix]: PREMULTIPLIED_HELPERS + SELECTION_MIX,
  [RenderProgram.ClipMix]: PREMULTIPLIED_HELPERS + CLIP_MIX,
  [RenderProgram.Colour]: SRGB8 + COLOUR,
  [RenderProgram.Lut]: LUT,
  [RenderProgram.RecipeColour]: SRGB8 + RECIPE_COLOUR,
  [RenderProgram.RecipeLut]: RECIPE_LUT,
  [RenderProgram.RecipeBlend]: BLEND_CHANNEL + RECIPE_BLEND,
  [RenderProgram.RecipeClose]: RECIPE_CLOSE,
  [RenderProgram.Convolve]: ENCODING + CONVOLVE,
  [RenderProgram.FixedConvolve]: ENCODING + WINDOW + FIXED_CONVOLVE,
  [RenderProgram.Lightness]: ENCODING + SRGB8 + LIGHTNESS,
  [RenderProgram.LightnessBlur]: ENCODING + SRGB8 + LIGHTNESS_BLUR,
  [RenderProgram.Sharpen]: ENCODING + SRGB8 + SHARPEN,
}

function shader(program: RenderProgram): string {
  const vertex =
    PROGRAM_LAYOUTS[program].instance === undefined ? FULL_TARGET_VERTEX : ''
  return vertex + bindings(program) + BODIES[program]
}

/** The WGSL of every program (decision 1: shaders are each engine's own). Inputs bind first, from 0, then the uniforms. */
export const WEBGPU_SHADERS: Readonly<Record<RenderProgram, string>> = {
  [RenderProgram.Copy]: shader(RenderProgram.Copy),
  [RenderProgram.Fill]: shader(RenderProgram.Fill),
  [RenderProgram.Present]: shader(RenderProgram.Present),
  [RenderProgram.Convert]: shader(RenderProgram.Convert),
  [RenderProgram.Resample]: shader(RenderProgram.Resample),
  [RenderProgram.BoxShrink]: shader(RenderProgram.BoxShrink),
  [RenderProgram.Enlarge]: shader(RenderProgram.Enlarge),
  [RenderProgram.Rotate]: shader(RenderProgram.Rotate),
  [RenderProgram.Move]: shader(RenderProgram.Move),
  [RenderProgram.Composite]: shader(RenderProgram.Composite),
  [RenderProgram.Dab]: shader(RenderProgram.Dab),
  [RenderProgram.StrokeOpen]: shader(RenderProgram.StrokeOpen),
  [RenderProgram.LayStroke]: shader(RenderProgram.LayStroke),
  [RenderProgram.StrokeClose]: shader(RenderProgram.StrokeClose),
  [RenderProgram.SmudgePickUp]: shader(RenderProgram.SmudgePickUp),
  [RenderProgram.SmudgeCarry]: shader(RenderProgram.SmudgeCarry),
  [RenderProgram.SmudgeLay]: shader(RenderProgram.SmudgeLay),
  [RenderProgram.CloneMix]: shader(RenderProgram.CloneMix),
  [RenderProgram.CloneLiveLay]: shader(RenderProgram.CloneLiveLay),
  [RenderProgram.CloneLiveCover]: shader(RenderProgram.CloneLiveCover),
  [RenderProgram.HealSeed]: shader(RenderProgram.HealSeed),
  [RenderProgram.HealPull]: shader(RenderProgram.HealPull),
  [RenderProgram.HealPush]: shader(RenderProgram.HealPush),
  [RenderProgram.HealRelax]: shader(RenderProgram.HealRelax),
  [RenderProgram.HealFinish]: shader(RenderProgram.HealFinish),
  [RenderProgram.SelectionMix]: shader(RenderProgram.SelectionMix),
  [RenderProgram.ClipMix]: shader(RenderProgram.ClipMix),
  [RenderProgram.Colour]: shader(RenderProgram.Colour),
  [RenderProgram.Lut]: shader(RenderProgram.Lut),
  [RenderProgram.RecipeColour]: shader(RenderProgram.RecipeColour),
  [RenderProgram.RecipeLut]: shader(RenderProgram.RecipeLut),
  [RenderProgram.RecipeBlend]: shader(RenderProgram.RecipeBlend),
  [RenderProgram.RecipeClose]: shader(RenderProgram.RecipeClose),
  [RenderProgram.Convolve]: shader(RenderProgram.Convolve),
  [RenderProgram.FixedConvolve]: shader(RenderProgram.FixedConvolve),
  [RenderProgram.Lightness]: shader(RenderProgram.Lightness),
  [RenderProgram.LightnessBlur]: shader(RenderProgram.LightnessBlur),
  [RenderProgram.Sharpen]: shader(RenderProgram.Sharpen),
}
