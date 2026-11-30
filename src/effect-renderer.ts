import { blendModes, type EditorDocumentState, type EffectLayer, type MeshPoint } from './editor-document'

const imagePass = 10
// Bilinear sampling covers two source texels per axis. Use mipmaps for
// wider footprints, keeping the original interpolation at smaller reductions.
const minificationScale = 0.5
const vertexSource = `#version 300 es
out vec2 uv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  uv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`

const fragmentSource = `#version 300 es
precision highp float;
precision highp int;
in vec2 uv;
out vec4 result;
uniform sampler2D source;
uniform sampler2D secondary;
uniform float blurRadius;
uniform vec2 blurAxis;
uniform vec2 resolution;
uniform int effect;
uniform float dotSize;
uniform int dotShape;
uniform float angle;
uniform float contrast;
uniform float intensity;
uniform vec3 shadows;
uniform vec3 midtones;
uniform vec3 highlights;
uniform float grainSize;
uniform bool colored;
uniform uint seed;
uniform float opacity;
uniform int blendMode;
uniform int pointCount;
uniform vec2 pointPositions[5];
uniform vec3 pointColors[5];
uniform float meshBlur;
uniform bool stretchVertical;
uniform float stretchDistance;
uniform float stretchDensity;
uniform bool ditherMonochrome;
uniform int ditherLevels;
uniform int ditherSize;
uniform vec2 rgbOffset;
uniform vec2 imagePosition;
uniform float imageScale;
uniform bool imageMinified;

float randomValue(uvec2 cell, uint channel) {
  uint h = cell.x * 374761393u + cell.y * 668265263u + seed * 2246822519u + channel * 3266489917u;
  h = (h ^ (h >> 13)) * 1274126177u;
  h = h ^ (h >> 16);
  return float(h) / 4294967295.0;
}
float softLight(float b, float s) {
  float d = b <= 0.25 ? ((16.0 * b - 12.0) * b + 4.0) * b : sqrt(b);
  return s <= 0.5 ? b - (1.0 - 2.0 * s) * b * (1.0 - b) : b + (2.0 * s - 1.0) * (d - b);
}
float blend(float b, float s) {
  if (blendMode == 1) return b * s;
  if (blendMode == 2) return b + s - b * s;
  if (blendMode == 3) return b <= 0.5 ? 2.0 * b * s : 1.0 - 2.0 * (1.0 - b) * (1.0 - s);
  if (blendMode == 4) return softLight(b, s);
  if (blendMode == 5) return s <= 0.5 ? 2.0 * b * s : 1.0 - 2.0 * (1.0 - b) * (1.0 - s);
  if (blendMode == 6) return b == 0.0 ? 0.0 : (s >= 1.0 ? 1.0 : min(1.0, b / (1.0 - s)));
  if (blendMode == 7) return abs(b - s);
  return s;
}
vec3 blendColor(vec3 base, vec3 color) {
  return vec3(blend(base.r, color.r), blend(base.g, color.g), blend(base.b, color.b));
}
vec4 premultipliedTexel(sampler2D image, ivec2 pixel) {
  vec4 color = texelFetch(image, pixel, 0);
  return vec4(color.rgb * color.a, color.a);
}
vec4 samplePremultiplied(sampler2D image, vec2 pixel) {
  ivec2 edge = textureSize(image, 0) - ivec2(1);
  vec2 clamped = clamp(pixel, vec2(0.0), vec2(edge));
  ivec2 low = ivec2(floor(clamped));
  ivec2 high = min(low + ivec2(1), edge);
  vec2 fraction = fract(clamped);
  vec4 bottom = mix(premultipliedTexel(image, low), premultipliedTexel(image, ivec2(high.x, low.y)), fraction.x);
  vec4 top = mix(premultipliedTexel(image, ivec2(low.x, high.y)), premultipliedTexel(image, high), fraction.x);
  return mix(bottom, top, fraction.y);
}
vec3 offsetColor(vec2 pixel) {
  vec4 color = samplePremultiplied(source, pixel);
  return color.a > 0.0 ? color.rgb / color.a : vec3(0.0);
}
vec4 compositeImage(vec4 base) {
  // Clip and weight coverage in top-left canvas coordinates. Sample the
  // center of the covered area so layers thinner than a pixel still contribute.
  vec2 center = vec2(gl_FragCoord.x, resolution.y - gl_FragCoord.y);
  vec2 size = vec2(textureSize(secondary, 0));
  vec2 low = max(center - vec2(0.5), imagePosition);
  vec2 high = min(center + vec2(0.5), imagePosition + size * imageScale);
  vec2 extent = max(high - low, vec2(0.0));
  float coverage = extent.x * extent.y;
  if (coverage == 0.0) return base;
  vec2 position = ((low + high) * 0.5 - imagePosition) / imageScale;
  // The uploaded texture is flipped.
  vec2 pixel = vec2(position.x, size.y - position.y) - vec2(0.5);
  vec4 image = imageMinified
    ? textureLod(secondary, (pixel + vec2(0.5)) / size, -log2(imageScale))
    : samplePremultiplied(secondary, pixel);
  float effectiveOpacity = opacity * coverage;
  float sourceAlpha = image.a * effectiveOpacity;
  if (sourceAlpha == 0.0) return base;
  float alpha = sourceAlpha + base.a * (1.0 - sourceAlpha);
  // Only the overlap between the two images uses the blend function.
  vec3 rgb = base.rgb * base.a * (1.0 - sourceAlpha)
    + image.rgb * effectiveOpacity * (1.0 - base.a)
    + blendColor(base.rgb, image.rgb / image.a) * sourceAlpha * base.a;
  return vec4(rgb / alpha, alpha);
}
void main() {
  vec4 base = texture(source, uv);
  if (effect == 0) { result = base; return; }
  if (effect == ${imagePass}) { result = compositeImage(base); return; }
  if (effect == 6) {
    if (blurRadius == 0.0) { result = base; return; }
    vec4 total = vec4(0.0);
    float weights = 0.0;
    float sigma = max(blurRadius / 3.0, 0.25);
    // Separable Gaussian, truncated at three sigma. Weight premultiplied
    // color so transparent pixels cannot introduce dark fringes.
    for (int i = -64; i <= 64; i++) {
      if (abs(float(i)) > ceil(blurRadius)) continue;
      float weight = exp(-float(i * i) / (2.0 * sigma * sigma));
      vec4 sampleColor = texture(source, uv + blurAxis * float(i) / resolution);
      total += vec4(sampleColor.rgb * sampleColor.a, sampleColor.a) * weight;
      weights += weight;
    }
    result = vec4(total.a > 0.0 ? total.rgb / total.a : vec3(0.0), total.a / weights);
    return;
  }
  vec3 effected;
  float effectAlpha = base.a;
  if (effect == 7) {
    vec4 blurredColor = texture(secondary, uv);
    effected = blurredColor.rgb;
    effectAlpha = blurredColor.a;
  } else if (effect == 8) {
    const float bayer4x4[16] = float[16](
      0.0, 8.0, 2.0, 10.0,
      12.0, 4.0, 14.0, 6.0,
      3.0, 11.0, 1.0, 9.0,
      15.0, 7.0, 13.0, 5.0
    );
    // The framebuffer is image-sized. Flip its origin to anchor the tile at the top left.
    ivec2 pixel = ivec2(gl_FragCoord.x, resolution.y - gl_FragCoord.y);
    ivec2 cell = (pixel / ditherSize) % 4;
    float threshold = (bayer4x4[cell.y * 4 + cell.x] + 0.5) / 16.0;
    vec3 color = ditherMonochrome ? vec3(dot(base.rgb, vec3(0.2126, 0.7152, 0.0722))) : base.rgb;
    float steps = float(ditherLevels - 1);
    effected = floor(clamp(color, 0.0, 1.0) * steps + (1.0 - threshold)) / steps;
  } else if (effect == 1) {
    uvec2 cell = uvec2(floor(uv * resolution / grainSize));
    float mono = randomValue(cell, 0u);
    vec3 grain = colored ? vec3(mono, randomValue(cell, 1u), randomValue(cell, 2u)) : vec3(mono);
    effected = clamp(base.rgb + (grain - 0.5) * intensity, 0.0, 1.0);
  } else if (effect == 9) {
    effected = base.rgb;
    if (any(notEqual(rgbOffset, vec2(0.0)))) {
      // Texel centers are half-integers in fragment coordinates.
      vec2 pixel = gl_FragCoord.xy - vec2(0.5);
      effected.r = offsetColor(pixel - rgbOffset).r;
      effected.b = offsetColor(pixel + rgbOffset).b;
    }
  } else if (effect == 5) {
    // Repeat one source pixel along randomly selected image-space strips.
    // A fixed strip width keeps the pattern stable when distance changes.
    vec2 pixel = uv * resolution;
    float across = stretchVertical ? pixel.x : pixel.y;
    float along = stretchVertical ? pixel.y : pixel.x;
    float extent = stretchVertical ? resolution.y : resolution.x;
    uvec2 strip = uvec2(uint(floor(across / 4.0)), 0u);
    float anchor = floor(randomValue(strip, 1u) * (extent - 1.0)) + 0.5;
    float sign = randomValue(strip, 2u) < 0.5 ? -1.0 : 1.0;
    float offset = (along - anchor) * sign;
    vec2 sampleUv = uv;
    if (stretchDensity > 0.0 && randomValue(strip, 0u) <= stretchDensity && offset >= 0.0 && offset < stretchDistance) {
      if (stretchVertical) sampleUv.y = anchor / resolution.y;
      else sampleUv.x = anchor / resolution.x;
    }
    effected = texture(source, sampleUv).rgb;
  } else if (effect == 4) {
    vec3 total = vec3(0.0);
    float weights = 0.0;
    // Top-left normalized document coordinates, with isotropic image-space distance.
    vec2 position = vec2(uv.x, 1.0 - uv.y);
    vec2 aspect = resolution / max(resolution.x, resolution.y);
    for (int i = 0; i < 5; i++) {
      if (i >= pointCount) break;
      vec2 delta = (position - pointPositions[i]) * aspect;
      float weight = pow(dot(delta, delta) + 0.002 + meshBlur * 0.15, -2.0);
      total += pointColors[i] * weight;
      weights += weight;
    }
    effected = total / weights;
  } else if (effect == 3) {
    float luminance = clamp(dot(base.rgb, vec3(0.2126, 0.7152, 0.0722)), 0.0, 1.0);
    vec3 mapped = luminance <= 0.5 ? mix(shadows, midtones, luminance * 2.0) : mix(midtones, highlights, (luminance - 0.5) * 2.0);
    effected = mix(base.rgb, mapped, intensity);
  } else {
    float c = cos(angle), s = sin(angle);
    mat2 rotation = mat2(c, s, -s, c);
    vec2 grid = rotation * (uv * resolution) / dotSize;
    vec2 center = transpose(rotation) * ((floor(grid) + 0.5) * dotSize);
    vec4 sampleColor = texture(source, center / resolution);
    // Transparent surroundings act as paper, while original alpha stays intact.
    float luminance = dot(mix(vec3(1.0), sampleColor.rgb, sampleColor.a), vec3(0.2126, 0.7152, 0.0722));
    float ink = 1.0 - clamp((luminance - 0.5) * contrast + 0.5, 0.0, 1.0);
    vec2 local = abs(fract(grid) - 0.5);
    float distanceToCenter = dotShape == 1 ? max(local.x, local.y) : dotShape == 2 ? local.x + local.y : length(local);
    float radius = dotShape == 1 ? 0.5 * sqrt(ink) : dotShape == 2 ? sqrt(ink * 0.5) : sqrt(ink / 3.14159265);
    float edge = max(fwidth(distanceToCenter), 0.0001);
    float coverage = smoothstep(radius - edge * 0.5, radius + edge * 0.5, distanceToCenter);
    if (ink <= 0.0) coverage = 1.0;
    if (ink >= 1.0) coverage = 0.0;
    effected = vec3(coverage);
  }
  vec3 blended = blendColor(base.rgb, effected);
  if (effect == 7) {
    float alpha = mix(base.a, effectAlpha, opacity);
    vec3 color = mix(base.rgb * base.a, mix(effected, blended, base.a) * effectAlpha, opacity);
    result = vec4(alpha > 0.0 ? color / alpha : vec3(0.0), alpha);
    return;
  }
  result = vec4(mix(base.rgb, blended, opacity), base.a);
}`

/** Runs every visible layer through the same composition pass, in document order. */
export function createEffectRenderer() {
  const canvas = document.createElement('canvas')
  const gl = canvas.getContext('webgl2', { premultipliedAlpha: false, preserveDrawingBuffer: true })
  if (!gl) throw new Error('无法启动 WebGL 2 图像处理，请检查浏览器硬件加速设置。')
  const shaders: WebGLShader[] = []
  const textures: WebGLTexture[] = []
  const framebuffers: WebGLFramebuffer[] = []
  const imageTextures = {
    straight: new Map<HTMLCanvasElement, WebGLTexture>(),
    minified: new Map<HTMLCanvasElement, WebGLTexture>(),
  }
  const textureMode = (scale: number) => scale < minificationScale ? 'minified' : 'straight'
  let program: WebGLProgram | null = null
  const allocateTexture = () => {
    const texture = gl.createTexture()
    if (!texture) throw new Error('无法分配图像纹理。')
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    return texture
  }
  const dispose = () => {
    for (const cache of Object.values(imageTextures)) {
      cache.forEach((texture) => gl.deleteTexture(texture))
      cache.clear()
    }
    textures.forEach((texture) => gl.deleteTexture(texture))
    framebuffers.forEach((framebuffer) => gl.deleteFramebuffer(framebuffer))
    shaders.forEach((shader) => gl.deleteShader(shader))
    gl.deleteProgram(program)
    gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
  try {
    for (const [type, source] of [[gl.VERTEX_SHADER, vertexSource], [gl.FRAGMENT_SHADER, fragmentSource]] as const) {
      const shader = gl.createShader(type)
      if (!shader) throw new Error('无法创建图像处理程序。')
      shaders.push(shader)
      gl.shaderSource(shader, source)
      gl.compileShader(shader)
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) || 'Shader 编译失败。')
    }
    program = gl.createProgram()
    if (!program) throw new Error('无法创建图像处理程序。')
    shaders.forEach((shader) => gl.attachShader(program!, shader))
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) || 'Shader 链接失败。')
    // Two accumulation targets and two Gaussian scratch targets.
    for (let index = 0; index < 4; index++) {
      textures.push(allocateTexture())
      const framebuffer = gl.createFramebuffer()
      if (!framebuffer) throw new Error('无法分配效果画布。')
      framebuffers.push(framebuffer)
    }
  } catch (error) { dispose(); throw error }
  const uniform = (name: string) => gl.getUniformLocation(program!, name)
  const bindSecondary = (texture: WebGLTexture) => {
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.uniform1i(uniform('secondary'), 1)
    gl.activeTexture(gl.TEXTURE0)
  }
  const imageTexture = (pixels: HTMLCanvasElement, mode: keyof typeof imageTextures) => {
    const cache = imageTextures[mode]
    const cached = cache.get(pixels)
    if (cached) return cached
    const texture = allocateTexture()
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
    // Mipmap generation must average premultiplied colors alongside alpha.
    // The straight texture still lets unchanged full-canvas originals enter the effect chain directly.
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, mode === 'minified')
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
    if (mode === 'minified') {
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
      gl.generateMipmap(gl.TEXTURE_2D)
    }
    if (gl.getError() !== gl.NO_ERROR) {
      gl.deleteTexture(texture)
      throw new Error('无法上传图像纹理，请尝试较小图片。')
    }
    cache.set(pixels, texture)
    return texture
  }
  const effectPasses = { noise: 1, halftone: 2, 'color-map': 3, 'mesh-gradient': 4, 'pixel-stretch': 5, 'ordered-dither': 8, 'rgb-channel-offset': 9 }
  const configureEffect = (layer: EffectLayer, current: WebGLTexture) => {
    if (layer.type === 'gaussian-blur') {
      gl.uniform1i(uniform('effect'), 6)
      gl.uniform1f(uniform('blurRadius'), Number(layer.parameters.radius))
      // Scratch targets preserve the layer input for its single composition.
      for (let axis = 0; axis < 2; axis++) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffers[axis + 2])
        gl.bindTexture(gl.TEXTURE_2D, axis === 0 ? current : textures[2])
        gl.uniform2f(uniform('blurAxis'), axis === 0 ? 1 : 0, axis === 1 ? 1 : 0)
        gl.drawArrays(gl.TRIANGLES, 0, 3)
      }
      bindSecondary(textures[3])
      gl.uniform1i(uniform('effect'), 7)
      return
    }
    gl.uniform1i(uniform('effect'), effectPasses[layer.type])
    if (layer.type === 'ordered-dither') {
      gl.uniform1i(uniform('ditherMonochrome'), layer.parameters.mode === 'monochrome' ? 1 : 0)
      gl.uniform1i(uniform('ditherLevels'), Number(layer.parameters.levels))
      gl.uniform1i(uniform('ditherSize'), Number(layer.parameters.size))
    } else if (layer.type === 'rgb-channel-offset') {
      const radians = (Number(layer.parameters.direction) % 360) * Math.PI / 180
      const distance = Number(layer.parameters.distance)
      // Canvas angles increase clockwise. Framebuffer Y increases upward.
      gl.uniform2f(uniform('rgbOffset'), Math.cos(radians) * distance, -Math.sin(radians) * distance)
    } else if (layer.type === 'pixel-stretch') {
      gl.uniform1i(uniform('stretchVertical'), layer.parameters.direction === 'vertical' ? 1 : 0)
      gl.uniform1f(uniform('stretchDistance'), Number(layer.parameters.distance))
      gl.uniform1f(uniform('stretchDensity'), Number(layer.parameters.density))
      gl.uniform1ui(uniform('seed'), Number(layer.parameters.seed))
    } else if (layer.type === 'mesh-gradient') {
      const points = layer.parameters.points as readonly MeshPoint[]
      gl.uniform1i(uniform('pointCount'), points.length)
      gl.uniform1f(uniform('meshBlur'), Number(layer.parameters.blur))
      points.forEach((point, index) => {
        gl.uniform2f(uniform(`pointPositions[${index}]`), point.x, point.y)
        gl.uniform3f(uniform(`pointColors[${index}]`), parseInt(point.color.slice(1, 3), 16) / 255, parseInt(point.color.slice(3, 5), 16) / 255, parseInt(point.color.slice(5, 7), 16) / 255)
      })
    } else if (layer.type === 'color-map') {
      for (const key of ['shadows', 'midtones', 'highlights']) {
        const hex = String(layer.parameters[key])
        gl.uniform3f(uniform(key), parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255)
      }
      gl.uniform1f(uniform('intensity'), Number(layer.parameters.intensity))
    } else if (layer.type === 'halftone') {
      gl.uniform1f(uniform('dotSize'), Number(layer.parameters.size))
      gl.uniform1i(uniform('dotShape'), layer.parameters.shape === 'square' ? 1 : layer.parameters.shape === 'diamond' ? 2 : 0)
      gl.uniform1f(uniform('angle'), Number(layer.parameters.angle) * Math.PI / 180)
      gl.uniform1f(uniform('contrast'), Number(layer.parameters.contrast))
    } else {
      gl.uniform1f(uniform('intensity'), Number(layer.parameters.intensity))
      gl.uniform1f(uniform('grainSize'), Number(layer.parameters.size))
      gl.uniform1i(uniform('colored'), layer.parameters.colored ? 1 : 0)
      gl.uniform1ui(uniform('seed'), Number(layer.parameters.seed))
    }
  }
  let renderedLayers: EditorDocumentState['layers'] | null = null
  let allocated = false

  return {
    dispose,
    render(state: EditorDocumentState) {
      if (!state.canvas) return null
      if (gl.isContextLost()) throw new Error('WebGL 2 上下文已丢失，请刷新页面并重新导入图片。')
      const { width, height } = state.canvas
      const canvasChanged = !allocated || canvas.width !== width || canvas.height !== height
      if (!canvasChanged && state.layers === renderedLayers) return canvas
      renderedLayers = null

      const livePixels = { straight: new Set<HTMLCanvasElement>(), minified: new Set<HTMLCanvasElement>() }
      for (const layer of state.layers) {
        if (layer.kind === 'image' && layer.pixels) livePixels[textureMode(layer.transform.scale)].add(layer.pixels)
      }
      for (const mode of ['straight', 'minified'] as const) {
        const cache = imageTextures[mode]
        for (const [pixels, texture] of cache) {
          if (livePixels[mode].has(pixels)) continue
          gl.deleteTexture(texture)
          cache.delete(pixels)
        }
      }
      gl.activeTexture(gl.TEXTURE0)
      if (canvasChanged) {
        allocated = false
        canvas.width = width
        canvas.height = height
        for (let index = 0; index < textures.length; index++) {
          gl.bindTexture(gl.TEXTURE_2D, textures[index])
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
          gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffers[index])
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, textures[index], 0)
          if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('图片处理内存不足，请尝试较小图片。')
        }
        allocated = true
      }
      gl.useProgram(program)
      gl.viewport(0, 0, width, height)
      gl.uniform1i(uniform('source'), 0)
      gl.uniform2f(uniform('resolution'), width, height)
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffers[0])
      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)
      let current = textures[0]
      let target = 1
      let firstLayer = true
      for (const layer of state.layers) {
        if (!layer.visible || layer.opacity === 0) continue
        // Alias the unused sampler to the source before passes that do not need it.
        // Unit 1 may still hold a texture attached to an upcoming target.
        gl.uniform1i(uniform('secondary'), 0)
        gl.uniform1f(uniform('opacity'), layer.opacity)
        gl.uniform1i(uniform('blendMode'), blendModes.indexOf(layer.blendMode))
        if (layer.kind === 'image') {
          const { pixels, transform: { x, y, scale } } = layer
          if (!pixels) continue
          const mode = textureMode(scale)
          const texture = imageTexture(pixels, mode)
          if (firstLayer && layer.opacity === 1 && layer.blendMode === 'normal' && x === 0 && y === 0 && scale === 1 && pixels.width === width && pixels.height === height) {
            current = texture
            firstLayer = false
            continue
          }
          bindSecondary(texture)
          gl.uniform1i(uniform('effect'), imagePass)
          gl.uniform2f(uniform('imagePosition'), x, y)
          gl.uniform1f(uniform('imageScale'), scale)
          gl.uniform1i(uniform('imageMinified'), Number(mode === 'minified'))
        } else {
          configureEffect(layer, current)
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffers[target])
        gl.bindTexture(gl.TEXTURE_2D, current)
        gl.drawArrays(gl.TRIANGLES, 0, 3)
        current = textures[target]
        target = 1 - target
        firstLayer = false
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      gl.bindTexture(gl.TEXTURE_2D, current)
      gl.uniform1i(uniform('secondary'), 0)
      gl.uniform1i(uniform('effect'), 0)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      renderedLayers = state.layers
      return canvas
    },
  }
}
