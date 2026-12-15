import { useLayoutEffect, useMemo, useRef } from 'react'
import type { Ascii } from './ascii'
import { getAsciiGlyphAtlas, getAsciiGlyphs } from './ascii-glyphs'

type GlyphAtlas = ReturnType<typeof getAsciiGlyphAtlas>
type PreviewSettings = Pick<Ascii, 'characterSet' | 'style' | 'mode' | 'levels' | 'invert'>

function GlyphCell({ atlas, index, character }: { atlas: GlyphAtlas; index: number; character: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const { glyphWidth, glyphHeight } = atlas

  useLayoutEffect(() => {
    const context = canvas.current?.getContext('2d')
    if (!context) return
    const image = context.createImageData(glyphWidth, glyphHeight)
    const startX = index % atlas.columns * glyphWidth
    const startY = Math.floor(index / atlas.columns) * glyphHeight
    for (let y = 0; y < glyphHeight; y += 1) {
      for (let x = 0; x < glyphWidth; x += 1) {
        const source = (startY + y) * atlas.width + startX + x
        const target = (y * glyphWidth + x) * 4
        image.data[target] = 250
        image.data[target + 1] = 251
        image.data[target + 2] = 241
        image.data[target + 3] = atlas.pixels[source]
      }
    }
    context.putImageData(image, 0, 0)
  }, [atlas, glyphWidth, glyphHeight, index])

  return <span className="ascii-glyph-cell" aria-hidden="true" title={character === ' ' ? '空格' : character}>
    <canvas ref={canvas} width={glyphWidth} height={glyphHeight} data-character={character} />
  </span>
}

export function AsciiGlyphPreview({ characterSet, style, mode, levels, invert }: PreviewSettings) {
  const atlas = getAsciiGlyphAtlas(style)
  const glyphs = useMemo(() => getAsciiGlyphs({ characterSet, style, mode, levels, invert }), [characterSet, style, mode, levels, invert])
  const description = glyphs.map(({ character }) => character === ' ' ? '空格' : character).join(' ')
  return <div className="ascii-glyph-preview" role="img" aria-label="字形预览 / Glyph preview" aria-description={description} data-style={style}>
    {glyphs.map(({ character, index }) => <GlyphCell key={index} atlas={atlas} index={index} character={character} />)}
  </div>
}
