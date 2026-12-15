import { asciiAtlasCharacters, asciiAtlasColumns, asciiPixelMasks, asciiSmoothMasks } from './ascii-glyph-data'

export const asciiCharacterSetIds = ['classic', 'extended', 'binary', 'numeric', 'symbols', 'minimal', 'blocks'] as const

export type AsciiCharacterSet = (typeof asciiCharacterSetIds)[number]
export type AsciiStyle = 'pixel' | 'smooth'

export const asciiCharacterSets = {
  classic: ' .:-=+*#%@',
  // The familiar 70-character ASCII ramp, in sparse-to-dense sequence order.
  extended: " .'`^\",:;Il!i><~+_-?][}{1)(|\\/tfjrxnuvczXYUJCLQ0OZmwqpdbkhao*#MW&8%B@$",
  binary: '01',
  numeric: '0123456789',
  symbols: '!@#$%^&*()_+-=[]{}<>?/',
  minimal: ' .+X#',
  blocks: ' ░▒▓█',
} as const satisfies Record<AsciiCharacterSet, string>

export interface AsciiGlyph {
  readonly character: string
  readonly index: number
  readonly coverage: number
}

export interface AsciiGlyphAtlas {
  readonly glyphWidth: number
  readonly glyphHeight: number
  readonly columns: number
  readonly width: number
  readonly height: number
  /** R8 mask data in top-to-bottom row order. Shared by the preview and renderer. */
  readonly pixels: Uint8Array
}

interface AsciiGlyphOrder {
  characterSet: AsciiCharacterSet
  style: AsciiStyle
  mode: 'density' | 'sequence' | 'random' | 'repeat'
  levels: number
  invert: boolean
}

interface AsciiGlyphStyle {
  atlas: AsciiGlyphAtlas
  glyphs: ReadonlyMap<string, AsciiGlyph>
}

const glyphStyles = new Map<AsciiStyle, AsciiGlyphStyle>()

function decodePixelMasks(data: string, size: number) {
  const packed = atob(data)
  const pixels = new Uint8Array(size)
  for (let index = 0; index < size; index++) {
    pixels[index] = packed.charCodeAt(index >> 3) & (128 >> (index & 7)) ? 255 : 0
  }
  return pixels
}

function decodeSmoothMasks(data: string, size: number) {
  const packed = atob(data)
  const pixels = new Uint8Array(size)
  let output = 0
  for (let input = 0; input < packed.length;) {
    const control = packed.charCodeAt(input++)
    const count = (control & 127) + 1
    if (control & 128) {
      pixels.fill(packed.charCodeAt(input++), output, output + count)
      output += count
    } else {
      for (let index = 0; index < count; index++) {
        pixels[output++] = packed.charCodeAt(input++)
      }
    }
  }
  return pixels
}

function getGlyphStyle(style: AsciiStyle): AsciiGlyphStyle {
  const cached = glyphStyles.get(style)
  if (cached !== undefined) return cached

  const { glyphWidth, glyphHeight, data } = style === 'pixel' ? asciiPixelMasks : asciiSmoothMasks
  const columns = asciiAtlasColumns
  const width = columns * glyphWidth
  const height = Math.ceil(asciiAtlasCharacters.length / columns) * glyphHeight
  const pixels = style === 'pixel' ? decodePixelMasks(data, width * height) : decodeSmoothMasks(data, width * height)
  const glyphs = new Map<string, AsciiGlyph>()
  const fullCoverage = glyphWidth * glyphHeight * 255

  for (const [index, character] of Array.from(asciiAtlasCharacters).entries()) {
    const x = (index % columns) * glyphWidth
    const y = Math.floor(index / columns) * glyphHeight
    let alpha = 0
    for (let row = y; row < y + glyphHeight; row++) {
      const start = row * width + x
      for (let column = 0; column < glyphWidth; column++) {
        alpha += pixels[start + column]
      }
    }
    glyphs.set(character, { character, index, coverage: alpha / fullCoverage })
  }

  const result = { atlas: { glyphWidth, glyphHeight, columns, width, height, pixels }, glyphs }
  glyphStyles.set(style, result)
  return result
}

export function getAsciiGlyphAtlas(style: AsciiStyle): AsciiGlyphAtlas {
  return getGlyphStyle(style).atlas
}

export function getAsciiGlyphs({ characterSet, style, mode, levels, invert }: AsciiGlyphOrder): readonly AsciiGlyph[] {
  const { glyphs } = getGlyphStyle(style)
  const ordered = Array.from(asciiCharacterSets[characterSet], (character) => glyphs.get(character)!)
  if (mode === 'random' || mode === 'repeat') return ordered

  // The stable sort preserves the built-in sequence when two masks cover the same area.
  if (mode === 'density') ordered.sort((left, right) => left.coverage - right.coverage)

  const count = Number.isFinite(levels) ? Math.max(2, Math.min(ordered.length, Math.round(levels))) : ordered.length
  const selected = count === ordered.length ? ordered : Array.from({ length: count }, (_, index) => (
    ordered[Math.round((index * (ordered.length - 1)) / (count - 1))]
  ))
  return invert ? selected.reverse() : selected
}
