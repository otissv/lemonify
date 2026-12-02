import {
  PROGRAM_LAYOUTS,
  RenderProgram,
} from '@/features/render-engine/programs'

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

vec4 decode(vec4 colour, float premultiplied) {
  return premultiplied > 0.5 ? colour : premultiply(colour);
}

vec4 encode(vec4 colour, float premultiplied) {
  return premultiplied > 0.5 ? colour : unpremultiply(colour);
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
const float PI = 3.141592653589793;

float lanczos3(float x) {
  if (x == 0.0) return 1.0;
  if (abs(x) >= 3.0) return 0.0;
  float turn = PI * x;
  return 3.0 * sin(turn) * sin(turn / 3.0) / (turn * turn);
}

float catmullRom(float value) {
  float x = abs(value);
  if (x < 1.0) return 1.5 * x * x * x - 2.5 * x * x + 1.0;
  if (x < 2.0) return -0.5 * x * x * x + 2.5 * x * x - 4.0 * x + 2.0;
  return 0.0;
}
`

const RESAMPLE = /* glsl */ `
  ivec2 here = ivec2(gl_FragCoord.xy);
  bool down = param(0) > 0.5;
  float factor = param(1);
  float premultiplied = param(2);
  float place = float((down ? here.y : here.x) + outputStart());
  vec4 sum = vec4(0.0);
  float total = 0.0;
  if (factor > 1.0) {
    float centre = (place + 0.5) * factor - 0.5;
    float reach = 3.0 * factor;
    int last = int(floor(centre + reach));
    for (int index = int(ceil(centre - reach)); index <= last; index++) {
      float weight = lanczos3((float(index) - centre) / factor);
      sum += weight * along(here, index, down, premultiplied);
      total += weight;
    }
  } else {
    float centre = place * factor - 0.5;
    int first = int(floor(centre)) - 1;
    for (int index = first; index <= first + 3; index++) {
      float weight = catmullRom(float(index) - centre);
      sum += weight * along(here, index, down, premultiplied);
      total += weight;
    }
  }
  colour = encode(sum / total, param(3));
`

const BOX_SHRINK = /* glsl */ `
  ivec2 here = ivec2(gl_FragCoord.xy);
  bool down = param(0) > 0.5;
  int factor = int(param(1) + 0.5);
  float premultiplied = param(2);
  int first = ((down ? here.y : here.x) + outputStart()) * factor;
  vec4 sum = vec4(0.0);
  for (int offset = 0; offset < factor; offset++) {
    sum += along(here, first + offset, down, premultiplied);
  }
  colour = encode(sum / float(factor), param(3));
`

const ROTATE_HELPERS = /* glsl */ `
/* The input picture's pixel, see-through past its edges, read from the region of it the texture holds. */
vec4 texel(ivec2 at) {
  ivec2 size = ivec2(int(round(param(7))), int(round(param(8))));
  if (at.x < 0 || at.y < 0 || at.x >= size.x || at.y >= size.y) return vec4(0.0);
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
  vec4 top = mix(texel(at), texel(at + ivec2(1, 0)), part.x);
  vec4 bottom = mix(texel(at + ivec2(0, 1)), texel(at + ivec2(1, 1)), part.x);
  colour = unpremultiply(mix(top, bottom, part.y));
  // A picture a resize left premultiplied in the same Sharp pipeline is
  // premultiplied again by libvips' rotate, which takes it as straight, and
  // so its colour is divided by alpha twice.
  if (param(4) > 0.5) colour = unpremultiply(colour);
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
    case 6:
      if (b == 0.0) return 0.0;
      if (s >= 1.0) return 1.0;
      return min(1.0, b / (1.0 - s));
    case 7:
      if (b >= 1.0) return 1.0;
      if (s <= 0.0) return 0.0;
      return 1.0 - min(1.0, (1.0 - b) / s);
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
  ivec2 at = ivec2(int(gl_FragCoord.x), size.y - 1 - int(gl_FragCoord.y));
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
    [RenderProgram.Rotate]: fragment(RenderProgram.Rotate, {
      helpers: ENCODING + ROTATE_HELPERS,
      body: ROTATE,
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
  }

/** The vertex shader of each program: one triangle over the whole target, but a quad per instance for a program drawn once per instance. */
export const WEBGL2_VERTEX_SHADERS: Readonly<Record<RenderProgram, string>> = {
  [RenderProgram.Copy]: WEBGL2_VERTEX_SHADER,
  [RenderProgram.Fill]: WEBGL2_VERTEX_SHADER,
  [RenderProgram.Present]: WEBGL2_VERTEX_SHADER,
  [RenderProgram.Convert]: WEBGL2_VERTEX_SHADER,
  [RenderProgram.Resample]: WEBGL2_VERTEX_SHADER,
  [RenderProgram.BoxShrink]: WEBGL2_VERTEX_SHADER,
  [RenderProgram.Rotate]: WEBGL2_VERTEX_SHADER,
  [RenderProgram.Composite]: WEBGL2_VERTEX_SHADER,
  [RenderProgram.Dab]: DAB_VERTEX_SHADER,
  [RenderProgram.StrokeOpen]: WEBGL2_VERTEX_SHADER,
  [RenderProgram.LayStroke]: WEBGL2_VERTEX_SHADER,
  [RenderProgram.StrokeClose]: WEBGL2_VERTEX_SHADER,
  [RenderProgram.SmudgePickUp]: WEBGL2_VERTEX_SHADER,
  [RenderProgram.SmudgeCarry]: WEBGL2_VERTEX_SHADER,
  [RenderProgram.SmudgeLay]: WEBGL2_VERTEX_SHADER,
}
