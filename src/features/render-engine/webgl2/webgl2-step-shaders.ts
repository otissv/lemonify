/**
 * The GLSL of the programs that draw Sharp steps (section 6 of the browser
 * preview to-do), kept apart from the engine's own programs.
 */

/** libvips' 8-bit sRGB arithmetic, on whole levels 0 to 255. */
export const SRGB8 = /* glsl */ `
/* Rounding half up, as libvips' VIPS_RINT and JavaScript do. */
float rint(float value) { return floor(value + 0.5); }
vec3 rint3(vec3 value) { return floor(value + 0.5); }
vec4 rint4(vec4 value) { return floor(value + 0.5); }

/* An 8-bit sRGB level as linear light, 0 to 1. */
float linear8(float level) {
  float x = level / 255.0;
  if (x <= 0.04045) return x / 12.92;
  return pow((x + 0.055) / 1.055, 2.4);
}

vec3 linear3(vec3 levels) {
  return vec3(linear8(levels.r), linear8(levels.g), linear8(levels.b));
}

float encodeLight(float light) {
  if (light <= 0.0031308) return light * 12.92 * 255.0;
  return (1.055 * pow(light, 1.0 / 2.4) - 0.055) * 255.0;
}

/* An entry of libvips' table of 256 whole levels it writes light through. */
float encodedEntry(float index) { return rint(encodeLight(min(index, 255.0) / 255.0)); }

/* Linear light as the 8-bit level libvips writes: its table, interpolated, then rounded. */
float level8(float light) {
  if (!(light > 0.0)) return 0.0;
  float place = min(light, 1.0) * 255.0;
  float index = floor(place);
  float low = encodedEntry(index);
  return rint(low + (place - index) * (encodedEntry(index + 1.0) - low));
}

vec3 level3(vec3 light) {
  return vec3(level8(light.r), level8(light.g), level8(light.b));
}

/* libvips' grey of an sRGB colour (B_W). */
float grey8(vec3 colour) {
  return level8(dot(vec3(0.2126, 0.7152, 0.0722), linear3(colour)));
}

const vec3 WHITE = vec3(95.047, 100.0, 108.883);

float labCurve(float t) {
  if (t > 0.008856) return pow(t, 1.0 / 3.0);
  return 7.787 * t + 16.0 / 116.0;
}

float labUncurve(float f) {
  float t = f * f * f;
  if (t > 0.008856) return t;
  return (f - 16.0 / 116.0) / 7.787;
}

/* Linear sRGB light as CIE Lab, D65, as libvips converts it. */
vec3 lightToLab(vec3 light) {
  vec3 xyz = 100.0 * vec3(
    dot(vec3(0.4124, 0.3576, 0.1805), light),
    dot(vec3(0.2126, 0.7152, 0.0722), light),
    dot(vec3(0.0193, 0.1192, 0.9505), light)
  );
  vec3 f = vec3(labCurve(xyz.x / WHITE.x), labCurve(xyz.y / WHITE.y), labCurve(xyz.z / WHITE.z));
  return vec3(116.0 * f.y - 16.0, 500.0 * (f.x - f.y), 200.0 * (f.y - f.z));
}

vec3 labToLight(vec3 lab) {
  float fy = (lab.x + 16.0) / 116.0;
  vec3 xyz = WHITE * vec3(labUncurve(fy + lab.y / 500.0), labUncurve(fy), labUncurve(fy - lab.z / 200.0)) / 100.0;
  return vec3(
    dot(vec3(3.240625477, -1.537207972, -0.4986285987), xyz),
    dot(vec3(-0.9689307147, 1.875756061, 0.04151752384), xyz),
    dot(vec3(0.05571012045, -0.2040210506, 1.056995942), xyz)
  );
}
`

/** The helpers of one Sharp colour step pixel by pixel (`RenderProgram.Colour`). */
export const COLOUR_HELPERS = /* glsl */ `
const float DEGREES = 57.29577951308232;

vec4 linearStep(vec4 pixel) {
  vec3 a = vec3(param(1), param(2), param(3));
  vec3 b = vec3(param(4), param(5), param(6));
  return vec4(trunc(a * pixel.rgb + b), pixel.a);
}

vec4 recomb(vec4 pixel) {
  float red = param(1) * pixel.r + param(2) * pixel.g + param(3) * pixel.b;
  float green = param(4) * pixel.r + param(5) * pixel.g + param(6) * pixel.b;
  float blue = param(7) * pixel.r + param(8) * pixel.g + param(9) * pixel.b;
  return vec4(trunc(vec3(red, green, blue)), pixel.a);
}

float atLeast(float value, float limit) {
  return value >= limit ? 255.0 : 0.0;
}

vec4 thresholdStep(vec4 pixel) {
  float limit = param(1);
  float alpha = atLeast(pixel.a, limit);
  if (param(2) > 0.5) return vec4(vec3(atLeast(grey8(pixel.rgb), limit)), alpha);
  return vec4(atLeast(pixel.r, limit), atLeast(pixel.g, limit), atLeast(pixel.b, limit), alpha);
}

float gammaLevel(float level, float darken, float brighten) {
  float darker = floor(255.0 * pow(level / 255.0, darken));
  return floor(255.0 * pow(darker / 255.0, 1.0 / brighten));
}

vec4 gammaStep(vec4 pixel) {
  float darken = param(1);
  float brighten = param(2);
  return vec4(
    gammaLevel(pixel.r, darken, brighten),
    gammaLevel(pixel.g, darken, brighten),
    gammaLevel(pixel.b, darken, brighten),
    pixel.a
  );
}

vec4 tint(vec4 pixel) {
  float lightness = lightToLab(vec3(linear8(grey8(pixel.rgb)))).x;
  float share = lightness / 100.0 - 0.5;
  float weight = 1.0 - 4.0 * share * share;
  vec3 tinted = level3(labToLight(vec3(lightness, weight * param(1), weight * param(2))));
  float strength = param(3);
  if (strength >= 1.0) return vec4(tinted, pixel.a);
  return vec4(rint3(pixel.rgb + (tinted - pixel.rgb) * strength), pixel.a);
}

vec4 modulate(vec4 pixel) {
  vec3 lab = lightToLab(linear3(pixel.rgb));
  float chroma = length(lab.yz) * param(2);
  float hue = atan(lab.z, lab.y) * DEGREES;
  if (hue < 0.0) hue += 360.0;
  float turned = (hue + param(3)) / DEGREES;
  float lightness = lab.x * param(1) + param(4);
  return vec4(level3(labToLight(vec3(lightness, chroma * cos(turned), chroma * sin(turned)))), pixel.a);
}
`

/** The body of one Sharp colour step pixel by pixel (`RenderProgram.Colour`). */
export const COLOUR = /* glsl */ `
  vec4 pixel = rint4(texelFetch(u_input0, ivec2(gl_FragCoord.xy), 0) * 255.0);
  vec4 result = pixel;
  switch (int(round(param(0)))) {
    case 0: result = vec4(255.0 - pixel.rgb, pixel.a); break;
    case 1: result = linearStep(pixel); break;
    case 2: result = recomb(pixel); break;
    case 3: result = thresholdStep(pixel); break;
    case 4: result = vec4(vec3(grey8(pixel.rgb)), pixel.a); break;
    case 5: result = gammaStep(pixel); break;
    case 6: result = tint(pixel); break;
    case 7: result = modulate(pixel); break;
    case 8: result = vec4(pixel.rgb, rint(pixel.a * param(1))); break;
    default: break;
  }
  colour = clamp(result, 0.0, 255.0) / 255.0;
`

/** The helpers of a picture moved whole pixels at a time (`RenderProgram.Move`). */
export const MOVE_HELPERS = /* glsl */ `
/* An index past either end of a side \`length\` long, brought inside as the extend mode says; -1 for the background. */
/* The place of an index in a run of \`period\`, 0 up, in whole numbers; GLSL ES leaves % of a negative number undefined. */
int wrapped(int index, int period) {
  return index >= 0 ? index % period : period - 1 - (-index - 1) % period;
}

int extended(int index, int length, int mode) {
  if (index >= 0 && index < length) return index;
  if (mode == 1) return clamp(index, 0, length - 1);
  if (mode == 2) return wrapped(index, length);
  if (mode == 3) {
    int place = wrapped(index, 2 * length);
    return place < length ? place : 2 * length - 1 - place;
  }
  return -1;
}
`

/** The body of a picture moved whole pixels at a time (`RenderProgram.Move`). */
export const MOVE = /* glsl */ `
  ivec2 here = ivec2(gl_FragCoord.xy);
  ivec2 size = ivec2(int(round(param(4))), int(round(param(5))));
  int turns = int(round(param(8)));
  ivec2 moved = turns % 2 == 1 ? size.yx : size;
  ivec2 placed = here + ivec2(int(round(param(0))), int(round(param(1))))
    - ivec2(int(round(param(2))), int(round(param(3))));
  int mode = int(round(param(11)));
  ivec2 at = ivec2(extended(placed.x, moved.x, mode), extended(placed.y, moved.y, mode));
  if (at.x < 0 || at.y < 0) {
    colour = vec4(param(12), param(13), param(14), param(15));
  } else {
    if (param(10) > 0.5) at.x = moved.x - 1 - at.x;
    if (param(9) > 0.5) at.y = moved.y - 1 - at.y;
    ivec2 source = at;
    if (turns == 1) source = ivec2(at.y, size.y - 1 - at.x);
    if (turns == 2) source = size - ivec2(1) - at;
    if (turns == 3) source = ivec2(size.x - 1 - at.y, at.x);
    ivec2 start = ivec2(int(round(param(6))), int(round(param(7))));
    colour = texelFetch(u_input0, source - start, 0);
  }
`

/** A weight a kernel picture holds (`kernelPixels`): the 32-bit float its pixel's bytes make, lowest first. */
const KERNEL_WEIGHT = /* glsl */ `
float kernelWeight(ivec2 at) {
  uvec4 bytes = uvec4(floor(texelFetch(u_input1, at, 0) * 255.0 + 0.5));
  return uintBitsToFloat(bytes.x | (bytes.y << 8u) | (bytes.z << 16u) | (bytes.w << 24u));
}
`

/** Needs ENCODING before it. */
export const CONVOLVE_HELPERS =
  KERNEL_WEIGHT +
  /* glsl */ `
/* The input picture's pixel premultiplied in whole levels, the picture's edge repeated past it. */
vec4 premultipliedLevels(ivec2 at) {
  ivec2 size = ivec2(int(round(param(9))), int(round(param(10))));
  ivec2 start = ivec2(int(round(param(7))), int(round(param(8))));
  ivec2 inside = clamp(at, ivec2(0), size - ivec2(1)) - start;
  return floor(premultiplyLevels(texelFetch(u_input0, inside, 0)) * 255.0 + 0.5);
}

/* Premultiplied levels made straight as libvips does after a float convolution: colour times the 32-bit float of 255 over alpha, none where alpha is all but 0, cut down to whole levels. */
vec4 straightLevels(vec4 levels) {
  float alpha = levels.a;
  vec3 colour = vec3(0.0);
  if (abs(alpha) >= 0.01) {
    colour = levels.rgb * unpremultiplyFactor(alpha);
  }
  return clamp(trunc(vec4(colour, alpha)), 0.0, 255.0) / 255.0;
}
`

export const CONVOLVE = /* glsl */ `
  int width = int(round(param(0)));
  int height = int(round(param(1)));
  float scale = param(2);
  bool separable = param(4) > 0.5;
  ivec2 first = ivec2(gl_FragCoord.xy) + ivec2(int(round(param(5))), int(round(param(6)))) - ivec2(width / 2, height / 2);
  vec4 sum = vec4(0.0);
  for (int row = 0; row < height; row++) {
    if (separable) {
      vec4 line = vec4(0.0);
      for (int column = 0; column < width; column++) {
        line += kernelWeight(ivec2(column, 0)) * premultipliedLevels(first + ivec2(column, row));
      }
      sum += kernelWeight(ivec2(row, 0)) * exactQuotient4(line, scale);
    } else {
      for (int column = 0; column < width; column++) {
        sum += kernelWeight(ivec2(column, row)) * premultipliedLevels(first + ivec2(column, row));
      }
    }
  }
  colour = straightLevels(exactQuotient4(sum, scale) + vec4(param(3)));
`

/** Needs ENCODING and WINDOW before it. */
export const FIXED_CONVOLVE_HELPERS = KERNEL_WEIGHT

export const FIXED_CONVOLVE = /* glsl */ `
  ivec2 here = ivec2(gl_FragCoord.xy);
  bool down = param(0) > 0.5;
  int shift = int(round(param(1)));
  int taps = int(round(param(7)));
  int first = (down ? here.y : here.x) + outputStart() - taps / 2;
  ivec4 sum = ivec4(0);
  for (int tap = 0; tap < taps; tap++) {
    ivec4 level = ivec4(floor(along(here, first + tap, down, param(2)) * 255.0 + 0.5));
    sum += int(kernelWeight(ivec2(tap, 0))) * level;
  }
  ivec4 rounded = (sum + ivec4(1 << (shift - 1))) >> shift;
  colour = encode(vec4(clamp(rounded, ivec4(0), ivec4(255))) / 255.0, param(3));
`

/** Needs ENCODING and SRGB8 before it. */
export const LABS = /* glsl */ `
/* LabS units per Lab lightness, and per a or b. */
const float LABS_LIGHTNESS = 327.67;
const float LABS_AB = 256.0;

/* A straight pixel premultiplied in whole levels, in libvips' 16-bit LabS, each part cut down to a whole number. */
vec3 labsOf(vec4 straight) {
  vec4 levels = floor(premultiplyLevels(straight) * 255.0 + 0.5);
  return trunc(lightToLab(linear3(levels.rgb)) * vec3(LABS_LIGHTNESS, LABS_AB, LABS_AB));
}

/* LabS lightness held in two bytes, high then low. */
vec4 lightnessBytes(float lightness) {
  float high = floor(lightness / 256.0);
  return vec4(high, lightness - high * 256.0, 0.0, 255.0) / 255.0;
}

int bytesLightness(vec4 texel) {
  ivec2 bytes = ivec2(floor(texel.rg * 255.0 + 0.5));
  return bytes.x * 256 + bytes.y;
}
`

export const LIGHTNESS = /* glsl */ `
  colour = lightnessBytes(labsOf(texelFetch(u_input0, ivec2(gl_FragCoord.xy), 0)).x);
`

export const LIGHTNESS_BLUR_HELPERS = KERNEL_WEIGHT

export const LIGHTNESS_BLUR = /* glsl */ `
  ivec2 here = ivec2(gl_FragCoord.xy);
  bool down = param(0) > 0.5;
  int scale = int(round(param(1)));
  int taps = int(round(param(2)));
  int start = int(round(param(4)));
  int extent = int(round(param(5)));
  int first = (down ? here.y : here.x) + int(round(param(3))) - taps / 2;
  int sum = 0;
  for (int tap = 0; tap < taps; tap++) {
    int index = clamp(first + tap, 0, extent - 1) - start;
    ivec2 at = down ? ivec2(here.x, index) : ivec2(index, here.y);
    sum += int(kernelWeight(ivec2(tap, 0))) * bytesLightness(texelFetch(u_input0, at, 0));
  }
  colour = lightnessBytes(float(sum / scale));
`

export const SHARPEN_HELPERS = /* glsl */ `
/* How much libvips' sharpen raises a lightness standing difference LabS units above its blur, in LabS units: Sharp's m1 on the flat part, m2 past x1, held between -y3 and y2. */
float sharpening(float difference) {
  float flatSlope = param(0);
  float jaggedSlope = param(1);
  float threshold = param(2);
  float along = difference / LABS_LIGHTNESS;
  float raised = along * flatSlope;
  if (along < -threshold) {
    raised = -threshold * flatSlope + (along + threshold) * jaggedSlope;
  } else if (along >= threshold) {
    raised = threshold * flatSlope + (along - threshold) * jaggedSlope;
  }
  float held = min(max(raised, -param(4)), param(3)) * LABS_LIGHTNESS;
  return sign(held) * floor(abs(held) + 0.5);
}
`

export const SHARPEN = /* glsl */ `
  ivec2 here = ivec2(gl_FragCoord.xy);
  vec4 straight = texelFetch(u_input0, here, 0);
  vec3 labs = labsOf(straight);
  float blurred = float(bytesLightness(texelFetch(u_input1, here, 0)));
  float lightness = clamp(labs.x + sharpening(labs.x - blurred), 0.0, 32767.0);
  vec3 lab = vec3(lightness / LABS_LIGHTNESS, labs.y / LABS_AB, labs.z / LABS_AB);
  vec3 levels = level3(labToLight(lab));
  colour = unpremultiplyLevels(vec4(levels, floor(straight.a * 255.0 + 0.5)) / 255.0);
`

/** The helpers of a picture looked up in a LUT (`RenderProgram.Lut`), as `applyLut` does it. */
export const LUT_HELPERS = /* glsl */ `
float tableValue(int index) {
  int width = textureSize(u_input1, 0).x;
  uvec4 bytes = uvec4(floor(texelFetch(u_input1, ivec2(index % width, index / width), 0) * 255.0 + vec4(0.5)));
  return uintBitsToFloat(bytes.x | (bytes.y << 8u) | (bytes.z << 16u) | (bytes.w << 24u));
}

vec3 tableColour(int entry) {
  return vec3(tableValue(entry * 3), tableValue(entry * 3 + 1), tableValue(entry * 3 + 2));
}

/* Where a colour falls on the grid: 0 at the domain's minimum, size - 1 at its maximum, clamped to both. */
vec3 gridPosition(vec3 value) {
  vec3 low = vec3(param(3), param(4), param(5));
  vec3 high = vec3(param(6), param(7), param(8));
  return clamp((value - low) / (high - low), 0.0, 1.0) * (param(1) - 1.0);
}

vec3 curve(vec3 at, int size) {
  vec3 result;
  for (int channel = 0; channel < 3; channel++) {
    int lower = min(int(floor(at[channel])), size - 2);
    float from = tableValue(lower * 3 + channel);
    result[channel] = from + (tableValue((lower + 1) * 3 + channel) - from) * (at[channel] - float(lower));
  }
  return result;
}

vec3 tetrahedral(vec3 at, int size) {
  ivec3 cell = min(ivec3(floor(at)), ivec3(size - 2));
  vec3 f = at - vec3(cell);
  int dr = 1;
  int dg = size;
  int db = size * size;
  int first;
  int second;
  vec3 share;
  if (f.r > f.g) {
    if (f.g > f.b) { first = dr; second = dg; share = f.rgb; }
    else if (f.r > f.b) { first = dr; second = db; share = f.rbg; }
    else { first = db; second = dr; share = f.brg; }
  } else if (f.b > f.g) { first = db; second = dg; share = f.bgr; }
  else if (f.b > f.r) { first = dg; second = db; share = f.gbr; }
  else { first = dg; second = dr; share = f.grb; }
  int low = cell.r * dr + cell.g * dg + cell.b * db;
  vec3 c0 = tableColour(low);
  vec3 c1 = tableColour(low + first);
  vec3 c2 = tableColour(low + first + second);
  vec3 c3 = tableColour(low + dr + dg + db);
  return c0 + (c1 - c0) * share.x + (c2 - c1) * share.y + (c3 - c2) * share.z;
}

vec3 toLinear(vec3 value) {
  return mix(value / 12.92, pow(max((value + 0.055) / 1.055, 0.0), vec3(2.4)), step(vec3(0.04045), value));
}

vec3 toSrgb(vec3 value) {
  return mix(value * 12.92, 1.055 * pow(max(value, 0.0), vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), value));
}
`

/** The body of a picture looked up in a LUT (`RenderProgram.Lut`). */
export const LUT = /* glsl */ `
  vec4 pixel = texelFetch(u_input0, ivec2(gl_FragCoord.xy), 0);
  bool inLight = param(2) > 0.5;
  int size = int(round(param(1)));
  vec3 at = gridPosition(inLight ? toLinear(pixel.rgb) : pixel.rgb);
  vec3 found = clamp(int(round(param(0))) == 1 ? curve(at, size) : tetrahedral(at, size), 0.0, 1.0);
  if (inLight) found = toSrgb(found);
  colour = vec4(floor(found * 255.0 + 0.5) / 255.0, pixel.a);
`

/** A step of a LUT's recipe (`RenderProgram.RecipeColour`), as `colourChange` does it, on levels of any size, 0 to 255 for a colour a picture holds. Needs SRGB8 before it. */
export const RECIPE_COLOUR_HELPERS = /* glsl */ `
const float RADIANS = 0.017453292519943295;

vec3 encode3(vec3 light) {
  return vec3(encodeLight(light.r), encodeLight(light.g), encodeLight(light.b));
}

float lightGrey(vec3 levels) {
  return dot(vec3(0.2126, 0.7152, 0.0722), linear3(levels));
}

vec3 recipeRecomb(vec3 levels) {
  return vec3(
    dot(vec3(param(1), param(2), param(3)), levels),
    dot(vec3(param(4), param(5), param(6)), levels),
    dot(vec3(param(7), param(8), param(9)), levels)
  );
}

/* A value passes when the whole level nearest it is at least the threshold. */
vec3 recipeThreshold(vec3 levels) {
  vec3 compared = param(2) > 0.5 ? vec3(encodeLight(lightGrey(levels))) : levels;
  return step(vec3(param(1) - 0.5), compared) * 255.0;
}

vec3 recipeGamma(vec3 levels) {
  vec3 shares = levels / 255.0;
  return sign(shares) * pow(abs(shares), vec3(param(1) / param(2))) * 255.0;
}

vec3 recipeTint(vec3 levels) {
  float lightness = lightToLab(vec3(lightGrey(levels))).x;
  float share = lightness / 100.0 - 0.5;
  float weight = max(0.0, 1.0 - 4.0 * share * share);
  vec3 tinted = encode3(labToLight(vec3(lightness, weight * param(1), weight * param(2))));
  return levels + (tinted - levels) * param(3);
}

vec3 recipeModulate(vec3 levels) {
  vec3 lab = lightToLab(linear3(levels));
  float cosine = param(2) * cos(param(3) * RADIANS);
  float sine = param(2) * sin(param(3) * RADIANS);
  return encode3(labToLight(vec3(
    lab.x * param(1) + param(4),
    lab.y * cosine - lab.z * sine,
    lab.y * sine + lab.z * cosine
  )));
}
`

export const RECIPE_COLOUR = /* glsl */ `
  vec4 pixel = texelFetch(u_input0, ivec2(gl_FragCoord.xy), 0);
  vec3 levels = pixel.rgb * 255.0;
  switch (int(round(param(0)))) {
    case 0: levels = 255.0 - levels; break;
    case 1: levels = vec3(param(1), param(2), param(3)) * levels + vec3(param(4), param(5), param(6)); break;
    case 2: levels = recipeRecomb(levels); break;
    case 3: levels = recipeThreshold(levels); break;
    case 4: levels = vec3(encodeLight(lightGrey(levels))); break;
    case 5: levels = recipeGamma(levels); break;
    case 6: levels = recipeTint(levels); break;
    case 7: levels = recipeModulate(levels); break;
    default: break;
  }
  colour = vec4(levels / 255.0, pixel.a);
`

/** A LUT in a recipe (`RenderProgram.RecipeLut`). Needs LUT_HELPERS before it. */
export const RECIPE_LUT = /* glsl */ `
  vec4 pixel = texelFetch(u_input0, ivec2(gl_FragCoord.xy), 0);
  bool inLight = param(2) > 0.5;
  int size = int(round(param(1)));
  vec3 at = gridPosition(inLight ? toLinear(pixel.rgb) : pixel.rgb);
  vec3 found = int(round(param(0))) == 1 ? curve(at, size) : tetrahedral(at, size);
  colour = vec4(inLight ? toSrgb(found) : found, pixel.a);
`

/** A recipe step mixed over the colour before it (`RenderProgram.RecipeBlend`), as `blendOver` does it. Needs the composite's `blendChannel` before it. */
export const RECIPE_BLEND = /* glsl */ `
  ivec2 here = ivec2(gl_FragCoord.xy);
  vec4 before = texelFetch(u_input0, here, 0);
  vec3 after = texelFetch(u_input1, here, 0).rgb;
  float share = param(0);
  int mode = int(round(param(1)));
  vec3 blended = after;
  if (mode != 0) {
    vec3 source = after * share;
    vec3 below = before.rgb;
    /* Dodge, burn and soft light divide or take a root, so they hold what they are given. */
    if (mode == 6 || mode == 7 || mode == 9) {
      source = clamp(source, 0.0, 1.0);
      below = clamp(below, 0.0, 1.0);
    }
    blended = vec3(
      blendChannel(mode, source.r, below.r),
      blendChannel(mode, source.g, below.g),
      blendChannel(mode, source.b, below.b)
    );
  }
  colour = vec4((1.0 - share) * before.rgb + share * blended, before.a);
`

/** A recipe's result as an 8-bit picture (`RenderProgram.RecipeClose`). */
export const RECIPE_CLOSE_HELPERS = /* glsl */ `
/* Black for a value that is not a number, as the server writes it. */
float shown(float value) {
  return value > 0.0 ? floor(min(value, 1.0) * 255.0 + 0.5) / 255.0 : 0.0;
}
`

export const RECIPE_CLOSE = /* glsl */ `
  vec4 pixel = texelFetch(u_input0, ivec2(gl_FragCoord.xy), 0);
  colour = vec4(shown(pixel.r), shown(pixel.g), shown(pixel.b), pixel.a);
`
