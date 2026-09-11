import { blendModes, type EditorDocumentState } from './editor-document'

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
uniform vec2 resolution;
uniform bool applyNoise;
uniform float intensity;
uniform float grainSize;
uniform bool colored;
uniform uint seed;
uniform float opacity;
uniform int blendMode;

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
void main() {
  vec4 base = texture(source, uv);
  if (!applyNoise) { result = base; return; }
  uvec2 cell = uvec2(floor(uv * resolution / grainSize));
  float mono = randomValue(cell, 0u);
  vec3 grain = colored ? vec3(mono, randomValue(cell, 1u), randomValue(cell, 2u)) : vec3(mono);
  vec3 effected = clamp(base.rgb + (grain - 0.5) * intensity, 0.0, 1.0);
  vec3 blended = vec3(blend(base.r, effected.r), blend(base.g, effected.g), blend(base.b, effected.b));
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
  let program: WebGLProgram | null = null
  const dispose = () => {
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
    for (let index = 0; index < 3; index++) {
      const texture = gl.createTexture()
      if (!texture) throw new Error('无法分配图像纹理。')
      textures.push(texture)
      gl.bindTexture(gl.TEXTURE_2D, texture)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      if (index > 0) {
        const framebuffer = gl.createFramebuffer()
        if (!framebuffer) throw new Error('无法分配效果画布。')
        framebuffers.push(framebuffer)
      }
    }
  } catch (error) { dispose(); throw error }
  const uniform = (name: string) => gl.getUniformLocation(program!, name)
  let previousPixels: HTMLCanvasElement | null = null
  let previousLayers: EditorDocumentState['layers'] | null = null
  let allocated = false

  return {
    dispose,
    render(state: EditorDocumentState) {
      if (!state.imagePixels || !state.image) return null
      if (gl.isContextLost()) throw new Error('WebGL 2 上下文已丢失，请刷新页面并重新导入图片。')
      if (state.imagePixels === previousPixels && state.layers === previousLayers) return canvas
      const { width, height } = state.image
      if (!allocated || canvas.width !== width || canvas.height !== height) {
        canvas.width = width
        canvas.height = height
        for (let index = 0; index < 2; index++) {
          gl.bindTexture(gl.TEXTURE_2D, textures[index + 1])
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
          gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffers[index])
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, textures[index + 1], 0)
          if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('图片处理内存不足，请尝试较小图片。')
        }
        allocated = true
      }
      gl.useProgram(program)
      gl.viewport(0, 0, width, height)
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, textures[0])
      if (state.imagePixels !== previousPixels) {
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, state.imagePixels)
      }
      gl.uniform1i(uniform('source'), 0)
      gl.uniform2f(uniform('resolution'), width, height)
      let current = textures[0]
      let pass = 0
      for (const layer of state.layers) {
        if (!layer.visible || layer.opacity === 0) continue
        if (layer.type !== 'noise') throw new Error('此效果尚未提供。')
        const target = pass++ % 2
        gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffers[target])
        gl.bindTexture(gl.TEXTURE_2D, current)
        gl.uniform1i(uniform('applyNoise'), 1)
        gl.uniform1f(uniform('intensity'), Number(layer.parameters.intensity))
        gl.uniform1f(uniform('grainSize'), Number(layer.parameters.size))
        gl.uniform1i(uniform('colored'), layer.parameters.colored ? 1 : 0)
        gl.uniform1ui(uniform('seed'), Number(layer.parameters.seed))
        gl.uniform1f(uniform('opacity'), layer.opacity)
        gl.uniform1i(uniform('blendMode'), blendModes.indexOf(layer.blendMode))
        gl.drawArrays(gl.TRIANGLES, 0, 3)
        current = textures[target + 1]
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      gl.bindTexture(gl.TEXTURE_2D, current)
      gl.uniform1i(uniform('applyNoise'), 0)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      previousPixels = state.imagePixels
      previousLayers = state.layers
      return canvas
    },
  }
}
