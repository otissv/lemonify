/**
 * The WGSL of the programs that draw Sharp steps (section 6 of the browser
 * preview to-do), kept apart from the engine's own programs.
 */

/** libvips' 8-bit sRGB arithmetic, on whole levels 0 to 255. */
export const SRGB8 = /* wgsl */ `
/** Rounding half up, as libvips' VIPS_RINT and JavaScript do; WGSL's round goes to even. */
fn rint(value: f32) -> f32 { return floor(value + 0.5); }
fn rint3(value: vec3f) -> vec3f { return floor(value + vec3f(0.5)); }
fn rint4(value: vec4f) -> vec4f { return floor(value + vec4f(0.5)); }

/** An 8-bit sRGB level as linear light, 0 to 1. */
fn linear8(level: f32) -> f32 {
  let x = level / 255.0;
  if (x <= 0.04045) { return x / 12.92; }
  return pow((x + 0.055) / 1.055, 2.4);
}

fn linear3(levels: vec3f) -> vec3f {
  return vec3f(linear8(levels.r), linear8(levels.g), linear8(levels.b));
}

fn encodeLight(light: f32) -> f32 {
  if (light <= 0.0031308) { return light * 12.92 * 255.0; }
  return (1.055 * pow(light, 1.0 / 2.4) - 0.055) * 255.0;
}

/** An entry of libvips' table of 256 whole levels it writes light through. */
fn encodedEntry(index: f32) -> f32 { return rint(encodeLight(min(index, 255.0) / 255.0)); }

/** Linear light as the 8-bit level libvips writes: its table, interpolated, then rounded. */
fn level8(light: f32) -> f32 {
  if (!(light > 0.0)) { return 0.0; }
  let place = min(light, 1.0) * 255.0;
  let index = floor(place);
  let low = encodedEntry(index);
  return rint(low + (place - index) * (encodedEntry(index + 1.0) - low));
}

fn level3(light: vec3f) -> vec3f {
  return vec3f(level8(light.r), level8(light.g), level8(light.b));
}

/** libvips' grey of an sRGB colour (B_W). */
fn grey8(colour: vec3f) -> f32 {
  return level8(dot(vec3f(0.2126, 0.7152, 0.0722), linear3(colour)));
}

const WHITE = vec3f(95.047, 100.0, 108.883);

fn labCurve(t: f32) -> f32 {
  if (t > 0.008856) { return pow(t, 1.0 / 3.0); }
  return 7.787 * t + 16.0 / 116.0;
}

fn labUncurve(f: f32) -> f32 {
  let t = f * f * f;
  if (t > 0.008856) { return t; }
  return (f - 16.0 / 116.0) / 7.787;
}

/** Linear sRGB light as CIE Lab, D65, as libvips converts it. */
fn lightToLab(light: vec3f) -> vec3f {
  let xyz = 100.0 * vec3f(
    dot(vec3f(0.4124, 0.3576, 0.1805), light),
    dot(vec3f(0.2126, 0.7152, 0.0722), light),
    dot(vec3f(0.0193, 0.1192, 0.9505), light),
  );
  let f = vec3f(labCurve(xyz.x / WHITE.x), labCurve(xyz.y / WHITE.y), labCurve(xyz.z / WHITE.z));
  return vec3f(116.0 * f.y - 16.0, 500.0 * (f.x - f.y), 200.0 * (f.y - f.z));
}

fn labToLight(lab: vec3f) -> vec3f {
  let fy = (lab.x + 16.0) / 116.0;
  let xyz = WHITE * vec3f(labUncurve(fy + lab.y / 500.0), labUncurve(fy), labUncurve(fy - lab.z / 200.0)) / 100.0;
  return vec3f(
    dot(vec3f(3.240625477, -1.537207972, -0.4986285987), xyz),
    dot(vec3f(-0.9689307147, 1.875756061, 0.04151752384), xyz),
    dot(vec3f(0.05571012045, -0.2040210506, 1.056995942), xyz),
  );
}
`

/** One Sharp colour step pixel by pixel (`RenderProgram.Colour`). */
export const COLOUR = /* wgsl */ `
const DEGREES = 57.29577951308232;

fn linearStep(pixel: vec4f) -> vec4f {
  let a = vec3f(param(1u), param(2u), param(3u));
  let b = vec3f(param(4u), param(5u), param(6u));
  return vec4f(trunc(a * pixel.rgb + b), pixel.a);
}

fn recomb(pixel: vec4f) -> vec4f {
  let red = param(1u) * pixel.r + param(2u) * pixel.g + param(3u) * pixel.b;
  let green = param(4u) * pixel.r + param(5u) * pixel.g + param(6u) * pixel.b;
  let blue = param(7u) * pixel.r + param(8u) * pixel.g + param(9u) * pixel.b;
  return vec4f(trunc(vec3f(red, green, blue)), pixel.a);
}

fn atLeast(value: f32, limit: f32) -> f32 {
  if (value >= limit) { return 255.0; }
  return 0.0;
}

fn threshold(pixel: vec4f) -> vec4f {
  let limit = param(1u);
  let alpha = atLeast(pixel.a, limit);
  if (param(2u) > 0.5) { return vec4f(vec3f(atLeast(grey8(pixel.rgb), limit)), alpha); }
  return vec4f(atLeast(pixel.r, limit), atLeast(pixel.g, limit), atLeast(pixel.b, limit), alpha);
}

fn gammaLevel(level: f32, darken: f32, brighten: f32) -> f32 {
  let darker = floor(255.0 * pow(level / 255.0, darken));
  return floor(255.0 * pow(darker / 255.0, 1.0 / brighten));
}

fn gamma(pixel: vec4f) -> vec4f {
  let darken = param(1u);
  let brighten = param(2u);
  return vec4f(
    gammaLevel(pixel.r, darken, brighten),
    gammaLevel(pixel.g, darken, brighten),
    gammaLevel(pixel.b, darken, brighten),
    pixel.a,
  );
}

fn tint(pixel: vec4f) -> vec4f {
  let lightness = lightToLab(vec3f(linear8(grey8(pixel.rgb)))).x;
  let share = lightness / 100.0 - 0.5;
  let weight = 1.0 - 4.0 * share * share;
  let tinted = level3(labToLight(vec3f(lightness, weight * param(1u), weight * param(2u))));
  let strength = param(3u);
  if (strength >= 1.0) { return vec4f(tinted, pixel.a); }
  return vec4f(rint3(pixel.rgb + (tinted - pixel.rgb) * strength), pixel.a);
}

fn modulate(pixel: vec4f) -> vec4f {
  let lab = lightToLab(linear3(pixel.rgb));
  let chroma = length(lab.yz) * param(2u);
  var hue = atan2(lab.z, lab.y) * DEGREES;
  if (hue < 0.0) { hue = hue + 360.0; }
  let turned = (hue + param(3u)) / DEGREES;
  let lightness = lab.x * param(1u) + param(4u);
  return vec4f(level3(labToLight(vec3f(lightness, chroma * cos(turned), chroma * sin(turned)))), pixel.a);
}

@fragment
fn fragmentMain(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let pixel = rint4(textureLoad(input0, vec2i(position.xy), 0) * 255.0);
  var result = pixel;
  switch (i32(rint(param(0u)))) {
    case 0: { result = vec4f(255.0 - pixel.rgb, pixel.a); }
    case 1: { result = linearStep(pixel); }
    case 2: { result = recomb(pixel); }
    case 3: { result = threshold(pixel); }
    case 4: { result = vec4f(vec3f(grey8(pixel.rgb)), pixel.a); }
    case 5: { result = gamma(pixel); }
    case 6: { result = tint(pixel); }
    case 7: { result = modulate(pixel); }
    case 8: { result = vec4f(pixel.rgb, rint(pixel.a * param(1u))); }
    default: {}
  }
  return clamp(result, vec4f(0.0), vec4f(255.0)) / 255.0;
}
`

/** A picture moved whole pixels at a time (`RenderProgram.Move`). */
export const MOVE = /* wgsl */ `
/** An index past either end of a side \`length\` long, brought inside as the extend mode says; -1 for the background. */
fn extended(index: i32, length: i32, mode: i32) -> i32 {
  if (index >= 0 && index < length) { return index; }
  switch mode {
    case 1: { return clamp(index, 0, length - 1); }
    case 2: { return ((index % length) + length) % length; }
    case 3: {
      let period = 2 * length;
      let place = ((index % period) + period) % period;
      if (place < length) { return place; }
      return period - 1 - place;
    }
    default: { return -1; }
  }
}

@fragment
fn fragmentMain(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let here = vec2i(position.xy);
  let size = vec2i(i32(round(param(4u))), i32(round(param(5u))));
  let turns = i32(round(param(8u)));
  var moved = size;
  if (turns % 2 == 1) { moved = size.yx; }
  let placed = here + vec2i(i32(round(param(0u))), i32(round(param(1u))))
    - vec2i(i32(round(param(2u))), i32(round(param(3u))));
  let mode = i32(round(param(11u)));
  var at = vec2i(extended(placed.x, moved.x, mode), extended(placed.y, moved.y, mode));
  if (at.x < 0 || at.y < 0) { return vec4f(param(12u), param(13u), param(14u), param(15u)); }
  if (param(10u) > 0.5) { at.x = moved.x - 1 - at.x; }
  if (param(9u) > 0.5) { at.y = moved.y - 1 - at.y; }
  var source = at;
  if (turns == 1) { source = vec2i(at.y, size.y - 1 - at.x); }
  if (turns == 2) { source = size - vec2i(1) - at; }
  if (turns == 3) { source = vec2i(size.x - 1 - at.y, at.x); }
  let start = vec2i(i32(round(param(6u))), i32(round(param(7u))));
  return textureLoad(input0, source - start, 0);
}
`

/** A weight a kernel picture holds (`kernelPixels`): the 32-bit float its pixel's bytes make, lowest first. */
const KERNEL_WEIGHT = /* wgsl */ `
fn kernelWeight(at: vec2i) -> f32 {
  let bytes = vec4u(floor(textureLoad(input1, at, 0) * 255.0 + vec4f(0.5)));
  return bitcast<f32>(bytes.x | (bytes.y << 8u) | (bytes.z << 16u) | (bytes.w << 24u));
}
`

/** Needs ENCODING before it. */
export const CONVOLVE =
  KERNEL_WEIGHT +
  /* wgsl */ `
/** The input picture's pixel premultiplied in whole levels, the picture's edge repeated past it. */
fn premultipliedLevels(at: vec2i) -> vec4f {
  let size = vec2i(i32(round(param(9u))), i32(round(param(10u))));
  let start = vec2i(i32(round(param(7u))), i32(round(param(8u))));
  let inside = clamp(at, vec2i(0), size - vec2i(1)) - start;
  return floor(premultiplyLevels(textureLoad(input0, inside, 0)) * 255.0 + vec4f(0.5));
}

/** Premultiplied levels made straight as libvips does after a float convolution: colour times the 32-bit float of 255 over alpha, none where alpha is all but 0, cut down to whole levels. */
fn straightLevels(levels: vec4f) -> vec4f {
  let alpha = levels.a;
  var colour = vec3f(0.0);
  if (abs(alpha) >= 0.01) {
    colour = levels.rgb * unpremultiplyFactor(alpha);
  }
  return clamp(trunc(vec4f(colour, alpha)), vec4f(0.0), vec4f(255.0)) / 255.0;
}

@fragment
fn fragmentMain(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let width = i32(round(param(0u)));
  let height = i32(round(param(1u)));
  let scale = param(2u);
  let separable = param(4u) > 0.5;
  let output = vec2i(position.xy) + vec2i(i32(round(param(5u))), i32(round(param(6u))));
  let first = output - vec2i(width / 2, height / 2);
  var sum = vec4f(0.0);
  for (var row = 0; row < height; row++) {
    if (separable) {
      var line = vec4f(0.0);
      for (var column = 0; column < width; column++) {
        line += kernelWeight(vec2i(column, 0)) * premultipliedLevels(first + vec2i(column, row));
      }
      sum += kernelWeight(vec2i(row, 0)) * exactQuotient4(line, scale);
    } else {
      for (var column = 0; column < width; column++) {
        sum += kernelWeight(vec2i(column, row)) * premultipliedLevels(first + vec2i(column, row));
      }
    }
  }
  return straightLevels(exactQuotient4(sum, scale) + vec4f(param(3u)));
}
`

/** Needs ENCODING and WINDOW before it. */
export const FIXED_CONVOLVE =
  KERNEL_WEIGHT +
  /* wgsl */ `
@fragment
fn fragmentMain(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let here = vec2i(position.xy);
  let down = param(0u) > 0.5;
  let shift = u32(round(param(1u)));
  let taps = i32(round(param(7u)));
  var place = here.x + outputStart();
  if (down) { place = here.y + outputStart(); }
  let first = place - taps / 2;
  var sum = vec4i(0);
  for (var tap = 0; tap < taps; tap++) {
    let level = vec4i(floor(along(here, first + tap, down, param(2u)) * 255.0 + vec4f(0.5)));
    sum += i32(kernelWeight(vec2i(tap, 0))) * level;
  }
  let rounded = (sum + vec4i(1 << (shift - 1u))) >> vec4u(shift);
  return encode(vec4f(clamp(rounded, vec4i(0), vec4i(255))) / 255.0, param(3u));
}
`

/** Needs ENCODING and SRGB8 before it. */
const LABS = /* wgsl */ `
/** LabS units per Lab lightness, and per a or b. */
const LABS_LIGHTNESS = 327.67;
const LABS_AB = 256.0;

/** A straight pixel premultiplied in whole levels, in libvips' 16-bit LabS, each part cut down to a whole number. */
fn labsOf(straight: vec4f) -> vec3f {
  let levels = floor(premultiplyLevels(straight) * 255.0 + vec4f(0.5));
  return trunc(lightToLab(linear3(levels.rgb)) * vec3f(LABS_LIGHTNESS, LABS_AB, LABS_AB));
}

/** LabS lightness held in two bytes, high then low. */
fn lightnessBytes(lightness: f32) -> vec4f {
  let high = floor(lightness / 256.0);
  return vec4f(high, lightness - high * 256.0, 0.0, 255.0) / 255.0;
}

fn bytesLightness(texel: vec4f) -> i32 {
  let bytes = vec2i(floor(texel.rg * 255.0 + vec2f(0.5)));
  return bytes.x * 256 + bytes.y;
}
`

/** Needs ENCODING and SRGB8 before it. */
export const LIGHTNESS =
  LABS +
  /* wgsl */ `
@fragment
fn fragmentMain(@builtin(position) position: vec4f) -> @location(0) vec4f {
  return lightnessBytes(labsOf(textureLoad(input0, vec2i(position.xy), 0)).x);
}
`

/** Needs ENCODING and SRGB8 before it. */
export const LIGHTNESS_BLUR =
  LABS +
  KERNEL_WEIGHT +
  /* wgsl */ `
@fragment
fn fragmentMain(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let here = vec2i(position.xy);
  let down = param(0u) > 0.5;
  let scale = i32(round(param(1u)));
  let taps = i32(round(param(2u)));
  let start = i32(round(param(4u)));
  let extent = i32(round(param(5u)));
  var place = here.x;
  if (down) { place = here.y; }
  let first = place + i32(round(param(3u))) - taps / 2;
  var sum = 0;
  for (var tap = 0; tap < taps; tap++) {
    let index = clamp(first + tap, 0, extent - 1) - start;
    var at = vec2i(index, here.y);
    if (down) { at = vec2i(here.x, index); }
    sum += i32(kernelWeight(vec2i(tap, 0))) * bytesLightness(textureLoad(input0, at, 0));
  }
  return lightnessBytes(f32(sum / scale));
}
`

/** Needs ENCODING and SRGB8 before it. */
export const SHARPEN =
  LABS +
  /* wgsl */ `
/** How much libvips' sharpen raises a lightness standing difference LabS units above its blur, in LabS units: Sharp's m1 on the flat part, m2 past x1, held between -y3 and y2. */
fn sharpening(difference: f32) -> f32 {
  let flatSlope = param(0u);
  let jaggedSlope = param(1u);
  let threshold = param(2u);
  let along = difference / LABS_LIGHTNESS;
  var raised = along * flatSlope;
  if (along < -threshold) {
    raised = -threshold * flatSlope + (along + threshold) * jaggedSlope;
  } else if (along >= threshold) {
    raised = threshold * flatSlope + (along - threshold) * jaggedSlope;
  }
  let held = min(max(raised, -param(4u)), param(3u)) * LABS_LIGHTNESS;
  return sign(held) * floor(abs(held) + 0.5);
}

@fragment
fn fragmentMain(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let here = vec2i(position.xy);
  let straight = textureLoad(input0, here, 0);
  let labs = labsOf(straight);
  let blurred = f32(bytesLightness(textureLoad(input1, here, 0)));
  let lightness = clamp(labs.x + sharpening(labs.x - blurred), 0.0, 32767.0);
  let lab = vec3f(lightness / LABS_LIGHTNESS, labs.y / LABS_AB, labs.z / LABS_AB);
  let levels = level3(labToLight(lab));
  return unpremultiplyLevels(vec4f(levels, floor(straight.a * 255.0 + 0.5)) / 255.0);
}
`

/** What a picture looked up in a LUT needs, in 8 bits or in a recipe. */
const LUT_HELPERS = /* wgsl */ `
fn tableValue(index: i32) -> f32 {
  let width = i32(textureDimensions(input1).x);
  let bytes = vec4u(floor(textureLoad(input1, vec2i(index % width, index / width), 0) * 255.0 + vec4f(0.5)));
  return bitcast<f32>(bytes.x | (bytes.y << 8u) | (bytes.z << 16u) | (bytes.w << 24u));
}

fn tableColour(entry: i32) -> vec3f {
  return vec3f(tableValue(entry * 3), tableValue(entry * 3 + 1), tableValue(entry * 3 + 2));
}

/** Where a colour falls on the grid: 0 at the domain's minimum, size - 1 at its maximum, clamped to both. */
fn gridPosition(value: vec3f) -> vec3f {
  let low = vec3f(param(3u), param(4u), param(5u));
  let high = vec3f(param(6u), param(7u), param(8u));
  return clamp((value - low) / (high - low), vec3f(0.0), vec3f(1.0)) * (param(1u) - 1.0);
}

fn curve(at: vec3f, size: i32) -> vec3f {
  var result: vec3f;
  for (var channel = 0; channel < 3; channel++) {
    let lower = min(i32(floor(at[channel])), size - 2);
    let low = tableValue(lower * 3 + channel);
    result[channel] = low + (tableValue((lower + 1) * 3 + channel) - low) * (at[channel] - f32(lower));
  }
  return result;
}

fn tetrahedral(at: vec3f, size: i32) -> vec3f {
  let cell = min(vec3i(floor(at)), vec3i(size - 2));
  let f = at - vec3f(cell);
  let dr = 1;
  let dg = size;
  let db = size * size;
  var first = dg;
  var second = dr;
  var share = f.grb;
  if (f.r > f.g) {
    if (f.g > f.b) { first = dr; second = dg; share = f.rgb; }
    else if (f.r > f.b) { first = dr; second = db; share = f.rbg; }
    else { first = db; second = dr; share = f.brg; }
  } else if (f.b > f.g) { first = db; second = dg; share = f.bgr; }
  else if (f.b > f.r) { first = dg; second = db; share = f.gbr; }
  let low = cell.r * dr + cell.g * dg + cell.b * db;
  let c0 = tableColour(low);
  let c1 = tableColour(low + first);
  let c2 = tableColour(low + first + second);
  let c3 = tableColour(low + dr + dg + db);
  return c0 + (c1 - c0) * share.x + (c2 - c1) * share.y + (c3 - c2) * share.z;
}

fn toLinear(value: vec3f) -> vec3f {
  return select(value / 12.92, pow(max((value + vec3f(0.055)) / 1.055, vec3f(0.0)), vec3f(2.4)), value > vec3f(0.04045));
}

fn toSrgb(value: vec3f) -> vec3f {
  return select(value * 12.92, 1.055 * pow(max(value, vec3f(0.0)), vec3f(1.0 / 2.4)) - vec3f(0.055), value > vec3f(0.0031308));
}
`

/** A picture looked up in a LUT (`RenderProgram.Lut`), as `applyLut` does it. */
export const LUT =
  LUT_HELPERS +
  /* wgsl */ `
@fragment
fn fragmentMain(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let pixel = textureLoad(input0, vec2i(position.xy), 0);
  let inLight = param(2u) > 0.5;
  let size = i32(round(param(1u)));
  var value = pixel.rgb;
  if (inLight) { value = toLinear(value); }
  let at = gridPosition(value);
  var found: vec3f;
  if (i32(round(param(0u))) == 1) { found = curve(at, size); } else { found = tetrahedral(at, size); }
  found = clamp(found, vec3f(0.0), vec3f(1.0));
  if (inLight) { found = toSrgb(found); }
  return vec4f(floor(found * 255.0 + vec3f(0.5)) / 255.0, pixel.a);
}
`

/** A step of a LUT's recipe (`RenderProgram.RecipeColour`), as `colourChange` does it, on levels of any size, 0 to 255 for a colour a picture holds. Needs SRGB8 before it. */
export const RECIPE_COLOUR = /* wgsl */ `
const RADIANS = 0.017453292519943295;

fn encode3(light: vec3f) -> vec3f {
  return vec3f(encodeLight(light.r), encodeLight(light.g), encodeLight(light.b));
}

fn lightGrey(levels: vec3f) -> f32 {
  return dot(vec3f(0.2126, 0.7152, 0.0722), linear3(levels));
}

fn recomb(levels: vec3f) -> vec3f {
  return vec3f(
    dot(vec3f(param(1u), param(2u), param(3u)), levels),
    dot(vec3f(param(4u), param(5u), param(6u)), levels),
    dot(vec3f(param(7u), param(8u), param(9u)), levels),
  );
}

/** A value passes when the whole level nearest it is at least the threshold. */
fn threshold(levels: vec3f) -> vec3f {
  var compared = levels;
  if (param(2u) > 0.5) { compared = vec3f(encodeLight(lightGrey(levels))); }
  return step(vec3f(param(1u) - 0.5), compared) * 255.0;
}

fn gamma(levels: vec3f) -> vec3f {
  let shares = levels / 255.0;
  return sign(shares) * pow(abs(shares), vec3f(param(1u) / param(2u))) * 255.0;
}

fn tint(levels: vec3f) -> vec3f {
  let lightness = lightToLab(vec3f(lightGrey(levels))).x;
  let share = lightness / 100.0 - 0.5;
  let weight = max(0.0, 1.0 - 4.0 * share * share);
  let tinted = encode3(labToLight(vec3f(lightness, weight * param(1u), weight * param(2u))));
  return levels + (tinted - levels) * param(3u);
}

fn modulate(levels: vec3f) -> vec3f {
  let lab = lightToLab(linear3(levels));
  let cosine = param(2u) * cos(param(3u) * RADIANS);
  let sine = param(2u) * sin(param(3u) * RADIANS);
  return encode3(labToLight(vec3f(
    lab.x * param(1u) + param(4u),
    lab.y * cosine - lab.z * sine,
    lab.y * sine + lab.z * cosine,
  )));
}

@fragment
fn fragmentMain(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let pixel = textureLoad(input0, vec2i(position.xy), 0);
  var levels = pixel.rgb * 255.0;
  switch (i32(round(param(0u)))) {
    case 0: { levels = 255.0 - levels; }
    case 1: { levels = vec3f(param(1u), param(2u), param(3u)) * levels + vec3f(param(4u), param(5u), param(6u)); }
    case 2: { levels = recomb(levels); }
    case 3: { levels = threshold(levels); }
    case 4: { levels = vec3f(encodeLight(lightGrey(levels))); }
    case 5: { levels = gamma(levels); }
    case 6: { levels = tint(levels); }
    case 7: { levels = modulate(levels); }
    default: {}
  }
  return vec4f(levels / 255.0, pixel.a);
}
`

/** A LUT in a recipe (`RenderProgram.RecipeLut`), as `lookUpColour` does it. */
export const RECIPE_LUT =
  LUT_HELPERS +
  /* wgsl */ `
@fragment
fn fragmentMain(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let pixel = textureLoad(input0, vec2i(position.xy), 0);
  let inLight = param(2u) > 0.5;
  let size = i32(round(param(1u)));
  var value = pixel.rgb;
  if (inLight) { value = toLinear(value); }
  let at = gridPosition(value);
  var found: vec3f;
  if (i32(round(param(0u))) == 1) { found = curve(at, size); } else { found = tetrahedral(at, size); }
  if (inLight) { found = toSrgb(found); }
  return vec4f(found, pixel.a);
}
`

/** A recipe step mixed over the colour before it (`RenderProgram.RecipeBlend`), as `blendOver` does it. Needs the composite's `blendChannel` before it. */
export const RECIPE_BLEND = /* wgsl */ `
@fragment
fn fragmentMain(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let here = vec2i(position.xy);
  let before = textureLoad(input0, here, 0);
  let after = textureLoad(input1, here, 0).rgb;
  let share = param(0u);
  let mode = i32(round(param(1u)));
  var blended = after;
  if (mode != 0) {
    var source = after * share;
    var below = before.rgb;
    // Dodge, burn and soft light divide or take a root, so they hold what they are given.
    if (mode == 6 || mode == 7 || mode == 9) {
      source = clamp(source, vec3f(0.0), vec3f(1.0));
      below = clamp(below, vec3f(0.0), vec3f(1.0));
    }
    blended = vec3f(
      blendChannel(mode, source.r, below.r),
      blendChannel(mode, source.g, below.g),
      blendChannel(mode, source.b, below.b),
    );
  }
  return vec4f((1.0 - share) * before.rgb + share * blended, before.a);
}
`

/** A recipe's result as an 8-bit picture (`RenderProgram.RecipeClose`). */
export const RECIPE_CLOSE = /* wgsl */ `
/** Black for a value that is not a number, as the server writes it. */
fn shown(value: f32) -> f32 {
  if (value > 0.0) { return floor(min(value, 1.0) * 255.0 + 0.5) / 255.0; }
  return 0.0;
}

@fragment
fn fragmentMain(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let pixel = textureLoad(input0, vec2i(position.xy), 0);
  return vec4f(shown(pixel.r), shown(pixel.g), shown(pixel.b), pixel.a);
}
`
