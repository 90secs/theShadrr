import type { Ascii, AsciiColor, AsciiStyle } from './ascii'
import { getAsciiGlyphAtlas, getAsciiGlyphs } from './ascii-glyphs'
import { asciiGrid } from './ascii-grid'
import type { CanvasSize } from './editor-document'
import { hexRgb, paletteDefinition } from './palette-distance'
import { palettes } from './palettes'

interface Programs {
  samples: WebGLProgram
  glyphs: WebGLProgram
  composition: WebGLProgram
}

const colorModes = ['solid', 'original', 'palette', 'transparent'] as const
const samplings = ['center', 'average', 'min', 'max'] as const

const colorPalette = (color: AsciiColor) => color.mode === 'palette'
  ? paletteDefinition(color.palette === 'Custom' ? color.custom : palettes[color.palette]) : null

export function createAsciiRenderer(gl: WebGL2RenderingContext, programs: Programs) {
  function allocateSamples() {
    const texture = gl.createTexture()
    const framebuffer = gl.createFramebuffer()
    if (!texture || !framebuffer) {
      gl.deleteTexture(texture)
      gl.deleteFramebuffer(framebuffer)
      throw new Error('无法分配字符画网格，请尝试较小图片或增大字符间距。')
    }
    return { texture, framebuffer, width: 0, height: 0 }
  }
  const samples = allocateSamples()
  let previewSamples: ReturnType<typeof allocateSamples> | null = null
  let cachedSamples: { prefix: object; key: string } | null = null
  const glyphTexture = gl.createTexture()
  const glyphFramebuffer = gl.createFramebuffer()
  const glyphDepth = gl.createRenderbuffer()
  const atlasTextures = new Map<AsciiStyle, WebGLTexture>()
  const dispose = () => {
    gl.deleteTexture(samples.texture)
    gl.deleteFramebuffer(samples.framebuffer)
    if (previewSamples) {
      gl.deleteTexture(previewSamples.texture)
      gl.deleteFramebuffer(previewSamples.framebuffer)
    }
    gl.deleteTexture(glyphTexture)
    gl.deleteFramebuffer(glyphFramebuffer)
    gl.deleteRenderbuffer(glyphDepth)
    for (const texture of atlasTextures.values()) gl.deleteTexture(texture)
  }
  if (!glyphTexture || !glyphFramebuffer || !glyphDepth) {
    dispose()
    throw new Error('无法分配字符画纹理。')
  }

  function program(program: WebGLProgram) {
    const locations = new Map<string, WebGLUniformLocation | null>()
    return {
      use: () => gl.useProgram(program),
      uniform(name: string) {
        if (!locations.has(name)) locations.set(name, gl.getUniformLocation(program, name))
        return locations.get(name) ?? null
      },
    }
  }
  const samplePass = program(programs.samples)
  const glyphPass = program(programs.glyphs)
  const composePass = program(programs.composition)

  const viewportLimit: Int32Array = gl.getParameter(gl.MAX_VIEWPORT_DIMS)
  const textureLimit = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), ...viewportLimit)
  let glyphWidth = 0, glyphHeight = 0

  function bindTexture(unit: number, texture: WebGLTexture) {
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, texture)
  }

  function prepareSamples(targets: ReturnType<typeof allocateSamples>, width: number, height: number) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, targets.framebuffer)
    bindTexture(1, targets.texture)
    if (width === targets.width && height === targets.height) return
    targets.width = 0
    targets.height = 0
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG32UI, width, height, 0, gl.RG_INTEGER, gl.UNSIGNED_INT, null)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, targets.texture, 0)
    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER)
    if (gl.getError() !== gl.NO_ERROR || status !== gl.FRAMEBUFFER_COMPLETE) {
      throw new Error('无法分配字符画网格，请尝试较小图片或增大字符间距。')
    }
    targets.width = width
    targets.height = height
  }

  function prepareGlyphs(width: number, height: number) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, glyphFramebuffer)
    bindTexture(3, glyphTexture)
    if (width === glyphWidth && height === glyphHeight) return
    glyphWidth = 0
    glyphHeight = 0
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, glyphTexture, 0)
    gl.bindRenderbuffer(gl.RENDERBUFFER, glyphDepth)
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT32F, width, height)
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, glyphDepth)
    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER)
    if (gl.getError() !== gl.NO_ERROR || status !== gl.FRAMEBUFFER_COMPLETE) {
      throw new Error('无法分配字符画字形画布，请尝试较小图片。')
    }
    glyphWidth = width
    glyphHeight = height
  }

  function bindGlyphAtlas(style: AsciiStyle, atlas: ReturnType<typeof getAsciiGlyphAtlas>, padding: number) {
    gl.activeTexture(gl.TEXTURE4)
    const cached = atlasTextures.get(style)
    if (cached) {
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, cached)
      return
    }
    const texture = gl.createTexture()
    if (!texture) throw new Error('无法分配字符字形。')
    const width = atlas.glyphWidth + 2 * padding
    const height = atlas.glyphHeight + 2 * padding
    const layers = atlas.columns * Math.floor(atlas.height / atlas.glyphHeight)
    const pixels = new Uint8Array(width * height * layers)
    // A texture array isolates neighboring glyphs at every mip level.
    for (let glyph = 0; glyph < layers; glyph++) {
      const x = (glyph % atlas.columns) * atlas.glyphWidth
      const y = Math.floor(glyph / atlas.columns) * atlas.glyphHeight
      for (let row = 0; row < atlas.glyphHeight; row++) {
        const start = (y + row) * atlas.width + x
        pixels.set(atlas.pixels.subarray(start, start + atlas.glyphWidth), (glyph * height + row + padding) * width + padding)
      }
    }
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, texture)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.R8, width, height, layers, 0, gl.RED, gl.UNSIGNED_BYTE, pixels)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4)
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, style === 'pixel' ? gl.NEAREST : gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, style === 'pixel' ? gl.NEAREST : gl.LINEAR)
    if (style === 'smooth') gl.generateMipmap(gl.TEXTURE_2D_ARRAY)
    if (gl.getError() !== gl.NO_ERROR) {
      gl.deleteTexture(texture)
      throw new Error('无法上传字符字形。')
    }
    atlasTextures.set(style, texture)
  }

  function setGrid(pass: ReturnType<typeof program>, grid: ReturnType<typeof asciiGrid>, size: CanvasSize) {
    const { uniform } = pass
    gl.uniform2f(uniform('canvasSize'), size.width, size.height)
    gl.uniform2f(uniform('cellSize'), ...grid.cellSize)
    gl.uniform2f(uniform('gridRotation'), ...grid.gridRotation)
    gl.uniform2f(uniform('gridOffset'), ...grid.gridOffset)
    gl.uniform2i(uniform('gridFirst'), ...grid.sampleFirst)
    gl.uniform2i(uniform('gridCounts'), ...grid.sampleCounts)
    gl.uniform1i(uniform('cellTextureWidth'), grid.sampleTextureSize[0])
  }

  function setColor(kind: 'foreground' | 'background', color: AsciiColor, palette: ReturnType<typeof colorPalette>, drawPass: ReturnType<typeof program>) {
    drawPass.use()
    gl.uniform1i(drawPass.uniform(`${kind}Mode`), colorModes.indexOf(color.mode))
    if (color.mode === 'solid') gl.uniform3f(drawPass.uniform(`${kind}Solid`), ...hexRgb(color.color))
    if (palette) gl.uniform3fv(drawPass.uniform(`${kind}Rgb[0]`), palette.rgb)
  }

  return {
    prepare(ascii: Ascii, size: CanvasSize, width: number, height: number, source: WebGLTexture, opacity: number, blendMode: number, prefix?: object) {
      const atlas = getAsciiGlyphAtlas(ascii.style)
      const padding = ascii.style === 'smooth' ? 1 : 0
      const grid = asciiGrid(ascii, size, [atlas.glyphWidth, atlas.glyphHeight], padding, textureLimit)
      const glyphs = getAsciiGlyphs(ascii)
      const hasGlyphs = (ascii.foreground.mode !== 'transparent' || ascii.background.mode !== 'transparent')
        && glyphs.some(({ coverage }) => coverage > 0)
      const foreground = colorPalette(ascii.foreground)
      const background = colorPalette(ascii.background)
      const key = prefix ? JSON.stringify([
        size.width, size.height, grid.cellSize, grid.gridRotation, grid.gridOffset,
        ascii.sampling, foreground?.key, background?.key,
      ]) : ''
      try {
        bindTexture(0, source)
        const sampleTargets = prefix ? (previewSamples ??= allocateSamples()) : samples
        if (prefix && cachedSamples?.prefix === prefix && cachedSamples.key === key) {
          bindTexture(1, sampleTargets.texture)
        } else {
          if (prefix) cachedSamples = null
          prepareSamples(sampleTargets, ...grid.sampleTextureSize)
          samplePass.use()
          setGrid(samplePass, grid, size)
          gl.uniform1i(samplePass.uniform('source'), 0)
          gl.uniform1i(samplePass.uniform('sampling'), samplings.indexOf(ascii.sampling))
          gl.uniform2f(samplePass.uniform('gridLow'), ...grid.low)
          gl.uniform2f(samplePass.uniform('gridHigh'), ...grid.high)
          gl.uniform1i(samplePass.uniform('foregroundCount'), foreground?.count ?? 0)
          gl.uniform1i(samplePass.uniform('backgroundCount'), background?.count ?? 0)
          if (foreground) gl.uniform3fv(samplePass.uniform('paletteLab[0]'), foreground.lab)
          if (background) gl.uniform3fv(samplePass.uniform('paletteLab[16]'), background.lab)
          gl.viewport(0, 0, ...grid.sampleTextureSize)
          gl.drawArrays(gl.TRIANGLES, 0, 3)
          if (prefix) cachedSamples = { prefix, key }
        }

        gl.viewport(0, 0, width, height)
        if (hasGlyphs) {
          prepareGlyphs(width, height)
          bindGlyphAtlas(ascii.style, atlas, padding)
          setColor('foreground', ascii.foreground, foreground, glyphPass)
          setGrid(glyphPass, grid, size)
          gl.uniform2i(glyphPass.uniform('glyphFirst'), ...grid.first)
          gl.uniform1i(glyphPass.uniform('glyphColumns'), grid.counts[0])
          gl.uniform1i(glyphPass.uniform('cells'), 1)
          gl.uniform1i(glyphPass.uniform('glyphAtlas'), 4)
          gl.uniform2f(glyphPass.uniform('glyphSize'), atlas.glyphWidth, atlas.glyphHeight)
          gl.uniform1f(glyphPass.uniform('glyphPadding'), padding)
          gl.uniform2f(glyphPass.uniform('charRotation'), ...grid.charRotation)
          gl.uniform1f(glyphPass.uniform('charScale'), grid.charScale)
          gl.uniform1i(glyphPass.uniform('glyphCount'), glyphs.length)
          gl.uniform1iv(glyphPass.uniform('glyphIndices[0]'), glyphs.map(({ index, coverage }) => coverage > 0 ? index : -1))
          gl.uniform1i(glyphPass.uniform('mappingMode'), ascii.mode === 'random' ? 1 : ascii.mode === 'repeat' ? 2 : 0)
          gl.uniform1f(glyphPass.uniform('gammaExponent'), 1 / ascii.gamma)
          gl.uniform1f(glyphPass.uniform('threshold'), ascii.threshold / 100)
          gl.uniform1i(glyphPass.uniform('invert'), Number(ascii.invert))
          gl.uniform1i(glyphPass.uniform('rowStride'), grid.rowStride)
          gl.uniform1ui(glyphPass.uniform('seed'), ascii.seed)
          // A depth comparison picks the brightest covering glyph without
          // walking neighbouring cells at every output pixel. Equal depth
          // keeps the later cell in row-major draw order.
          gl.enable(gl.DEPTH_TEST)
          gl.depthFunc(gl.GEQUAL)
          gl.clearDepth(0)
          gl.clearColor(0, 0, 0, 0)
          gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
          // Submit one triangle batch for the whole grid. This avoids per-cell
          // instance overhead in software WebGL.
          gl.drawArrays(gl.TRIANGLES, 0, grid.cellCount * 6)
          gl.disable(gl.DEPTH_TEST)
        }

        setColor('background', ascii.background, background, composePass)
        setGrid(composePass, grid, size)
        gl.uniform1i(composePass.uniform('source'), 0)
        gl.uniform1i(composePass.uniform('cells'), 1)
        gl.uniform1i(composePass.uniform('glyphs'), hasGlyphs ? 3 : 0)
        gl.uniform1i(composePass.uniform('hasGlyphs'), Number(hasGlyphs))
        gl.uniform1i(composePass.uniform('foregroundMode'), colorModes.indexOf(ascii.foreground.mode))
        gl.uniform1i(composePass.uniform('preserveAlpha'), Number(ascii.preserveAlpha))
        gl.uniform1f(composePass.uniform('opacity'), opacity)
        gl.uniform1i(composePass.uniform('blendMode'), blendMode)
      } catch (error) {
        if (prefix) cachedSamples = null
        throw error
      } finally {
        gl.disable(gl.DEPTH_TEST)
        gl.activeTexture(gl.TEXTURE0)
      }
    },
    invalidatePreview() { cachedSamples = null },
    dispose,
  }
}
