import { blueNoiseRanks, blueNoiseSize } from './dither-blue-noise'
import { patternKinds, type Dither, type Pattern } from './dither'
import type { CanvasSize } from './editor-document'
import { paletteDefinition, oklabShader } from './palette-distance'
import { paletteColors } from './palettes'

export const ditherFragmentSource = (blendSource: string) => `#version 300 es
precision highp float;
precision highp int;

in vec2 uv;
out vec4 result;

uniform sampler2D source;
uniform highp sampler2D blueNoise;
uniform vec2 resolution;
uniform vec2 sampleScale;
uniform float opacity;
uniform int blendMode;

struct Pattern {
  int kind;
  vec2 rotation;
  vec2 cellSize;
  vec2 offset;
  bool invert;
  vec4 shape;
  vec2 phase;
};

uniform Pattern patternA;
uniform Pattern patternB;
uniform float patternMix;
uniform uint seed;
uniform float jitter;
uniform float thresholdNoise;
uniform float distortion;
uniform float distortionFrequency;
uniform int complexity;
uniform int colorMode;
uniform float gammaExponent;
uniform vec3 steps;
uniform vec3 strength;
uniform vec3 bias;
uniform int paletteCount;
uniform vec3 paletteRgb[16];
uniform vec3 paletteLab[16];

${blendSource}

uint hash(uvec2 cell, uint salt) {
  uint h = cell.x * 374761393u + cell.y * 668265263u + seed * 2246822519u + salt * 3266489917u;
  h = (h ^ (h >> 13)) * 1274126177u;
  return h ^ (h >> 16);
}

vec2 noiseVector(ivec2 cell, uint salt) {
  uint h = hash(uvec2(cell), salt);
  return vec2(h & 65535u, h >> 16) / 32767.5 - 1.0;
}

vec2 smoothNoise(vec2 p) {
  ivec2 cell = ivec2(floor(p));
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  vec2 top = mix(noiseVector(cell, 2u), noiseVector(cell + ivec2(1, 0), 2u), f.x);
  vec2 bottom = mix(noiseVector(cell + ivec2(0, 1), 2u), noiseVector(cell + ivec2(1, 1), 2u), f.x);
  return mix(top, bottom, f.y);
}

vec2 disturbedPixel(vec2 pixel) {
  vec2 position = pixel;
  if (jitter > 0.0) position += jitter * noiseVector(ivec2(pixel), 1u);
  if (distortion > 0.0) {
    vec2 p = pixel * distortionFrequency;
    float amount = distortion;
    for (int i = 0; i < 6; i++) {
      if (i >= complexity) break;
      position += amount * smoothNoise(p);
      p *= 2.0;
      amount *= 0.5;
    }
  }
  return position;
}

float bayerThreshold(ivec2 cell, int size) {
  int rank = 0;
  for (int bit = 0; bit < 4; bit++) {
    if ((1 << bit) >= size) break;
    int x = (cell.x >> bit) & 1;
    int y = (cell.y >> bit) & 1;
    rank = rank * 4 + (x ^ y) * 2 + y;
  }
  return (float(rank) + 0.5) / float(size * size);
}

float checkerThreshold(vec2 p, float blockSize, float spread, int subdivision) {
  ivec2 block = ivec2(floor(p / blockSize));
  float base = 0.25 + 0.5 * float((block.x + block.y) & 1);
  if (spread == 0.0) return base;
  ivec2 local = ivec2(floor(mod(p, blockSize)));
  return base + (bayerThreshold(local, subdivision) - 0.5) * spread * 0.5;
}

float lineThreshold(float y, float spacing) {
  return abs(2.0 * fract(y / spacing) - 1.0);
}

float profileThreshold(float threshold, int profile) {
  if (profile == 1) return smoothstep(0.0, 1.0, threshold);
  if (profile == 2) return sqrt(threshold);
  return threshold;
}

float hatchThreshold(vec2 p, float spacing, vec2 angle, float balance) {
  float first = lineThreshold(p.y, spacing);
  float second = lineThreshold(dot(p, vec2(-angle.y, angle.x)), spacing);
  // The first stroke family starts in the highlights. Balance raises the
  // tone at which the second family starts to darken the gaps.
  return max(first, second * mix(0.1, 0.9, balance));
}

float roundedRectangle(vec2 p, vec2 halfExtent, float radius) {
  vec2 q = p - halfExtent + radius;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - radius;
}

float crossThreshold(vec2 p, float armLength, float thickness, float roundness) {
  vec2 local = abs(fract((p + 0.5) / 8.0) * 2.0 - 1.0);
  float halfLength = 0.3 + 0.65 * armLength;
  float halfWidth = 0.05 + (0.15 + 0.2 * armLength) * thickness;
  float radius = halfWidth * roundness;
  float distanceToCross = min(
    roundedRectangle(local, vec2(halfLength, halfWidth), radius),
    roundedRectangle(local, vec2(halfWidth, halfLength), radius)
  );
  return clamp(0.68 - distanceToCross * 0.65, 0.0, 1.0);
}

float dotThreshold(vec2 p, float clusterSize, bool staggered, float roundness) {
  if (staggered && mod(floor(p.y / clusterSize), 2.0) != 0.0) p.x += clusterSize * 0.5;
  float center = floor(clusterSize / 2.0);
  vec2 local = abs(floor(mod(p, clusterSize)) - center) / center;
  float squareDistance = max(local.x, local.y);
  float roundDistance = length(local) * 0.70710678;
  return 0.98 - 0.96 * mix(squareDistance, roundDistance, roundness);
}

float waveShape(float phase, int waveform) {
  float t = fract(phase);
  if (waveform == 1) return 1.0 - 4.0 * abs(t - 0.5);
  if (waveform == 2) return 2.0 * t - 1.0;
  if (waveform == 3) return t < 0.5 ? -1.0 : 1.0;
  return sin(t * 6.28318530718);
}

float waveThreshold(vec2 p, float spacing, float amplitude, float frequency, int waveform, vec2 phase) {
  if (amplitude == 0.0) return lineThreshold(p.y, spacing);
  float row = floor(p.y / spacing + 0.5);
  float offset = waveShape(p.x / spacing * frequency + phase.x + row * phase.y, waveform);
  return lineThreshold(p.y - offset * amplitude * spacing * 0.25, spacing);
}

float blueNoiseThreshold(ivec2 cell) {
  // Change the phase and orientation per tile to break up obvious repeats.
  // Each phase samples the same toroidal, spectrally blue rank distribution.
  const int shift = 7;
  const int mask = ${blueNoiseSize - 1};
  uint h = hash(uvec2(cell >> shift), 3u);
  ivec2 p = cell & mask;
  if ((h & (1u << 14)) != 0u) p = p.yx;
  if ((h & (1u << 15)) != 0u) p.x = mask - p.x;
  if ((h & (1u << 16)) != 0u) p.y = mask - p.y;
  p = (p + ivec2(h & uint(mask), (h >> shift) & uint(mask))) & mask;
  return (texelFetch(blueNoise, p, 0).r * 255.0 + 0.5) / 256.0;
}

float patternThreshold(Pattern pattern, vec2 position) {
  vec2 angle = pattern.rotation;
  vec2 p = (mat2(angle.x, -angle.y, angle.y, angle.x) * (position - pattern.offset)) / pattern.cellSize;
  vec4 shape = pattern.shape;
  float threshold;
  switch (pattern.kind) {
    case 0: threshold = bayerThreshold(ivec2(floor(p)), int(shape.x)); break;
    case 1: threshold = checkerThreshold(p, shape.x, shape.y, int(shape.z)); break;
    case 2: threshold = profileThreshold(lineThreshold(p.y, shape.x), int(shape.y)); break;
    case 3: threshold = hatchThreshold(p, shape.x, shape.yz, shape.w); break;
    case 4: threshold = crossThreshold(p, shape.x, shape.y, shape.z); break;
    case 5: threshold = dotThreshold(p, shape.x, shape.y != 0.0, shape.z); break;
    case 6: threshold = waveThreshold(p, shape.x, shape.y, shape.z, int(shape.w), pattern.phase); break;
    default: threshold = blueNoiseThreshold(ivec2(floor(p))); break;
  }
  return pattern.invert ? 1.0 - threshold : threshold;
}

float ditherThreshold(vec2 pixel) {
  vec2 position = disturbedPixel(pixel);
  float threshold;
  if (patternMix == 1.0) threshold = patternThreshold(patternB, position);
  else {
    threshold = patternThreshold(patternA, position);
    if (patternMix > 0.0) {
      threshold = mix(threshold, patternThreshold(patternB, position), patternMix);
    }
  }
  if (thresholdNoise > 0.0) {
    float noise = float(hash(uvec2(pixel), 4u)) / 4294967295.0;
    threshold = clamp(threshold + (noise - 0.5) * thresholdNoise, 0.0, 1.0);
  }
  return threshold;
}

${oklabShader}

vec3 quantizePalette(vec3 color, float threshold) {
  vec3 lab = oklab(color);
  float nearestDistance = 10.0;
  float secondDistance = 10.0;
  int nearest = 0;
  int second = 0;
  // CPU order is ascending RGB. Keeping the first entry at equal distance
  // makes ties independent of the palette's display order.
  for (int i = 0; i < 16; i++) {
    if (i >= paletteCount) break;
    vec3 delta = lab - paletteLab[i];
    float distanceSquared = dot(delta, delta);
    if (distanceSquared < nearestDistance) {
      secondDistance = nearestDistance;
      second = nearest;
      nearestDistance = distanceSquared;
      nearest = i;
    } else if (distanceSquared < secondDistance) {
      secondDistance = distanceSquared;
      second = i;
    }
  }
  if (strength.x == 0.0 || nearestDistance <= 1e-12 || paletteCount == 1) return paletteRgb[nearest];
  float distance = sqrt(nearestDistance);
  float towardSecond = distance / (distance + sqrt(secondDistance));
  bool nearestIsLighter = paletteLab[nearest].x > paletteLab[second].x;
  float fraction = nearestIsLighter ? 1.0 - towardSecond : towardSecond;
  float adjusted = fraction + strength.x * (0.5 - threshold) + bias.x;
  bool chooseLighter = adjusted == 0.5 ? nearestIsLighter : adjusted > 0.5;
  return paletteRgb[chooseLighter == nearestIsLighter ? nearest : second];
}

vec3 quantizeChannels(vec3 color, float threshold) {
  vec3 shift = 0.5 + strength * (0.5 - threshold) + bias;
  vec3 quantized = clamp(floor(color * steps + shift) / steps, 0.0, 1.0);
  // The legacy grayscale coefficients and RGB endpoints remain exact at
  // every strength and bias, even when the shifted quantizer would clip them.
  quantized = mix(quantized, vec3(0.0), lessThanEqual(color, vec3(0.0)));
  return mix(quantized, vec3(1.0), greaterThanEqual(color, vec3(1.0)));
}

void main() {
  vec4 base = texture(source, uv);
  vec3 color = clamp(base.rgb, 0.0, 1.0);
  if (gammaExponent != 1.0) color = pow(color, vec3(gammaExponent));
  if (colorMode == 0) {
    float luminance = all(equal(base.rgb, vec3(1.0))) ? 1.0 : dot(color, vec3(0.2126, 0.7152, 0.0722));
    color = vec3(luminance);
  }

  // Floor the fragment center to the canvas pixel, with Y running downward.
  // This anchors the default 4×4 Bayer lattice exactly as in 0.3.
  vec2 position = gl_FragCoord.xy * sampleScale;
  vec2 pixel = floor(vec2(position.x, resolution.y - position.y));
  float threshold = any(greaterThan(strength, vec3(0.0))) ? ditherThreshold(pixel) : 0.5;
  vec3 quantized = colorMode == 2 ? quantizePalette(color, threshold) : quantizeChannels(color, threshold);
  result = vec4(mix(base.rgb, blendColor(base.rgb, quantized), opacity), base.a);
}
`

const rotation = (degrees: number): [number, number] => {
  const normalized = degrees % 360
  if (normalized === 0) return [1, 0]
  if (normalized === 90) return [0, 1]
  if (normalized === 180) return [-1, 0]
  if (normalized === 270) return [0, -1]
  const radians = normalized * Math.PI / 180
  return [Math.cos(radians), Math.sin(radians)]
}

const patternShape = (pattern: Pattern): [number, number, number, number] => {
  switch (pattern.kind) {
    case 'bayer': return [pattern.matrix, 0, 0, 0]
    case 'checkerboard': {
      const subdivision = 2 ** Math.ceil(Math.log2(pattern.blockSize))
      return [pattern.blockSize, pattern.spread / 100, subdivision, 0]
    }
    case 'lines': return [pattern.spacing, ['linear', 'smooth', 'sharp'].indexOf(pattern.profile), 0, 0]
    case 'crosshatch': return [pattern.hatchSpacing, ...rotation(pattern.angle), pattern.balance / 100]
    case 'cross': return [pattern.armLength / 100, pattern.thickness / 100, pattern.roundness / 100, 0]
    case 'dots': return [pattern.clusterSize, Number(pattern.arrangement === 'staggered'), pattern.dotRoundness / 100, 0]
    case 'wave': return [
      pattern.waveSpacing, pattern.amplitude / 100, pattern.frequency,
      ['sine', 'triangle', 'sawtooth', 'square'].indexOf(pattern.waveform),
    ]
    case 'blue-noise': return [0, 0, 0, 0]
  }
}

export function createDitherUniforms(gl: WebGL2RenderingContext, program: WebGLProgram) {
  const locations = new Map<string, WebGLUniformLocation | null>()
  const uniform = (name: string) => {
    if (!locations.has(name)) locations.set(name, gl.getUniformLocation(program, name))
    return locations.get(name) ?? null
  }

  const setPattern = (name: string, pattern: Pattern) => {
    gl.uniform1i(uniform(`${name}.kind`), patternKinds.indexOf(pattern.kind))
    gl.uniform2f(uniform(`${name}.rotation`), ...rotation(pattern.rotation))
    gl.uniform2f(uniform(`${name}.cellSize`), pattern.scale * pattern.aspect, pattern.scale)
    gl.uniform2f(uniform(`${name}.offset`), pattern.offsetX, pattern.offsetY)
    gl.uniform1i(uniform(`${name}.invert`), Number(pattern.invert))
    gl.uniform4f(uniform(`${name}.shape`), ...patternShape(pattern))
    if (pattern.kind === 'wave') {
      gl.uniform2f(uniform(`${name}.phase`), (pattern.phase % 360) / 360, (pattern.phaseShift % 360) / 360)
    }
  }

  let blueNoiseTexture: WebGLTexture | null = null
  const allocateBlueNoise = () => {
    const texture = gl.createTexture()
    if (!texture) throw new Error('无法分配蓝噪声纹理。')
    gl.activeTexture(gl.TEXTURE2)
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, blueNoiseSize, blueNoiseSize, 0, gl.RED, gl.UNSIGNED_BYTE, blueNoiseRanks())
    gl.activeTexture(gl.TEXTURE0)
    if (gl.getError() !== gl.NO_ERROR) {
      gl.deleteTexture(texture)
      throw new Error('无法上传蓝噪声纹理。')
    }
    blueNoiseTexture = texture
  }

  let uploadedPalette: string | null = null
  return {
    apply(dither: Dither, size: CanvasSize, sampleScale: [number, number], opacity: number, blendMode: number) {
      gl.useProgram(program)
      gl.uniform1i(uniform('source'), 0)
      gl.uniform2f(uniform('resolution'), size.width, size.height)
      gl.uniform2f(uniform('sampleScale'), ...sampleScale)
      gl.uniform1f(uniform('opacity'), opacity)
      gl.uniform1i(uniform('blendMode'), blendMode)

      const mix = dither.dual ? dither.mix / 100 : 0
      if (mix < 1) setPattern('patternA', dither.a)
      if (mix > 0) setPattern('patternB', dither.b)
      gl.uniform1f(uniform('patternMix'), mix)
      const usesBlueNoise = (mix < 1 && dither.a.kind === 'blue-noise') || (mix > 0 && dither.b.kind === 'blue-noise')
      if (usesBlueNoise && !blueNoiseTexture) allocateBlueNoise()
      gl.uniform1i(uniform('blueNoise'), usesBlueNoise ? 2 : 0)

      gl.uniform1ui(uniform('seed'), dither.seed)
      // Both slots receive one canvas-space field even when Mix or Scale
      // changes. Full Jitter moves up to one default base unit (two pixels).
      gl.uniform1f(uniform('jitter'), dither.jitter / 50)
      gl.uniform1f(uniform('thresholdNoise'), dither.noise / 100)
      // Normalize the octave weights so Complexity doesn't raise the
      // maximum displacement of 32 canvas pixels.
      const octaveWeight = 2 * (1 - 0.5 ** dither.complexity)
      gl.uniform1f(uniform('distortion'), dither.distortion * 0.32 / octaveWeight)
      gl.uniform1f(uniform('distortionFrequency'), dither.frequency / 96)
      gl.uniform1i(uniform('complexity'), dither.complexity)
      gl.uniform1f(uniform('gammaExponent'), 1 / dither.gamma)

      if (dither.mode === 'palette') {
        gl.uniform1i(uniform('colorMode'), 2)
        gl.uniform3f(uniform('strength'), dither.paletteStrength / 100, 0, 0)
        gl.uniform3f(uniform('bias'), dither.paletteBias / 200, 0, 0)
        const { key, count, rgb, lab } = paletteDefinition(paletteColors(dither))
        if (key !== uploadedPalette) {
          gl.uniform1i(uniform('paletteCount'), count)
          gl.uniform3fv(uniform('paletteRgb[0]'), rgb)
          gl.uniform3fv(uniform('paletteLab[0]'), lab)
          uploadedPalette = key
        }
      } else {
        const monochrome = dither.mode === 'monochrome'
        const shared = monochrome ? dither.mono : dither.rgb
        const [red, green, blue] = monochrome || dither.linked ? [shared, shared, shared] : [dither.red, dither.green, dither.blue]
        gl.uniform1i(uniform('colorMode'), monochrome ? 0 : 1)
        gl.uniform3f(uniform('steps'), red.levels - 1, green.levels - 1, blue.levels - 1)
        gl.uniform3f(uniform('strength'), red.strength / 100, green.strength / 100, blue.strength / 100)
        gl.uniform3f(uniform('bias'), red.bias / 200, green.bias / 200, blue.bias / 200)
      }
    },
    dispose() {
      gl.deleteTexture(blueNoiseTexture)
    },
  }
}
