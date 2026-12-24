import {
  PROGRAM_LAYOUTS,
  RenderProgram,
} from '@/features/render-engine/programs'
import {
  COLOUR,
  COLOUR_HELPERS,
  CONVOLVE,
  CONVOLVE_HELPERS,
  FIXED_CONVOLVE,
  FIXED_CONVOLVE_HELPERS,
  LABS,
  LIGHTNESS,
  LIGHTNESS_BLUR,
  LIGHTNESS_BLUR_HELPERS,
  LUT,
  LUT_HELPERS,
  MOVE,
  MOVE_HELPERS,
  RECIPE_BLEND,
  RECIPE_CLOSE,
  RECIPE_CLOSE_HELPERS,
  RECIPE_COLOUR,
  RECIPE_COLOUR_HELPERS,
  RECIPE_LUT,
  SHARPEN,
  SHARPEN_HELPERS,
  SRGB8,
} from '@/features/render-engine/webgl2/webgl2-step-shaders'

/** One triangle that covers the whole target, from the vertex index alone, so no vertex buffer is needed. */
const WEBGL2_VERTEX_SHADER = /* glsl */ `#version 300 es
void main() {
  vec2 corner = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
}
`

/** Moving between straight colour and colour premultiplied by alpha, as a ColourEncoding uniform says each side holds it. */
const ENCODING = /* glsl */ `
vec4 premultiply(vec4 colour) {
  return vec4(colour.rgb * colour.a, colour.a);
}

/* Half an 8-bit level: an alpha below it is written as 0, and libvips gives no colour to a pixel it writes see-through. */
const float HALF_LEVEL = 0.5 / 255.0;

vec4 unpremultiply(vec4 colour) {
  if (colour.a < HALF_LEVEL) return vec4(0.0);
  return clamp(vec4(colour.rgb / colour.a, colour.a), 0.0, 1.0);
}

/* Straight colour premultiplied as Sharp premultiplies before a resize: in whole 8-bit levels, cast down to a whole level, as libvips casts it back to 8 bits. */
vec4 premultiplyLevels(vec4 colour) {
  ivec4 levels = ivec4(floor(colour * 255.0 + 0.5));
  return vec4(vec3(levels.rgb * levels.a / 255), float(levels.a)) / 255.0;
}

vec4 decode(vec4 colour, float premultiplied) {
  return premultiplied > 0.5 ? colour : premultiplyLevels(colour);
}

/* Whole numbers below 2^64 as two 32-bit halves, high then low, so a product of two floats can be compared exactly. */
uvec2 wideFrom(uint value) { return uvec2(0u, value); }

uvec2 wideAdd(uvec2 a, uvec2 b) {
  uint low = a.y + b.y;
  return uvec2(a.x + b.x + (low < a.y ? 1u : 0u), low);
}

uvec2 wideShift(uvec2 a, uint by) {
  if (by == 0u) return a;
  if (by >= 32u) return uvec2(a.y << (by - 32u), 0u);
  return uvec2((a.x << by) | (a.y >> (32u - by)), a.y << by);
}

/* The product of two whole numbers below 2^24. */
uvec2 wideProduct(uint a, uint b) {
  uint aHigh = a >> 12u;
  uint aLow = a & 0xfffu;
  uint bHigh = b >> 12u;
  uint bLow = b & 0xfffu;
  uvec2 middle = wideShift(wideFrom(aHigh * bLow + aLow * bHigh), 12u);
  return wideAdd(wideAdd(wideShift(wideFrom(aHigh * bHigh), 24u), middle), wideFrom(aLow * bLow));
}

bool wideLess(uvec2 a, uvec2 b) { return a.x < b.x || (a.x == b.x && a.y < b.y); }

uvec2 wideDistance(uvec2 a, uvec2 b) {
  uvec2 big = wideLess(a, b) ? b : a;
  uvec2 small = wideLess(a, b) ? a : b;
  return uvec2(big.x - small.x - (big.y < small.y ? 1u : 0u), big.y - small.y);
}

uint significand(uint bits) { return (bits & 0x7fffffu) | 0x800000u; }
int binaryScale(uint bits) { return int((bits >> 23u) & 0xffu) - 150; }

/*
 * A quotient as a 32-bit float rounded to nearest, ties to even, as IEEE
 * division and libvips give it: a GPU's division may be a little out, so the
 * floats either side of its answer are tried, each times the denominator
 * compared exactly with the numerator. Both must be normal floats.
 */
float exactQuotient(float numerator, float denominator) {
  if (numerator == 0.0) return 0.0;
  uint n = floatBitsToUint(abs(numerator));
  uint d = floatBitsToUint(abs(denominator));
  uint guess = floatBitsToUint(abs(numerator) / abs(denominator));
  int base = min(binaryScale(guess - 3u) + binaryScale(d), binaryScale(n));
  uvec2 goal = wideShift(wideFrom(significand(n)), uint(binaryScale(n) - base));
  uint best = guess;
  uvec2 least = uvec2(0xffffffffu);
  for (uint offset = 0u; offset < 7u; offset++) {
    uint candidate = guess + offset - 3u;
    uvec2 product = wideShift(wideProduct(significand(candidate), significand(d)), uint(binaryScale(candidate) + binaryScale(d) - base));
    uvec2 error = wideDistance(product, goal);
    bool tie = error == least && (candidate & 1u) == 0u;
    if (wideLess(error, least) || tie) {
      least = error;
      best = candidate;
    }
  }
  return sign(numerator) * sign(denominator) * uintBitsToFloat(best);
}

vec4 exactQuotient4(vec4 numerator, float denominator) {
  return vec4(
    exactQuotient(numerator.x, denominator),
    exactQuotient(numerator.y, denominator),
    exactQuotient(numerator.z, denominator),
    exactQuotient(numerator.w, denominator)
  );
}

/* 255 over alpha as libvips works it out to unpremultiply: a 32-bit float rounded to nearest. */
float unpremultiplyFactor(float alpha) { return exactQuotient(255.0, alpha); }

/*
 * Premultiplied colour made straight as libvips makes it: in whole 8-bit
 * levels, as libvips holds it, each colour level times its 32-bit float of
 * 255 over alpha's, cast down to a whole level; no colour where alpha is 0.
 */
vec4 unpremultiplyLevels(vec4 colour) {
  vec4 levels = floor(colour * 255.0 + 0.5);
  if (levels.a <= 0.0) return vec4(0.0);
  vec3 straight = min(floor(levels.rgb * unpremultiplyFactor(levels.a)), vec3(255.0));
  return vec4(straight, levels.a) / 255.0;
}

vec4 encode(vec4 colour, float premultiplied) {
  return premultiplied > 0.5 ? colour : unpremultiplyLevels(colour);
}
`

/** The window of a one-sided program: where its output starts in the output picture, where its input texture starts in the input picture, and the input picture's length. */
const WINDOW = /* glsl */ `
int outputStart() { return int(round(param(4))); }
int inputStart() { return int(round(param(5))); }
int inputLength() { return int(round(param(6))); }

/* The input picture's pixel at index along one side, the other coordinate fixed, repeating the picture's edge past either end. */
vec4 along(ivec2 here, int index, bool down, float premultiplied) {
  int inside = clamp(index, 0, inputLength() - 1) - inputStart();
  ivec2 at = here;
  if (down) at.y = inside; else at.x = inside;
  return decode(texelFetch(u_input0, at, 0), premultiplied);
}
`

const RESAMPLE_HELPERS = /* glsl */ `
/* A number the lanczos mask keeps in two bytes, high then low, offset by 32768. */
float maskNumber(vec2 pair) {
  vec2 bytes = floor(pair * 255.0 + 0.5);
  return bytes.x * 256.0 + bytes.y - 32768.0;
}

/*
 * One output pixel of a lanczos3 shrink as libvips' reduce makes it for an
 * 8-bit picture: the whole-number weights of its column of the mask
 * (lanczosMask) over whole levels, the sum rounded back to a whole level.
 */
vec4 reduced(ivec2 here, int column, bool down, float premultiplied) {
  vec4 head = texelFetch(u_input1, ivec2(column, 0), 0);
  int first = inputStart() + int(maskNumber(head.rg));
  int count = int(maskNumber(head.ba));
  vec4 sum = vec4(0.0);
  for (int tap = 0; tap < count; tap++) {
    vec4 pair = texelFetch(u_input1, ivec2(column, 1 + tap / 2), 0);
    float weight = tap % 2 == 1 ? maskNumber(pair.ba) : maskNumber(pair.rg);
    sum += weight * floor(along(here, first + tap, down, premultiplied) * 255.0 + 0.5);
  }
  return clamp(floor((sum + 2048.0) / 4096.0), 0.0, 255.0) / 255.0;
}
`

const RESAMPLE = /* glsl */ `
  ivec2 here = ivec2(gl_FragCoord.xy);
  bool down = param(0) > 0.5;
  colour = encode(reduced(here, down ? here.y : here.x, down, param(2)), param(3));
`

const ENLARGE_HELPERS = /* glsl */ `
float catmullRom(float value) {
  float x = abs(value);
  if (x < 1.0) return 1.5 * x * x * x - 2.5 * x * x + 1.0;
  if (x < 2.0) return -0.5 * x * x * x + 2.5 * x * x - 4.0 * x + 2.0;
  return 0.0;
}

/* A sample point as libvips' affine takes it: to the 1/128 of a pixel, cut toward zero, then rounded to the 1/64 above the pixel it lies in. */
float quantised(float place) {
  float corner = floor(place);
  float fine = trunc(place * 128.0) - corner * 128.0;
  return corner + floor((fine + 1.0) / 2.0) / 64.0;
}

/* The four Catmull-Rom weights about a sample point, cut down to whole numbers out of 4096. */
vec4 weights(float part) {
  return trunc(vec4(catmullRom(1.0 + part), catmullRom(part), catmullRom(1.0 - part), catmullRom(2.0 - part)) * 4096.0);
}

/* The input picture's pixel in whole premultiplied levels, its edge repeated past it. */
vec4 level(ivec2 at) {
  ivec2 size = ivec2(int(round(param(8))), int(round(param(9))));
  ivec2 inside = clamp(at, ivec2(0), size - ivec2(1)) - ivec2(int(round(param(6))), int(round(param(7))));
  return floor(decode(texelFetch(u_input0, inside, 0), param(2)) * 255.0 + 0.5);
}
`

const ENLARGE = /* glsl */ `
  vec2 outputAt = vec2(ivec2(gl_FragCoord.xy) + ivec2(int(round(param(4))), int(round(param(5)))));
  vec2 sampled = vec2(quantised(outputAt.x * param(0) - 0.5), quantised(outputAt.y * param(1) - 0.5));
  vec2 corner = floor(sampled);
  vec4 across = weights(sampled.x - corner.x);
  vec4 down = weights(sampled.y - corner.y);
  ivec2 first = ivec2(corner) - ivec2(1);
  vec4 sum = vec4(0.0);
  for (int row = 0; row < 4; row++) {
    vec4 line = vec4(0.0);
    for (int column = 0; column < 4; column++) {
      line += across[column] * level(first + ivec2(column, row));
    }
    sum += down[row] * floor((line + 2048.0) / 4096.0);
  }
  vec4 levels = clamp(floor((sum + 2048.0) / 4096.0), 0.0, 255.0);
  colour = encode(levels / 255.0, param(3));
`

const BOX_SHRINK = /* glsl */ `
  ivec2 here = ivec2(gl_FragCoord.xy);
  bool down = param(0) > 0.5;
  int factor = int(param(1) + 0.5);
  float premultiplied = param(2);
  int first = ((down ? here.y : here.x) + outputStart()) * factor;
  ivec4 sum = ivec4(0);
  for (int offset = 0; offset < factor; offset++) {
    sum += ivec4(floor(along(here, first + offset, down, premultiplied) * 255.0 + 0.5));
  }
  uvec4 amended = uvec4(sum + factor / 2);
  /* libvips averages whole levels, a half rounded up, by multiplying with 2^24 over the factor cut to a whole number, which takes some exact averages one level low. */
  uvec4 average = (amended * (16777216u / uint(factor))) >> 24u;
  colour = encode(vec4(average) / 255.0, param(3));
`

const ROTATE_HELPERS = /* glsl */ `
/* Below a hundredth of a level of alpha, libvips' affine gives a pixel no colour. */
const float LEAST_ALPHA = 0.01 / 255.0;

/* Colour made straight as libvips' affine makes it: divided by alpha unless alpha is next to none, then each channel cast down to a whole level, so a pixel it writes see-through may keep a colour. */
vec4 straightened(vec4 colour) {
  if (colour.a < LEAST_ALPHA) return vec4(0.0);
  vec4 straight = clamp(vec4(colour.rgb / colour.a, colour.a), 0.0, 1.0);
  return floor(straight * 255.0 + 0.001) / 255.0;
}

vec4 background() {
  return vec4(param(9), param(10), param(11), param(12));
}

/* Whether a pixel of the input picture lies past its edges. */
bool outside(ivec2 at) {
  ivec2 size = ivec2(int(round(param(7))), int(round(param(8))));
  return at.x < 0 || at.y < 0 || at.x >= size.x || at.y >= size.y;
}

/*
 * The background where the picture reaches nowhere near, as libvips writes
 * it: as it is, into colour it takes as premultiplied, so a see-through
 * background comes out divided by its alpha, cast down to whole levels.
 */
vec4 unreached() {
  vec4 levels = floor(background() * 255.0 + 0.5);
  if (levels.a <= 0.0) return vec4(0.0);
  return vec4(min(floor(levels.rgb * 255.0 / levels.a + 0.001), vec3(255.0)), levels.a) / 255.0;
}

/* The input picture's pixel, the background premultiplied past its edges, as libvips blends them, read from the region of it the texture holds. */
vec4 texel(ivec2 at) {
  if (outside(at)) return premultiply(background());
  ivec2 start = ivec2(int(round(param(5))), int(round(param(6))));
  return premultiply(texelFetch(u_input0, at - start, 0));
}
`

const ROTATE = /* glsl */ `
  ivec2 here = ivec2(gl_FragCoord.xy);
  float cosine = param(0);
  float sine = param(1);
  vec2 turned = vec2(param(2) + float(here.x), param(3) + float(here.y));
  vec2 sampled = vec2(cosine * turned.x + sine * turned.y, -sine * turned.x + cosine * turned.y);
  vec2 corner = floor(sampled);
  vec2 part = sampled - corner;
  ivec2 at = ivec2(corner);
  bool nowhere = outside(at) && outside(at + ivec2(1, 0)) && outside(at + ivec2(0, 1)) && outside(at + ivec2(1, 1));
  if (nowhere) {
    colour = unreached();
  } else {
    vec4 top = mix(texel(at), texel(at + ivec2(1, 0)), part.x);
    vec4 bottom = mix(texel(at + ivec2(0, 1)), texel(at + ivec2(1, 1)), part.x);
    colour = straightened(mix(top, bottom, part.y));
    // A picture a resize left premultiplied in the same Sharp pipeline is
    // premultiplied again by libvips' rotate, which takes it as straight, and
    // so its colour is divided by alpha twice.
    if (param(4) > 0.5) colour = unpremultiply(colour);
  }
`

const COMPOSITE_HELPERS = /* glsl */ `
float level(float value) {
  return clamp(floor(value * 255.0 + 0.001) / 255.0, 0.0, 1.0);
}

float blendChannel(int mode, float s, float b) {
  switch (mode) {
    case 1: return s * b;
    case 2: return s + b - s * b;
    case 3: return b <= 0.5 ? 2.0 * s * b : 1.0 - 2.0 * (1.0 - s) * (1.0 - b);
    case 4: return min(s, b);
    case 5: return max(s, b);
    /* Colour dodge and burn as libvips does them, by the source first: a full source dodges to full and an empty one burns to nothing, whatever is below. */
    case 6: return s < 1.0 ? min(1.0, b / (1.0 - s)) : 1.0;
    case 7: return s > 0.0 ? 1.0 - min(1.0, (1.0 - b) / s) : 0.0;
    case 8: return s <= 0.5 ? 2.0 * s * b : 1.0 - 2.0 * (1.0 - s) * (1.0 - b);
    case 9: {
      if (s <= 0.5) return b - (1.0 - 2.0 * s) * b * (1.0 - b);
      float d = b <= 0.25 ? ((16.0 * b - 12.0) * b + 4.0) * b : sqrt(b);
      return b + (2.0 * s - 1.0) * (d - b);
    }
    case 10: return abs(s - b);
    case 11: return s + b - 2.0 * s * b;
    default: return s;
  }
}
`

const COMPOSITE = /* glsl */ `
  ivec2 here = ivec2(gl_FragCoord.xy);
  vec4 base = texelFetch(u_input0, here, 0);
  ivec2 at = here - ivec2(int(round(param(0))), int(round(param(1))));
  ivec2 size = textureSize(u_input1, 0);
  if (at.x < 0 || at.y < 0 || at.x >= size.x || at.y >= size.y) {
    colour = base;
    return;
  }
  vec4 layer = texelFetch(u_input1, at, 0);
  float alpha = floor(layer.a * 255.0 * param(2) + 0.5) / 255.0;
  int mode = int(round(param(3)));
  vec3 source = layer.rgb * alpha;
  vec3 below = base.rgb * base.a;
  float result = alpha + base.a * (1.0 - alpha);
  vec3 mixed = source + (1.0 - alpha) * below;
  if (mode != 0) {
    vec3 blended = vec3(
      blendChannel(mode, source.r, below.r),
      blendChannel(mode, source.g, below.g),
      blendChannel(mode, source.b, below.b)
    );
    mixed = (1.0 - base.a) * source + (1.0 - alpha) * below + alpha * base.a * blended;
  }
  if (result <= 0.0) {
    colour = vec4(0.0);
    return;
  }
  vec3 straightColour = mixed / result;
  colour = vec4(level(straightColour.r), level(straightColour.g), level(straightColour.b), level(result));
`

/** Whole 8-bit levels, as cairo and pixman keep each step, and as libvips casts its float result. */
const STROKE_LEVELS = /* glsl */ `
float nearestLevel(float value) {
  return clamp(floor(value * 255.0 + 0.5), 0.0, 255.0) / 255.0;
}

vec3 nearestLevels(vec3 value) {
  return clamp(floor(value * 255.0 + 0.5), 0.0, 255.0) / 255.0;
}

float lowerLevel(float value) {
  return clamp(floor(value * 255.0 + 0.001) / 255.0, 0.0, 1.0);
}
`

/** One quad per dab, over the dab and a pixel and more around it, carrying the dab to the fragments. Its uniforms are the Dab program's. */
const DAB_VERTEX_SHADER = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec4 a_dab;
uniform float u_uniforms[${PROGRAM_LAYOUTS[RenderProgram.Dab].uniforms}];
flat out vec4 v_dab;
const vec2 CORNERS[6] = vec2[6](
  vec2(0.0, 0.0), vec2(1.0, 0.0), vec2(0.0, 1.0),
  vec2(0.0, 1.0), vec2(1.0, 0.0), vec2(1.0, 1.0)
);
void main() {
  vec2 size = vec2(u_uniforms[0], u_uniforms[1]);
  vec2 at = a_dab.xy + (CORNERS[gl_VertexID] * 2.0 - 1.0) * (a_dab.zw + 2.0);
  gl_Position = vec4(at / size * 2.0 - 1.0, 0.0, 1.0);
  v_dab = a_dab;
}
`

const DAB_HELPERS = /* glsl */ `
flat in vec4 v_dab;

/* Rows and columns of samples taken in a pixel an edge crosses, close to cairo's rasteriser, which takes 15 rows of 256 steps. */
const int GRID = 16;

/* Rows cairo's rasteriser samples in each pixel; across a row it measures how much is covered exactly. */
const int ROWS = 15;
/* Cairo's default tolerance, in pixels, to which it flattens curves into straight edges, squared. */
const float TOLERANCE_SQUARED = 0.01;
/* The control points of a quarter of librsvg's circle, as a share of the radius. */
const float ARC = 0.5522847498;
/* How many times cairo may halve a quarter here; a dab whose quarters need more is drawn as the ellipse itself. */
const int MOST_HALVINGS = 4;
/* The most straight edges a flattened circle has here: four quarters, each halved at most MOST_HALVINGS times. */
const int MOST_EDGES = 64;
/* Past this radius a dab's edges are close enough to its ellipse that the ellipse is measured instead. */
const float FLAT_RADIUS = 4.0;

vec2 turnedQuarter(int quarter, vec2 unit) {
  if (quarter == 1) return vec2(-unit.y, unit.x);
  if (quarter == 2) return vec2(-unit.x, -unit.y);
  if (quarter == 3) return vec2(unit.y, -unit.x);
  return unit;
}

/* The blossom of a quarter's cubic: with equal arguments, its control points over a part of it. */
vec2 blossom(int quarter, float u, float v, float w, vec2 radii) {
  vec2 p0 = turnedQuarter(quarter, vec2(1.0, 0.0)) * radii;
  vec2 p1 = turnedQuarter(quarter, vec2(1.0, ARC)) * radii;
  vec2 p2 = turnedQuarter(quarter, vec2(ARC, 1.0)) * radii;
  vec2 p3 = turnedQuarter(quarter, vec2(0.0, 1.0)) * radii;
  vec2 a = mix(p0, p1, u);
  vec2 b = mix(p1, p2, u);
  vec2 c = mix(p2, p3, u);
  return mix(mix(a, b, v), mix(b, c, v), w);
}

/* How far the part of a quarter from start to end strays from the straight edge between its ends, squared, as cairo measures it. */
float strayingSquared(int quarter, float start, float end, vec2 radii) {
  vec2 a = blossom(quarter, start, start, start, radii);
  vec2 b = blossom(quarter, start, start, end, radii) - a;
  vec2 c = blossom(quarter, start, end, end, radii) - a;
  vec2 d = blossom(quarter, end, end, end, radii) - a;
  float v = dot(d, d);
  if (v > 0.0) {
    float ub = dot(b, d);
    if (ub >= v) b -= d; else if (ub > 0.0) b -= ub / v * d;
    float uc = dot(c, d);
    if (uc >= v) c -= d; else if (uc > 0.0) c -= uc / v * d;
  }
  return max(dot(b, b), dot(c, c));
}

/* How much of a row, at y from the dab's middle, across the pixel from left, the flattened circle covers, given its corners. */
float rowCover(inout vec2 corners[MOST_EDGES], int count, float y, float left) {
  float lowest = 1.0e9;
  float highest = -1.0e9;
  for (int index = 0; index < count; index++) {
    vec2 a = corners[index];
    vec2 b = corners[(index + 1) % count];
    if ((a.y <= y && b.y > y) || (b.y <= y && a.y > y)) {
      float x = a.x + (y - a.y) / (b.y - a.y) * (b.x - a.x);
      lowest = min(lowest, x);
      highest = max(highest, x);
    }
  }
  if (highest < lowest) return 0.0;
  return clamp(min(highest, left + 1.0) - max(lowest, left), 0.0, 1.0);
}

/* The corners of a small dab's circle as cairo flattens it, from its middle; how many, or 0 when it needs more than this draws. */
int flatCorners(inout vec2 corners[MOST_EDGES], vec2 radii) {
  int count = 0;
  for (int quarter = 0; quarter < 4; quarter++) {
    float start = 0.0;
    while (start < 1.0) {
      float end = 1.0;
      int halvings = 0;
      while (strayingSquared(quarter, start, end, radii) >= TOLERANCE_SQUARED) {
        if (halvings == MOST_HALVINGS) return 0;
        end = start + (end - start) * 0.5;
        halvings++;
      }
      if (count == MOST_EDGES) return 0;
      corners[count] = blossom(quarter, start, start, start, radii);
      count++;
      start = end;
    }
  }
  return count;
}

/* How much of the pixel around here the dab covers, as cairo's rasteriser covers librsvg's circle: in rows, exactly across each, a small circle flattened into straight edges as cairo flattens it. */
float ellipseCover(vec2 here, vec4 dab) {
  float spread = length((here - dab.xy) / dab.zw);
  float shortest = min(dab.z, dab.w);
  if ((spread - 1.0) * shortest > 1.0) return 0.0;
  if ((1.0 - spread) * shortest > 1.0) return 1.0;
  float left = here.x - 0.5 - dab.x;
  vec2 corners[MOST_EDGES];
  int count = 0;
  if (max(dab.z, dab.w) < FLAT_RADIUS) count = flatCorners(corners, dab.zw);
  float covered = 0.0;
  for (int row = 0; row < ROWS; row++) {
    float y = here.y - 0.5 + (float(row) + 0.5) / float(ROWS) - dab.y;
    if (count > 0) {
      covered += rowCover(corners, count, y, left);
      continue;
    }
    float across = y / dab.w;
    if (abs(across) >= 1.0) continue;
    float reach = dab.z * sqrt(1.0 - across * across);
    covered += clamp(min(reach, left + 1.0) - max(-reach, left), 0.0, 1.0);
  }
  return covered / float(ROWS);
}

vec2 clipCorner(int index) {
  int at = 7 + (index % 4) * 2;
  return vec2(param(at), param(at + 1));
}

/* Whether a point is inside the clip by the non-zero rule, as SVG fills a clip path. */
bool insideClip(vec2 point) {
  int winding = 0;
  for (int index = 0; index < 4; index++) {
    vec2 a = clipCorner(index);
    vec2 b = clipCorner(index + 1);
    float side = (b.x - a.x) * (point.y - a.y) - (point.x - a.x) * (b.y - a.y);
    if (a.y <= point.y) {
      if (b.y > point.y && side > 0.0) winding++;
    } else if (b.y <= point.y && side < 0.0) {
      winding--;
    }
  }
  return winding != 0;
}

float edgeDistance(vec2 point, vec2 a, vec2 b) {
  vec2 edge = b - a;
  float lengthSquared = dot(edge, edge);
  if (lengthSquared <= 0.0) return distance(point, a);
  float along = clamp(dot(point - a, edge) / lengthSquared, 0.0, 1.0);
  return distance(point, a + edge * along);
}

float clipCover(vec2 here) {
  float nearest = 1.0e9;
  for (int index = 0; index < 4; index++) {
    nearest = min(nearest, edgeDistance(here, clipCorner(index), clipCorner(index + 1)));
  }
  if (nearest > 1.0) return insideClip(here) ? 1.0 : 0.0;
  int inside = 0;
  for (int row = 0; row < GRID; row++) {
    for (int column = 0; column < GRID; column++) {
      vec2 sampled = here - vec2(0.5) + (vec2(float(column), float(row)) + 0.5) / float(GRID);
      if (insideClip(sampled)) inside++;
    }
  }
  return float(inside) / float(GRID * GRID);
}

float brushFalloff(float spread, float hardness) {
  if (hardness >= 1.0 || spread <= hardness) return 1.0;
  if (spread >= 1.0) return 0.0;
  return 1.0 - (spread - hardness) / (1.0 - hardness);
}
`

const DAB = /* glsl */ `
  vec2 here = gl_FragCoord.xy;
  float cover = ellipseCover(here, v_dab) * clipCover(here);
  if (cover <= 0.0) discard;
  float falloff = brushFalloff(length((here - v_dab.xy) / v_dab.zw), param(5));
  float source = nearestLevel(param(6) * falloff);
  float alpha = nearestLevel(source * nearestLevel(cover));
  vec3 paint = vec3(param(2), param(3), param(4));
  colour = vec4(nearestLevels(paint * alpha), alpha);
`

const STROKE_OPEN = /* glsl */ `
  vec4 texel = texelFetch(u_input0, ivec2(gl_FragCoord.xy), 0);
  colour = vec4(texel.rgb * texel.a, texel.a);
`

const LAY_STROKE = /* glsl */ `
  ivec2 here = ivec2(gl_FragCoord.xy);
  vec4 picture = texelFetch(u_input0, here, 0);
  vec4 dabs = texelFetch(u_input1, here, 0);
  float opacity = nearestLevel(param(0));
  vec4 faded = vec4(nearestLevels(dabs.rgb * opacity), nearestLevel(dabs.a * opacity));
  if (faded.a <= 0.0) {
    colour = picture;
    return;
  }
  vec3 straight = min(floor(faded.rgb / faded.a * 255.0 + 0.001), 255.0) / 255.0;
  vec4 source = vec4(straight * faded.a, faded.a);
  colour = param(1) > 0.5 ? picture * (1.0 - source.a) : source + picture * (1.0 - source.a);
`

const STROKE_CLOSE = /* glsl */ `
  vec4 texel = texelFetch(u_input0, ivec2(gl_FragCoord.xy), 0);
  if (texel.a <= 0.0) {
    colour = vec4(0.0);
    return;
  }
  vec3 straight = texel.rgb / texel.a;
  colour = vec4(lowerLevel(straight.r), lowerLevel(straight.g), lowerLevel(straight.b), lowerLevel(texel.a));
`

const SMUDGE_PICK_UP = /* glsl */ `
  ivec2 reach = ivec2(int(round(param(2))), int(round(param(3))));
  ivec2 at = ivec2(int(round(param(0))), int(round(param(1)))) + ivec2(gl_FragCoord.xy) - reach;
  ivec2 size = textureSize(u_input0, 0);
  bool onPainting = at.x >= max(int(round(param(4))), 0) && at.y >= max(int(round(param(5))), 0)
    && at.x < min(int(round(param(6))), size.x) && at.y < min(int(round(param(7))), size.y);
  if (!onPainting) {
    colour = vec4(0.0);
    return;
  }
  vec4 bytes = floor(texelFetch(u_input0, at, 0) * 255.0 + 0.5);
  colour = vec4(bytes.rgb * (bytes.a / 255.0), bytes.a);
`

/** One dab of a smudge at a pixel, as \`smudge.ts\` works it out: whether it acts there, what the brush holds after it, and how much it lays down. */
const SMUDGE_DAB = /* glsl */ `
struct SmudgeStep {
  bool acts;
  vec4 held;
  vec4 landed;
  float weight;
};

ivec2 dabCentre() { return ivec2(int(round(param(0))), int(round(param(1)))); }
ivec2 reach() { return ivec2(int(round(param(4))), int(round(param(5)))); }

bool onPainting(ivec2 at) {
  ivec2 size = textureSize(u_input1, 0);
  return at.x >= max(int(round(param(16))), 0) && at.y >= max(int(round(param(17))), 0)
    && at.x < min(int(round(param(18))), size.x) && at.y < min(int(round(param(19))), size.y);
}

vec2 smudgeClipCorner(int index) {
  int at = 8 + (index % 4) * 2;
  return vec2(param(at), param(at + 1));
}

/* Whether a point is inside the clip by counting the edges a ray from it crosses, as the server's smudge tests it. */
bool insideSmudgeClip(vec2 point) {
  bool crossings = false;
  for (int index = 0; index < 4; index++) {
    vec2 a = smudgeClipCorner(index);
    vec2 b = smudgeClipCorner(index + 3);
    if ((a.y > point.y) != (b.y > point.y) && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) {
      crossings = !crossings;
    }
  }
  return crossings;
}

float smudgeFalloff(float squared, float hard) {
  if (squared >= 1.0) return 0.0;
  if (squared <= hard * hard) return 1.0;
  return (1.0 - sqrt(squared)) / (1.0 - hard);
}

SmudgeStep smudgeStep(ivec2 offset, vec4 carried) {
  SmudgeStep dabStep = SmudgeStep(false, vec4(0.0), vec4(0.0), 0.0);
  vec2 radii = vec2(param(2), param(3));
  ivec2 near = min(reach(), ivec2(ceil(radii)));
  if (abs(offset.x) > near.x || abs(offset.y) > near.y) return dabStep;
  ivec2 at = dabCentre() + offset;
  if (!onPainting(at)) return dabStep;
  float across = float(offset.y) / radii.y;
  float acrossSquared = across * across;
  if (acrossSquared >= 1.0) return dabStep;
  float along = float(offset.x) / radii.x;
  float weight = smudgeFalloff(along * along + acrossSquared, param(7));
  if (weight <= 0.0) return dabStep;
  if (!insideSmudgeClip(vec2(at) + 0.5)) return dabStep;
  vec4 bytes = floor(texelFetch(u_input1, at, 0) * 255.0 + 0.5);
  vec4 landed = vec4(bytes.rgb * (bytes.a / 255.0), bytes.a);
  float keep = param(6);
  dabStep.acts = true;
  dabStep.held = carried * keep + landed * (1.0 - keep);
  dabStep.landed = landed;
  dabStep.weight = weight;
  return dabStep;
}

float byteOf(float value) {
  return clamp(floor(value + 0.5), 0.0, 255.0);
}
`

const SMUDGE_CARRY = /* glsl */ `
  ivec2 here = ivec2(gl_FragCoord.xy);
  vec4 carried = texelFetch(u_input0, here, 0);
  SmudgeStep smudged = smudgeStep(here - reach(), carried);
  colour = smudged.acts ? smudged.held : carried;
`

const SMUDGE_LAY = /* glsl */ `
  ivec2 here = ivec2(gl_FragCoord.xy);
  ivec2 offset = here - dabCentre();
  vec4 picture = texelFetch(u_input1, here, 0);
  ivec2 span = reach();
  if (abs(offset.x) > span.x || abs(offset.y) > span.y) {
    colour = picture;
    return;
  }
  SmudgeStep smudged = smudgeStep(offset, texelFetch(u_input0, offset + span, 0));
  if (!smudged.acts) {
    colour = picture;
    return;
  }
  float alpha = smudged.landed.a + (smudged.held.a - smudged.landed.a) * smudged.weight;
  if (alpha < 0.5) {
    colour = vec4(0.0);
    return;
  }
  float unshare = 255.0 / alpha;
  vec3 mixed = smudged.landed.rgb + (smudged.held.rgb - smudged.landed.rgb) * smudged.weight;
  colour = vec4(byteOf(mixed.r * unshare), byteOf(mixed.g * unshare), byteOf(mixed.b * unshare), byteOf(alpha)) / 255.0;
`

/** What clone and heal share, as `clone.ts` and `heal.ts` work it out: 8-bit straight colour read premultiplied, 0 to 255, and written back in whole levels. */
/* Premultiplied colour in whole 8-bit levels, and back to straight colour as a layer keeps it. */
const PREMULTIPLIED_HELPERS = /* glsl */ `
vec4 premultiplied(vec4 texel) {
  vec4 bytes = floor(texel * 255.0 + 0.5);
  return vec4(bytes.rgb * (bytes.a / 255.0), bytes.a);
}

float byteOf(float value) {
  return clamp(floor(value + 0.5), 0.0, 255.0);
}

vec4 written(vec4 mixed) {
  if (mixed.a < 0.5) return vec4(0.0);
  float unshare = 255.0 / min(mixed.a, 255.0);
  return vec4(byteOf(mixed.r * unshare), byteOf(mixed.g * unshare), byteOf(mixed.b * unshare), byteOf(mixed.a)) / 255.0;
}
`

const SAMPLED_HELPERS =
  PREMULTIPLIED_HELPERS +
  /* glsl */ `
bool within(ivec2 at, ivec2 size) {
  return at.x >= 0 && at.y >= 0 && at.x < size.x && at.y < size.y;
}

/* How much the stroke's dabs, faded by its opacity as LayStroke fades them, cover a pixel, from 0 to 1. */
float strokeCover(vec4 dabs, float opacity) {
  return nearestLevel(dabs.a * nearestLevel(opacity));
}
`

/** One dab of a live clone at a pixel: how much it covers, by the falloff, the flow and the clip, as `cloneLive` works it out. */
const CLONE_DAB = /* glsl */ `
vec2 cloneClipCorner(int index) {
  int at = 9 + (index % 4) * 2;
  return vec2(param(at), param(at + 1));
}

bool insideCloneClip(vec2 point) {
  bool crossings = false;
  for (int index = 0; index < 4; index++) {
    vec2 a = cloneClipCorner(index);
    vec2 b = cloneClipCorner(index + 3);
    if ((a.y > point.y) != (b.y > point.y) && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) {
      crossings = !crossings;
    }
  }
  return crossings;
}

float cloneFalloff(float squared, float hard) {
  if (squared >= 1.0) return 0.0;
  if (squared <= hard * hard) return 1.0;
  return (1.0 - sqrt(squared)) / (1.0 - hard);
}

/* The coverage after a dab, rounded to a whole 8-bit level, as it is kept. */
float coveredAfter(float before, float cover) {
  return floor((before + cover * (1.0 - before)) * 255.0 + 0.5) / 255.0;
}

float dabCover(ivec2 here) {
  vec2 point = vec2(here) + 0.5;
  vec2 fromMiddle = (point - vec2(param(0), param(1))) / vec2(param(2), param(3));
  float cover = cloneFalloff(dot(fromMiddle, fromMiddle), param(4)) * param(5);
  if (cover <= 0.0 || !insideCloneClip(point)) return 0.0;
  return cover;
}
`

const CLONE_MIX = /* glsl */ `
  ivec2 here = ivec2(gl_FragCoord.xy);
  vec4 picture = texelFetch(u_input0, here, 0);
  float cover = strokeCover(texelFetch(u_input1, here, 0), param(0));
  if (cover <= 0.0) {
    colour = picture;
    return;
  }
  ivec2 sourceAt = here + ivec2(int(round(param(1))), int(round(param(2))));
  vec4 source = within(sourceAt, textureSize(u_input0, 0)) ? premultiplied(texelFetch(u_input0, sourceAt, 0)) : vec4(0.0);
  vec4 under = premultiplied(picture);
  colour = written(under + (source - under) * cover);
`

const SELECTION_MIX = /* glsl */ `
  ivec2 here = ivec2(gl_FragCoord.xy);
  vec4 after = texelFetch(u_input1, here, 0);
  float share = floor(texelFetch(u_input2, here, 0).r * 255.0 + 0.5) / 255.0;
  if (share >= 1.0) {
    colour = after;
    return;
  }
  vec4 before = premultiplied(texelFetch(u_input0, here, 0));
  colour = written(before + (premultiplied(after) - before) * share);
`

const CLIP_MIX = /* glsl */ `
  ivec2 here = ivec2(gl_FragCoord.xy);
  vec4 after = texelFetch(u_input1, here, 0);
  float share = floor(texelFetch(u_input2, here, 0).a * 255.0 + 0.5) / 255.0;
  if (share >= 1.0) {
    colour = after;
    return;
  }
  vec4 before = premultiplied(texelFetch(u_input0, here, 0));
  colour = written(before + (premultiplied(after) - before) * share);
`

const CLONE_LIVE_LAY = /* glsl */ `
  ivec2 here = ivec2(gl_FragCoord.xy);
  vec4 picture = texelFetch(u_input0, here, 0);
  float cover = dabCover(here);
  float opacity = param(6);
  float before = texelFetch(u_input1, here, 0).r;
  float left = 1.0 - opacity * before;
  float after = coveredAfter(before, cover);
  if (cover <= 0.0 || after == before || left <= 1e-6) {
    colour = picture;
    return;
  }
  float share = opacity * (after - before) / left;
  ivec2 sourceAt = here + ivec2(int(round(param(7))), int(round(param(8))));
  vec4 source = within(sourceAt, textureSize(u_input0, 0)) ? premultiplied(texelFetch(u_input0, sourceAt, 0)) : vec4(0.0);
  vec4 under = premultiplied(picture);
  colour = written(under + (source - under) * share);
`

const CLONE_LIVE_COVER = /* glsl */ `
  ivec2 here = ivec2(gl_FragCoord.xy);
  vec4 covered = texelFetch(u_input0, here, 0);
  float cover = dabCover(here);
  colour = cover <= 0.0 ? covered : vec4(coveredAfter(covered.r, cover), 0.0, 0.0, 0.0);
`

const HEAL_SEED = /* glsl */ `
  ivec2 origin = ivec2(int(round(param(4))), int(round(param(5))));
  int step = int(round(param(6)));
  ivec2 size = ivec2(int(round(param(7))), int(round(param(8))));
  ivec2 offset = ivec2(int(round(param(2))), int(round(param(3))));
  ivec2 first = ivec2(gl_FragCoord.xy) * step;
  float count = 0.0;
  vec4 sum = vec4(0.0);
  for (int dy = 0; dy < step; dy++) {
    for (int dx = 0; dx < step; dx++) {
      ivec2 at = first + ivec2(dx, dy);
      if (at.x >= size.x || at.y >= size.y) continue;
      ivec2 here = origin + at;
      if (strokeCover(texelFetch(u_input2, here, 0), param(1)) > 0.0) continue;
      ivec2 sourceAt = here + offset;
      vec4 source = within(sourceAt, textureSize(u_input1, 0)) ? premultiplied(texelFetch(u_input1, sourceAt, 0)) : vec4(0.0);
      sum += premultiplied(texelFetch(u_input0, here, 0)) - source;
      count += 1.0;
    }
  }
  if (param(0) > 0.5) {
    colour = vec4(count / float(step * step), 0.0, 0.0, 0.0);
    return;
  }
  colour = count > 0.0 ? sum / count : vec4(0.0);
`

const HEAL_PULL = /* glsl */ `
  ivec2 here = ivec2(gl_FragCoord.xy);
  ivec2 size = textureSize(u_input0, 0);
  float weight = 0.0;
  vec4 sum = vec4(0.0);
  for (int corner = 0; corner < 4; corner++) {
    ivec2 at = here * 2 + ivec2(corner % 2, corner / 2);
    if (at.x >= size.x || at.y >= size.y) continue;
    float share = texelFetch(u_input1, at, 0).r;
    weight += share;
    sum += texelFetch(u_input0, at, 0) * share;
  }
  if (param(0) > 0.5) {
    colour = vec4(weight / 4.0, 0.0, 0.0, 0.0);
    return;
  }
  colour = weight > 0.0 ? sum / weight : vec4(0.0);
`

const HEAL_PUSH = /* glsl */ `
  ivec2 here = ivec2(gl_FragCoord.xy);
  float share = texelFetch(u_input1, here, 0).r;
  colour = texelFetch(u_input0, here, 0) * share + texelFetch(u_input2, here / 2, 0) * (1.0 - share);
`

const HEAL_RELAX = /* glsl */ `
  ivec2 here = ivec2(gl_FragCoord.xy);
  ivec2 last = textureSize(u_input2, 0) - 1;
  float share = texelFetch(u_input1, here, 0).r;
  vec4 mean = (
    texelFetch(u_input2, ivec2(max(here.x - 1, 0), here.y), 0) +
    texelFetch(u_input2, ivec2(min(here.x + 1, last.x), here.y), 0) +
    texelFetch(u_input2, ivec2(here.x, max(here.y - 1, 0)), 0) +
    texelFetch(u_input2, ivec2(here.x, min(here.y + 1, last.y)), 0)
  ) / 4.0;
  colour = texelFetch(u_input0, here, 0) * share + mean * (1.0 - share);
`

/** The heal's answer at a pixel of its area, read bilinearly from its grid of step by step blocks, the grid's edge repeated past it, as `heal.ts` reads it. */
const HEAL_ANSWER = /* glsl */ `
vec4 answerAt(ivec2 pixel, float step) {
  vec2 last = vec2(textureSize(u_input4, 0) - 1);
  vec2 at = clamp((vec2(pixel) + 0.5) / step - 0.5, vec2(0.0), last);
  ivec2 low = ivec2(floor(at));
  ivec2 high = min(low + 1, ivec2(last));
  vec2 share = at - vec2(low);
  vec4 top = mix(texelFetch(u_input4, low, 0), texelFetch(u_input4, ivec2(high.x, low.y), 0), share.x);
  vec4 bottom = mix(texelFetch(u_input4, ivec2(low.x, high.y), 0), texelFetch(u_input4, high, 0), share.x);
  return mix(top, bottom, share.y);
}
`

const HEAL_FINISH = /* glsl */ `
  ivec2 here = ivec2(gl_FragCoord.xy);
  vec4 picture = texelFetch(u_input0, here, 0);
  float cover = strokeCover(texelFetch(u_input3, here, 0), param(0));
  if (cover <= 0.0) {
    colour = picture;
    return;
  }
  ivec2 sourceAt = here + ivec2(int(round(param(1))), int(round(param(2))));
  bool cloned = param(5) > 0.5 && texelFetch(u_input2, here, 0).r > 0.0;
  vec4 source = cloned
    ? premultiplied(texelFetch(u_input1, here, 0))
    : within(sourceAt, textureSize(u_input1, 0)) ? premultiplied(texelFetch(u_input1, sourceAt, 0)) : vec4(0.0);
  vec4 filled = answerAt(here - ivec2(int(round(param(3))), int(round(param(4)))), param(6));
  float alpha = clamp(source.a + filled.a, 0.0, 255.0);
  vec4 healed = vec4(clamp(source.rgb + filled.rgb, vec3(0.0), vec3(alpha)), alpha);
  vec4 under = premultiplied(picture);
  colour = written(under + (healed - under) * cover);
`

interface Fragment {
  helpers?: string
  body: string
}

function fragment(
  program: RenderProgram,
  { helpers = '', body }: Fragment,
): string {
  const layout = PROGRAM_LAYOUTS[program]
  const inputs = Array.from(
    { length: layout.inputs },
    (_, index) => `uniform highp sampler2D u_input${index};`,
  )
  const uniforms =
    layout.uniforms > 0
      ? [
          `uniform float u_uniforms[${layout.uniforms}];`,
          'float param(int index) { return u_uniforms[index]; }',
        ]
      : []
  return [
    '#version 300 es',
    'precision highp float;',
    'precision highp int;',
    ...inputs,
    ...uniforms,
    'out vec4 colour;',
    helpers,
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
    [RenderProgram.Copy]: fragment(RenderProgram.Copy, {
      body: 'colour = texelFetch(u_input0, ivec2(gl_FragCoord.xy), 0);',
    }),
    [RenderProgram.Fill]: fragment(RenderProgram.Fill, {
      body: 'colour = vec4(param(0), param(1), param(2), param(3));',
    }),
    [RenderProgram.Present]: fragment(RenderProgram.Present, {
      body: `
  ivec2 size = textureSize(u_input0, 0);
  ivec2 from = ivec2(gl_FragCoord.xy) - ivec2(int(param(0)), int(param(1)));
  ivec2 at = ivec2(from.x, size.y - 1 - from.y);
  vec4 texel = texelFetch(u_input0, at, 0);
  colour = vec4(texel.rgb * texel.a, texel.a);
`,
    }),
    [RenderProgram.Convert]: fragment(RenderProgram.Convert, {
      helpers: ENCODING,
      body: 'colour = encode(decode(texelFetch(u_input0, ivec2(gl_FragCoord.xy), 0), param(0)), param(1));',
    }),
    [RenderProgram.Resample]: fragment(RenderProgram.Resample, {
      helpers: ENCODING + WINDOW + RESAMPLE_HELPERS,
      body: RESAMPLE,
    }),
    [RenderProgram.BoxShrink]: fragment(RenderProgram.BoxShrink, {
      helpers: ENCODING + WINDOW,
      body: BOX_SHRINK,
    }),
    [RenderProgram.Enlarge]: fragment(RenderProgram.Enlarge, {
      helpers: ENCODING + ENLARGE_HELPERS,
      body: ENLARGE,
    }),
    [RenderProgram.Rotate]: fragment(RenderProgram.Rotate, {
      helpers: ENCODING + ROTATE_HELPERS,
      body: ROTATE,
    }),
    [RenderProgram.Move]: fragment(RenderProgram.Move, {
      helpers: MOVE_HELPERS,
      body: MOVE,
    }),
    [RenderProgram.Composite]: fragment(RenderProgram.Composite, {
      helpers: COMPOSITE_HELPERS,
      body: COMPOSITE,
    }),
    [RenderProgram.Dab]: fragment(RenderProgram.Dab, {
      helpers: STROKE_LEVELS + DAB_HELPERS,
      body: DAB,
    }),
    [RenderProgram.StrokeOpen]: fragment(RenderProgram.StrokeOpen, {
      body: STROKE_OPEN,
    }),
    [RenderProgram.LayStroke]: fragment(RenderProgram.LayStroke, {
      helpers: STROKE_LEVELS,
      body: LAY_STROKE,
    }),
    [RenderProgram.StrokeClose]: fragment(RenderProgram.StrokeClose, {
      helpers: STROKE_LEVELS,
      body: STROKE_CLOSE,
    }),
    [RenderProgram.SmudgePickUp]: fragment(RenderProgram.SmudgePickUp, {
      body: SMUDGE_PICK_UP,
    }),
    [RenderProgram.SmudgeCarry]: fragment(RenderProgram.SmudgeCarry, {
      helpers: SMUDGE_DAB,
      body: SMUDGE_CARRY,
    }),
    [RenderProgram.SmudgeLay]: fragment(RenderProgram.SmudgeLay, {
      helpers: SMUDGE_DAB,
      body: SMUDGE_LAY,
    }),
    [RenderProgram.CloneMix]: fragment(RenderProgram.CloneMix, {
      helpers: STROKE_LEVELS + SAMPLED_HELPERS,
      body: CLONE_MIX,
    }),
    [RenderProgram.CloneLiveLay]: fragment(RenderProgram.CloneLiveLay, {
      helpers: STROKE_LEVELS + SAMPLED_HELPERS + CLONE_DAB,
      body: CLONE_LIVE_LAY,
    }),
    [RenderProgram.CloneLiveCover]: fragment(RenderProgram.CloneLiveCover, {
      helpers: CLONE_DAB,
      body: CLONE_LIVE_COVER,
    }),
    [RenderProgram.HealSeed]: fragment(RenderProgram.HealSeed, {
      helpers: STROKE_LEVELS + SAMPLED_HELPERS,
      body: HEAL_SEED,
    }),
    [RenderProgram.HealPull]: fragment(RenderProgram.HealPull, {
      body: HEAL_PULL,
    }),
    [RenderProgram.HealPush]: fragment(RenderProgram.HealPush, {
      body: HEAL_PUSH,
    }),
    [RenderProgram.HealRelax]: fragment(RenderProgram.HealRelax, {
      body: HEAL_RELAX,
    }),
    [RenderProgram.HealFinish]: fragment(RenderProgram.HealFinish, {
      helpers: STROKE_LEVELS + SAMPLED_HELPERS + HEAL_ANSWER,
      body: HEAL_FINISH,
    }),
    [RenderProgram.SelectionMix]: fragment(RenderProgram.SelectionMix, {
      helpers: PREMULTIPLIED_HELPERS,
      body: SELECTION_MIX,
    }),
    [RenderProgram.ClipMix]: fragment(RenderProgram.ClipMix, {
      helpers: PREMULTIPLIED_HELPERS,
      body: CLIP_MIX,
    }),
    [RenderProgram.Colour]: fragment(RenderProgram.Colour, {
      helpers: SRGB8 + COLOUR_HELPERS,
      body: COLOUR,
    }),
    [RenderProgram.Lut]: fragment(RenderProgram.Lut, {
      helpers: LUT_HELPERS,
      body: LUT,
    }),
    [RenderProgram.RecipeColour]: fragment(RenderProgram.RecipeColour, {
      helpers: SRGB8 + RECIPE_COLOUR_HELPERS,
      body: RECIPE_COLOUR,
    }),
    [RenderProgram.RecipeLut]: fragment(RenderProgram.RecipeLut, {
      helpers: LUT_HELPERS,
      body: RECIPE_LUT,
    }),
    [RenderProgram.RecipeBlend]: fragment(RenderProgram.RecipeBlend, {
      helpers: COMPOSITE_HELPERS,
      body: RECIPE_BLEND,
    }),
    [RenderProgram.RecipeClose]: fragment(RenderProgram.RecipeClose, {
      helpers: RECIPE_CLOSE_HELPERS,
      body: RECIPE_CLOSE,
    }),
    [RenderProgram.Convolve]: fragment(RenderProgram.Convolve, {
      helpers: ENCODING + CONVOLVE_HELPERS,
      body: CONVOLVE,
    }),
    [RenderProgram.FixedConvolve]: fragment(RenderProgram.FixedConvolve, {
      helpers: ENCODING + WINDOW + FIXED_CONVOLVE_HELPERS,
      body: FIXED_CONVOLVE,
    }),
    [RenderProgram.Lightness]: fragment(RenderProgram.Lightness, {
      helpers: ENCODING + SRGB8 + LABS,
      body: LIGHTNESS,
    }),
    [RenderProgram.LightnessBlur]: fragment(RenderProgram.LightnessBlur, {
      helpers: ENCODING + SRGB8 + LABS + LIGHTNESS_BLUR_HELPERS,
      body: LIGHTNESS_BLUR,
    }),
    [RenderProgram.Sharpen]: fragment(RenderProgram.Sharpen, {
      helpers: ENCODING + SRGB8 + LABS + SHARPEN_HELPERS,
      body: SHARPEN,
    }),
  }

/** The vertex shader of each program: one triangle over the whole target, but a quad per instance for a program drawn once per instance. */
export const WEBGL2_VERTEX_SHADERS: Readonly<Record<RenderProgram, string>> = {
  [RenderProgram.Copy]: WEBGL2_VERTEX_SHADER,
  [RenderProgram.Fill]: WEBGL2_VERTEX_SHADER,
  [RenderProgram.Present]: WEBGL2_VERTEX_SHADER,
  [RenderProgram.Convert]: WEBGL2_VERTEX_SHADER,
  [RenderProgram.Resample]: WEBGL2_VERTEX_SHADER,
  [RenderProgram.BoxShrink]: WEBGL2_VERTEX_SHADER,
  [RenderProgram.Enlarge]: WEBGL2_VERTEX_SHADER,
  [RenderProgram.Rotate]: WEBGL2_VERTEX_SHADER,
  [RenderProgram.Move]: WEBGL2_VERTEX_SHADER,
  [RenderProgram.Composite]: WEBGL2_VERTEX_SHADER,
  [RenderProgram.Dab]: DAB_VERTEX_SHADER,
  [RenderProgram.StrokeOpen]: WEBGL2_VERTEX_SHADER,
  [RenderProgram.LayStroke]: WEBGL2_VERTEX_SHADER,
  [RenderProgram.StrokeClose]: WEBGL2_VERTEX_SHADER,
  [RenderProgram.SmudgePickUp]: WEBGL2_VERTEX_SHADER,
  [RenderProgram.SmudgeCarry]: WEBGL2_VERTEX_SHADER,
  [RenderProgram.SmudgeLay]: WEBGL2_VERTEX_SHADER,
  [RenderProgram.CloneMix]: WEBGL2_VERTEX_SHADER,
  [RenderProgram.CloneLiveLay]: WEBGL2_VERTEX_SHADER,
  [RenderProgram.CloneLiveCover]: WEBGL2_VERTEX_SHADER,
  [RenderProgram.HealSeed]: WEBGL2_VERTEX_SHADER,
  [RenderProgram.HealPull]: WEBGL2_VERTEX_SHADER,
  [RenderProgram.HealPush]: WEBGL2_VERTEX_SHADER,
  [RenderProgram.HealRelax]: WEBGL2_VERTEX_SHADER,
  [RenderProgram.HealFinish]: WEBGL2_VERTEX_SHADER,
  [RenderProgram.SelectionMix]: WEBGL2_VERTEX_SHADER,
  [RenderProgram.ClipMix]: WEBGL2_VERTEX_SHADER,
  [RenderProgram.Colour]: WEBGL2_VERTEX_SHADER,
  [RenderProgram.Lut]: WEBGL2_VERTEX_SHADER,
  [RenderProgram.RecipeColour]: WEBGL2_VERTEX_SHADER,
  [RenderProgram.RecipeLut]: WEBGL2_VERTEX_SHADER,
  [RenderProgram.RecipeBlend]: WEBGL2_VERTEX_SHADER,
  [RenderProgram.RecipeClose]: WEBGL2_VERTEX_SHADER,
  [RenderProgram.Convolve]: WEBGL2_VERTEX_SHADER,
  [RenderProgram.FixedConvolve]: WEBGL2_VERTEX_SHADER,
  [RenderProgram.Lightness]: WEBGL2_VERTEX_SHADER,
  [RenderProgram.LightnessBlur]: WEBGL2_VERTEX_SHADER,
  [RenderProgram.Sharpen]: WEBGL2_VERTEX_SHADER,
}
