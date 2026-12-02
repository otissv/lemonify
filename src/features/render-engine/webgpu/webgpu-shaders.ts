import {
  PROGRAM_LAYOUTS,
  RenderProgram,
} from '@/features/render-engine/programs'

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

fn decode(colour: vec4f, premultiplied: f32) -> vec4f {
  if (premultiplied > 0.5) { return colour; }
  return premultiply(colour);
}

fn encode(colour: vec4f, premultiplied: f32) -> vec4f {
  if (premultiplied > 0.5) { return colour; }
  return unpremultiply(colour);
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
  let colour = textureLoad(input0, vec2i(position.xy), 0);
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
const PI = 3.141592653589793;

fn lanczos3(x: f32) -> f32 {
  if (x == 0.0) { return 1.0; }
  if (abs(x) >= 3.0) { return 0.0; }
  let turn = PI * x;
  return 3.0 * sin(turn) * sin(turn / 3.0) / (turn * turn);
}

fn catmullRom(value: f32) -> f32 {
  let x = abs(value);
  if (x < 1.0) { return 1.5 * x * x * x - 2.5 * x * x + 1.0; }
  if (x < 2.0) { return -0.5 * x * x * x + 2.5 * x * x - 4.0 * x + 2.0; }
  return 0.0;
}

@fragment
fn fragmentMain(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let here = vec2i(position.xy);
  let down = param(0u) > 0.5;
  let factor = param(1u);
  let premultiplied = param(2u);
  var place = f32(here.x + outputStart());
  if (down) { place = f32(here.y + outputStart()); }
  var sum = vec4f(0.0);
  var total = 0.0;
  if (factor > 1.0) {
    let centre = (place + 0.5) * factor - 0.5;
    let reach = 3.0 * factor;
    for (var index = i32(ceil(centre - reach)); index <= i32(floor(centre + reach)); index++) {
      let weight = lanczos3((f32(index) - centre) / factor);
      sum += weight * along(here, index, down, premultiplied);
      total += weight;
    }
  } else {
    let centre = place * factor - 0.5;
    let first = i32(floor(centre)) - 1;
    for (var index = first; index <= first + 3; index++) {
      let weight = catmullRom(f32(index) - centre);
      sum += weight * along(here, index, down, premultiplied);
      total += weight;
    }
  }
  return encode(sum / total, param(3u));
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
  var sum = vec4f(0.0);
  for (var offset = 0; offset < factor; offset++) {
    sum += along(here, first + offset, down, premultiplied);
  }
  return encode(sum / f32(factor), param(3u));
}
`

const ROTATE = /* wgsl */ `
/** The input picture's pixel, see-through past its edges, read from the region of it the texture holds. */
fn texel(at: vec2i) -> vec4f {
  let size = vec2i(i32(round(param(7u))), i32(round(param(8u))));
  if (at.x < 0 || at.y < 0 || at.x >= size.x || at.y >= size.y) { return vec4f(0.0); }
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
  let top = mix(texel(at), texel(at + vec2i(1, 0)), part.x);
  let bottom = mix(texel(at + vec2i(0, 1)), texel(at + vec2i(1, 1)), part.x);
  let colour = unpremultiply(mix(top, bottom, part.y));
  // A picture a resize left premultiplied in the same Sharp pipeline is
  // premultiplied again by libvips' rotate, which takes it as straight, and
  // so its colour is divided by alpha twice.
  if (param(4u) > 0.5) { return unpremultiply(colour); }
  return colour;
}
`

const COMPOSITE = /* wgsl */ `
/** Rounds down to a whole 8-bit level, as libvips casts its float result. */
fn level(value: f32) -> f32 {
  return clamp(floor(value * 255.0 + 0.001) / 255.0, 0.0, 1.0);
}

fn blendChannel(mode: i32, s: f32, b: f32) -> f32 {
  switch mode {
    case 1: { return s * b; }
    case 2: { return s + b - s * b; }
    case 3: { if (b <= 0.5) { return 2.0 * s * b; } return 1.0 - 2.0 * (1.0 - s) * (1.0 - b); }
    case 4: { return min(s, b); }
    case 5: { return max(s, b); }
    case 6: {
      if (b == 0.0) { return 0.0; }
      if (s >= 1.0) { return 1.0; }
      return min(1.0, b / (1.0 - s));
    }
    case 7: {
      if (b >= 1.0) { return 1.0; }
      if (s <= 0.0) { return 0.0; }
      return 1.0 - min(1.0, (1.0 - b) / s);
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

const BODIES: Readonly<Record<RenderProgram, string>> = {
  [RenderProgram.Copy]: COPY,
  [RenderProgram.Fill]: FILL,
  [RenderProgram.Present]: PRESENT,
  [RenderProgram.Convert]: ENCODING + CONVERT,
  [RenderProgram.Resample]: ENCODING + WINDOW + RESAMPLE,
  [RenderProgram.BoxShrink]: ENCODING + WINDOW + BOX_SHRINK,
  [RenderProgram.Rotate]: ENCODING + ROTATE,
  [RenderProgram.Composite]: COMPOSITE,
  [RenderProgram.Dab]: STROKE_LEVELS + DAB_VERTEX + DAB,
  [RenderProgram.StrokeOpen]: STROKE_OPEN,
  [RenderProgram.LayStroke]: STROKE_LEVELS + LAY_STROKE,
  [RenderProgram.StrokeClose]: STROKE_LEVELS + STROKE_CLOSE,
  [RenderProgram.SmudgePickUp]: SMUDGE_PICK_UP,
  [RenderProgram.SmudgeCarry]: SMUDGE_HELPERS + SMUDGE_DAB + SMUDGE_CARRY,
  [RenderProgram.SmudgeLay]: SMUDGE_HELPERS + SMUDGE_DAB + SMUDGE_LAY,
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
  [RenderProgram.Rotate]: shader(RenderProgram.Rotate),
  [RenderProgram.Composite]: shader(RenderProgram.Composite),
  [RenderProgram.Dab]: shader(RenderProgram.Dab),
  [RenderProgram.StrokeOpen]: shader(RenderProgram.StrokeOpen),
  [RenderProgram.LayStroke]: shader(RenderProgram.LayStroke),
  [RenderProgram.StrokeClose]: shader(RenderProgram.StrokeClose),
  [RenderProgram.SmudgePickUp]: shader(RenderProgram.SmudgePickUp),
  [RenderProgram.SmudgeCarry]: shader(RenderProgram.SmudgeCarry),
  [RenderProgram.SmudgeLay]: shader(RenderProgram.SmudgeLay),
}
