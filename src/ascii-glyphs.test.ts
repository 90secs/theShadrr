import { describe, expect, it } from 'vitest'
import {
  asciiCharacterSetIds,
  asciiCharacterSets,
  getAsciiGlyphAtlas,
  getAsciiGlyphs,
  type AsciiGlyph,
  type AsciiGlyphAtlas,
  type AsciiStyle,
} from './ascii-glyphs'

const classic = { characterSet: 'classic', style: 'pixel', mode: 'sequence', levels: 10, invert: false } as const
const styles = ['pixel', 'smooth'] as const satisfies readonly AsciiStyle[]

function characters(glyphs: readonly AsciiGlyph[]) {
  return glyphs.map(({ character }) => character).join('')
}

function maskValues(atlas: AsciiGlyphAtlas, index: number) {
  const x = (index % atlas.columns) * atlas.glyphWidth
  const y = Math.floor(index / atlas.columns) * atlas.glyphHeight
  const mask: number[] = []
  for (let row = y; row < y + atlas.glyphHeight; row++) {
    const start = row * atlas.width + x
    mask.push(...atlas.pixels.subarray(start, start + atlas.glyphWidth))
  }
  return mask
}

describe('ASCII glyph data', () => {
  it('provides all seven fixed sequences with 70 unique Extended characters', () => {
    expect(asciiCharacterSetIds).toEqual(['classic', 'extended', 'binary', 'numeric', 'symbols', 'minimal', 'blocks'])
    expect(asciiCharacterSets).toMatchObject({
      classic: ' .:-=+*#%@',
      binary: '01',
      numeric: '0123456789',
      symbols: '!@#$%^&*()_+-=[]{}<>?/',
      minimal: ' .+X#',
      blocks: ' ░▒▓█',
    })
    expect(asciiCharacterSets.extended).toHaveLength(70)
    expect(asciiCharacterSets.extended.startsWith(' ')).toBe(true)
    expect(new Set(asciiCharacterSets.extended).size).toBe(70)
  })

  it('has matching slots for both styles, and measures coverage from their actual masks', () => {
    const atlases = styles.map(getAsciiGlyphAtlas)
    expect(atlases.map(({ glyphWidth, glyphHeight }) => [glyphWidth, glyphHeight])).toEqual([[6, 10], [24, 40]])
    expect(atlases[0].pixels.every((alpha) => alpha === 0 || alpha === 255)).toBe(true)
    expect(atlases[1].pixels.some((alpha) => alpha > 0 && alpha < 255)).toBe(true)

    for (const characterSet of asciiCharacterSetIds) {
      const sequence = asciiCharacterSets[characterSet]
      const glyphs = styles.map((style) => getAsciiGlyphs({ ...classic, characterSet, style, levels: sequence.length }))
      expect(glyphs.map(characters)).toEqual([sequence, sequence])
      expect(glyphs[0].map(({ index }) => index)).toEqual(glyphs[1].map(({ index }) => index))

      for (const [styleIndex, atlas] of atlases.entries()) {
        for (const { index, character, coverage } of glyphs[styleIndex]) {
          const mask = maskValues(atlas, index)
          expect(coverage).toBe(mask.reduce((total, alpha) => total + alpha, 0) / (mask.length * 255))
          expect(coverage === 0).toBe(character === ' ')
          expect(coverage === 1).toBe(character === '█')
        }
      }
    }
  })
})

describe('ASCII glyph mapping', () => {
  it('sorts by style-specific measured coverage and preserves sequence when coverage matches', () => {
    const options = { ...classic, characterSet: 'numeric', mode: 'density' } as const
    const pixel = getAsciiGlyphs(options)
    const smooth = getAsciiGlyphs({ ...options, style: 'smooth' })
    expect(characters(pixel)).toBe('7014236985')
    expect(characters(smooth)).toBe('7123546908')

    for (const characterSet of asciiCharacterSetIds) {
      for (const style of styles) {
        const glyphs = getAsciiGlyphs({ ...options, characterSet, style, levels: asciiCharacterSets[characterSet].length })
        expect(glyphs.map(({ coverage }) => coverage)).toEqual(glyphs.map(({ coverage }) => coverage).sort((a, b) => a - b))
      }
    }
  })

  it('samples evenly from the requested mode order, keeps endpoints and reverses the selection', () => {
    const sequence = { ...classic, characterSet: 'numeric' } as const
    expect(characters(getAsciiGlyphs({ ...sequence, levels: 4 }))).toBe('0369')
    expect(characters(getAsciiGlyphs({ ...sequence, levels: 3 }))).toBe('059')
    expect(characters(getAsciiGlyphs({ ...sequence, levels: 3, invert: true }))).toBe('950')
    expect(characters(getAsciiGlyphs({ ...sequence, levels: 2 }))).toBe('09')
    expect(characters(getAsciiGlyphs({ ...sequence, levels: 70 }))).toBe('0123456789')
    expect(characters(getAsciiGlyphs({ ...sequence, levels: 4, mode: 'density' }))).toBe('7465')
  })

  it('retains the whole sequence in Random and Repeat when Levels or Invert change', () => {
    for (const mode of ['random', 'repeat'] as const) {
      const baseline = getAsciiGlyphs({ ...classic, mode })
      expect(characters(baseline)).toBe(asciiCharacterSets.classic)
      expect(getAsciiGlyphs({ ...classic, mode, levels: 2, invert: true })).toEqual(baseline)
    }
  })
})
