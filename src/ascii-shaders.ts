import { oklabShader } from './palette-distance'

const precision = `#version 300 es
precision highp float;
precision highp int;
`

const grid = `
uniform vec2 canvasSize;
uniform vec2 cellSize;
uniform vec2 gridRotation;
uniform vec2 gridOffset;
uniform ivec2 gridFirst;
uniform ivec2 gridCounts;
uniform int cellTextureWidth;

vec2 rotate(vec2 p, vec2 angle) {
  return vec2(dot(vec2(angle.x, -angle.y), p), dot(angle.yx, p));
}
vec2 gridToCanvas(vec2 p) {
  return rotate(p - canvasSize * 0.5, gridRotation) + canvasSize * 0.5 + gridOffset;
}
vec2 canvasToGrid(vec2 p) {
  return rotate(p - canvasSize * 0.5 - gridOffset, gridRotation * vec2(1.0, -1.0)) + canvasSize * 0.5;
}
ivec2 gridCell(int index) {
  return gridFirst + ivec2(index % gridCounts.x, index / gridCounts.x);
}
`

const readCells = `
uniform highp usampler2D cells;
uvec2 readCell(ivec2 cell) {
  ivec2 p = cell - gridFirst;
  bool inside = all(greaterThanEqual(p, ivec2(0))) && all(lessThan(p, gridCounts));
  int index = inside ? p.y * gridCounts.x + p.x : gridCounts.x * gridCounts.y;
  return texelFetch(cells, ivec2(index % cellTextureWidth, index / cellTextureWidth), 0).rg;
}
vec3 sampleRgb(uint packedColor) {
  return vec3(packedColor & 255u, (packedColor >> 8) & 255u, (packedColor >> 16) & 255u) / 255.0;
}
`

export const asciiSamplesSource = `${precision}
layout(location = 0) out uvec2 result;
uniform sampler2D source;
uniform vec2 gridLow;
uniform vec2 gridHigh;
uniform int sampling;
uniform int foregroundCount;
uniform int backgroundCount;
uniform vec3 paletteLab[32];
${grid}
${oklabShader}

float luminance(vec3 rgb) {
  // Keep the exact grayscale endpoints and the exact brightness of gray texels.
  return rgb.r == rgb.g && rgb.g == rgb.b ? rgb.r : dot(rgb, vec3(0.2126, 0.7152, 0.0722));
}
vec4 sourcePixel(ivec2 pixel) {
  return texelFetch(source, ivec2(pixel.x, textureSize(source, 0).y - 1 - pixel.y), 0);
}
vec4 premultipliedPixel(ivec2 pixel) {
  vec4 color = sourcePixel(pixel);
  return vec4(color.rgb * color.a, color.a);
}
vec3 centerColor(vec2 center, vec2 stepSize, ivec2 size) {
  vec2 p = clamp(center / stepSize - 0.5, vec2(0.0), vec2(size - 1));
  ivec2 lo = ivec2(p);
  ivec2 hi = min(lo + 1, size - 1);
  vec2 f = fract(p);
  vec4 upper = mix(premultipliedPixel(lo), premultipliedPixel(ivec2(hi.x, lo.y)), f.x);
  vec4 lower = mix(premultipliedPixel(ivec2(lo.x, hi.y)), premultipliedPixel(hi), f.x);
  vec4 color = mix(upper, lower, f.y);
  return color.a > 0.0 ? color.rgb / color.a : vec3(0.0);
}

void constrainSpan(inout vec2 span, float slope, float intercept, float halfCell) {
  if (slope == 0.0) return;
  vec2 bounds = (vec2(-halfCell, halfCell) - intercept) / slope;
  span = vec2(max(span.x, min(bounds.x, bounds.y)), min(span.y, max(bounds.x, bounds.y)));
}

vec2 sourcePosition(ivec2 pixel, vec2 stepSize) {
  return (vec2(pixel) + 0.5) * stepSize;
}
bool inCell(ivec2 pixel, ivec2 cell, vec2 stepSize) {
  return all(equal(ivec2(floor(canvasToGrid(sourcePosition(pixel, stepSize)) / cellSize)), cell));
}

vec3 cellColor(ivec2 cell) {
  vec2 gridCenter = (vec2(cell) + 0.5) * cellSize;
  vec2 halfCell = cellSize * 0.5;
  vec2 center = gridToCanvas(gridCenter);
  vec2 extent = abs(gridRotation) * halfCell.x + abs(gridRotation.yx) * halfCell.y;
  // Reject cells whose rectangles lie entirely outside the canvas. Test
  // both pairs of rectangle axes, since the grid can be rotated.
  if (any(lessThanEqual(gridCenter + halfCell, gridLow)) || any(greaterThanEqual(gridCenter - halfCell, gridHigh))
    || any(lessThanEqual(center + extent, vec2(0.0))) || any(greaterThanEqual(center - extent, canvasSize))) {
    return vec3(0.0);
  }

  ivec2 size = textureSize(source, 0);
  vec2 stepSize = canvasSize / vec2(size);
  if (sampling == 0) return centerColor(center, stepSize, size);
  // Intersect each scanline with the rotated cell. Only visit source pixels
  // in that interval instead of sweeping the cell's whole bounding box.
  vec2 rows = (center.y + vec2(-extent.y, extent.y)) / stepSize.y - 0.5;
  int firstRow = max(0, int(ceil(rows.x)));
  int endRow = min(size.y, int(floor(rows.y)) + 1);
  vec4 total = vec4(0.0);
  vec3 extreme = vec3(0.0);
  float best = sampling == 2 ? 2.0 : -1.0;
  bool intersectsPixel = false;
  for (int y = firstRow; y < endRow; y++) {
    float dy = (float(y) + 0.5) * stepSize.y - center.y;
    vec2 span = vec2(-extent.x, extent.x);
    constrainSpan(span, gridRotation.x, gridRotation.y * dy, halfCell.x);
    constrainSpan(span, -gridRotation.y, gridRotation.x * dy, halfCell.y);
    if (span.x > span.y) continue;
    vec2 columns = (center.x + span) / stepSize.x - 0.5;
    int first = max(0, int(ceil(columns.x)));
    int end = min(size.x, int(floor(columns.y)) + 1);
    if (first >= end) continue;
    if (gridRotation.x == 0.0 || gridRotation.y == 0.0) {
      // At right angles one grid axis bounds the entire scanline.
      int mid = first + (end - first) / 2;
      if (end - first > 2 && !inCell(ivec2(mid, y), cell, stepSize)) continue;
    }
    // Resolve inclusive/exclusive edge ties using the same half-open grid
    // coordinates as the background pass.
    if (!inCell(ivec2(first, y), cell, stepSize)) first++;
    if (first < end && !inCell(ivec2(end - 1, y), cell, stepSize)) end--;
    intersectsPixel = intersectsPixel || first < end;
    for (int x = first; x < end; x++) {
      vec4 pixel = sourcePixel(ivec2(x, y));
      if (sampling == 1) {
        total += vec4(pixel.rgb * pixel.a, pixel.a);
      } else if (pixel.a > 0.0) {
        float value = luminance(pixel.rgb);
        if ((sampling == 2 && value < best) || (sampling == 3 && value > best)) {
          best = value;
          extreme = pixel.rgb;
        }
      }
    }
  }
  // A small transformed cell can touch the canvas between source pixel
  // centers. Keep its sample anchored at the cell center in that case.
  if (!intersectsPixel) return centerColor(center, stepSize, size);
  if (sampling != 1) return extreme;
  return total.a > 0.0 ? total.rgb / total.a : vec3(0.0);
}

uint nearestColor(vec3 lab, int count, int start) {
  float distanceToColor = 10.0;
  uint nearest = 0u;
  for (int i = 0; i < 16; i++) {
    if (i >= count) break;
    vec3 delta = lab - paletteLab[start + i];
    float distanceSquared = dot(delta, delta);
    if (distanceSquared < distanceToColor) {
      distanceToColor = distanceSquared;
      nearest = uint(i);
    }
  }
  return nearest;
}

void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  int index = p.y * cellTextureWidth + p.x;
  int cellCount = gridCounts.x * gridCounts.y;
  if (index > cellCount) { result = uvec2(0u); return; }
  vec3 rgb = index == cellCount ? vec3(0.0) : clamp(cellColor(gridCell(index)), 0.0, 1.0);
  uvec3 bytes = uvec3(round(rgb * 255.0));
  uint packedColor = bytes.r | (bytes.g << 8) | (bytes.b << 16);
  if (foregroundCount + backgroundCount > 0) {
    vec3 lab = oklab(rgb);
    packedColor |= (nearestColor(lab, foregroundCount, 0) << 24)
      | (nearestColor(lab, backgroundCount, 16) << 28);
  }
  result = uvec2(packedColor, floatBitsToUint(luminance(rgb)));
}
`

export const asciiGlyphVertexSource = `${precision}
uniform vec2 charRotation;
uniform float charScale;
uniform vec2 glyphSize;
uniform float glyphPadding;
uniform int glyphCount;
uniform int glyphIndices[128];
uniform int mappingMode;
uniform float gammaExponent;
uniform float threshold;
uniform bool invert;
uniform int rowStride;
uniform uint seed;
uniform ivec2 glyphFirst;
uniform int glyphColumns;
uniform int foregroundMode;
uniform vec3 foregroundSolid;
uniform vec3 foregroundRgb[16];
out vec2 glyphUv;
flat out int glyphIndex;
flat out float glyphBrightness;
flat out vec3 glyphColor;

${grid}
${readCells}

uint hash(uvec2 cell) {
  uint h = cell.x * 374761393u + cell.y * 668265263u + seed * 2246822519u;
  h = (h ^ (h >> 13)) * 1274126177u;
  return h ^ (h >> 16);
}
int glyphAt(ivec2 cell, float brightness) {
  if (mappingMode == 0) {
    float tone = gammaExponent == 1.0 ? brightness : pow(brightness, gammaExponent);
    return glyphIndices[min(int(tone * float(glyphCount)), glyphCount - 1)];
  }
  if ((brightness >= threshold) == invert) return -1;
  if (mappingMode == 1) return glyphIndices[int(hash(uvec2(cell)) % uint(glyphCount))];
  int index = cell.y * rowStride + cell.x;
  int wrapped = index < 0 ? (glyphCount - (-index % glyphCount)) % glyphCount : index % glyphCount;
  return glyphIndices[wrapped];
}
void main() {
  int cellIndex = gl_VertexID / 6;
  ivec2 cell = glyphFirst + ivec2(cellIndex % glyphColumns, cellIndex / glyphColumns);
  uvec2 data = readCell(cell);
  glyphBrightness = uintBitsToFloat(data.y);
  glyphIndex = glyphAt(cell, glyphBrightness);
  if (glyphIndex < 0) { gl_Position = vec4(2.0, 2.0, 0.0, 1.0); return; }

  const int cornerIndices[6] = int[6](0, 1, 2, 2, 1, 3);
  int cornerIndex = cornerIndices[gl_VertexID % 6];
  vec2 corner = vec2(float((cornerIndex & 1) != 0), float(cornerIndex >= 2));
  glyphUv = corner;
  vec2 local = (corner - 0.5) * (1.0 + 2.0 * glyphPadding / glyphSize) * cellSize * charScale;
  vec2 p = gridToCanvas((vec2(cell) + 0.5) * cellSize + rotate(local, charRotation));
  gl_Position = vec4(p / canvasSize * vec2(2.0, -2.0) + vec2(-1.0, 1.0), 0.0, 1.0);
  glyphColor = foregroundSolid;
  if (foregroundMode == 1) glyphColor = sampleRgb(data.x);
  if (foregroundMode == 2) glyphColor = foregroundRgb[int((data.x >> 24) & 15u)];
}
`

export const asciiGlyphFragmentSource = `${precision}
uniform highp sampler2DArray glyphAtlas;
in vec2 glyphUv;
flat in int glyphIndex;
flat in float glyphBrightness;
flat in vec3 glyphColor;
out vec4 result;
void main() {
  float coverage = texture(glyphAtlas, vec3(glyphUv, float(glyphIndex))).r;
  if (coverage == 0.0) discard;
  gl_FragDepth = glyphBrightness;
  result = vec4(glyphColor, coverage);
}
`

export const asciiCompositionSource = (blendSource: string) => `${precision}
uniform sampler2D source;
uniform sampler2D glyphs;
uniform bool hasGlyphs;
uniform int foregroundMode;
uniform int backgroundMode;
uniform vec3 backgroundSolid;
uniform vec3 backgroundRgb[16];
uniform bool preserveAlpha;
uniform float opacity;
uniform int blendMode;
in vec2 uv;
out vec4 result;
${grid}
${readCells}
${blendSource}

void main() {
  vec4 base = texture(source, uv);
  vec4 glyph = hasGlyphs ? texelFetch(glyphs, ivec2(gl_FragCoord.xy), 0) : vec4(0.0);
  vec3 background = backgroundSolid;
  float backgroundAlpha = backgroundMode == 3 ? 0.0 : 1.0;
  if (backgroundMode == 1 || backgroundMode == 2) {
    vec2 p = vec2(uv.x, 1.0 - uv.y) * canvasSize;
    uint data = readCell(ivec2(floor(canvasToGrid(p) / cellSize))).x;
    background = backgroundMode == 1 ? sampleRgb(data) : backgroundRgb[int(data >> 28)];
  }

  // Transparent glyphs punch a hole through the previously drawn background.
  float foregroundAlpha = foregroundMode == 3 ? 0.0 : glyph.a;
  float bottomAlpha = backgroundAlpha * (1.0 - glyph.a);
  float alpha = foregroundAlpha + bottomAlpha;
  vec3 rgb = alpha > 0.0 ? (glyph.rgb * foregroundAlpha + background * bottomAlpha) / alpha : vec3(0.0);
  float effectAlpha = alpha * (preserveAlpha ? base.a : 1.0);
  vec3 blended = mix(rgb, blendColor(base.rgb, rgb), base.a);
  float finalAlpha = mix(base.a, effectAlpha, opacity);
  vec3 color = mix(base.rgb * base.a, blended * effectAlpha, opacity);
  result = vec4(finalAlpha > 0.0 ? color / finalAlpha : vec3(0.0), finalAlpha);
}
`
