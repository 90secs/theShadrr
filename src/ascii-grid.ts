import type { Ascii } from './ascii'
import type { CanvasSize } from './editor-document'

type Pair = [number, number]

function rotation(degrees: number): Pair {
  switch (degrees % 360) {
    case 0: return [1, 0]
    case 90: return [0, 1]
    case 180: return [-1, 0]
    case 270: return [0, -1]
    default: {
      const radians = degrees * Math.PI / 180
      return [Math.cos(radians), Math.sin(radians)]
    }
  }
}

export function asciiGrid(ascii: Ascii, canvas: CanvasSize, glyphPixels: Pair, padding: number, textureLimit: number) {
  const cellSize: Pair = [Math.max(1, ascii.size * ascii.aspect), ascii.size]
  const gridRotation = rotation(ascii.rotation)
  const charRotation = rotation(ascii.characterRotation)
  const gridOffset: Pair = [ascii.offsetX, ascii.offsetY]
  const [cos, sin] = gridRotation
  const pivot: Pair = [canvas.width / 2, canvas.height / 2]
  // The canvas projected onto the two grid axes gives an exact extent along
  // each axis, even when its full rectangle includes off-canvas cells.
  const center: Pair = [pivot[0] - cos * gridOffset[0] - sin * gridOffset[1],
    pivot[1] + sin * gridOffset[0] - cos * gridOffset[1]]
  const extent: Pair = [Math.abs(cos) * pivot[0] + Math.abs(sin) * pivot[1],
    Math.abs(sin) * pivot[0] + Math.abs(cos) * pivot[1]]
  const low: Pair = [center[0] - extent[0], center[1] - extent[1]]
  const high: Pair = [center[0] + extent[0], center[1] + extent[1]]
  const charScale = ascii.characterScale / 100
  const halfGlyphW = cellSize[0] * charScale * (0.5 + padding / glyphPixels[0])
  const halfGlyphH = cellSize[1] * charScale * (0.5 + padding / glyphPixels[1])
  const glyphExtent: Pair = [
    Math.abs(charRotation[0]) * halfGlyphW + Math.abs(charRotation[1]) * halfGlyphH,
    Math.abs(charRotation[1]) * halfGlyphW + Math.abs(charRotation[0]) * halfGlyphH,
  ]
  const overhangX = Math.max(0, glyphExtent[0] - cellSize[0] / 2)
  const overhangY = Math.max(0, glyphExtent[1] - cellSize[1] / 2)
  const first: Pair = [Math.floor((low[0] - overhangX) / cellSize[0]), Math.floor((low[1] - overhangY) / cellSize[1])]
  const end: Pair = [Math.ceil((high[0] + overhangX) / cellSize[0]), Math.ceil((high[1] + overhangY) / cellSize[1])]
  const counts: Pair = [end[0] - first[0], end[1] - first[1]]
  const cellCount = counts[0] * counts[1]
  const sampleFirst: Pair = [Math.floor(low[0] / cellSize[0]), Math.floor(low[1] / cellSize[1])]
  const sampleCounts: Pair = [
    Math.ceil(high[0] / cellSize[0]) - sampleFirst[0],
    Math.ceil(high[1] / cellSize[1]) - sampleFirst[1],
  ]
  // A rotated grid can have more columns than the texture limit. Consecutive
  // logical cells continue into the next physical texel row. One extra texel
  // stores the black sample for cells entirely outside the document.
  const textureWidth = Math.min(sampleCounts[0], textureLimit)
  const textureHeight = Math.ceil((sampleCounts[0] * sampleCounts[1] + 1) / textureWidth)
  if (textureHeight > textureLimit) throw new Error('无法分配字符画网格，请尝试较小图片或增大字符间距。')
  return {
    cellSize, gridRotation, gridOffset, charRotation, charScale, low, high, first, counts, cellCount,
    sampleFirst, sampleCounts,
    sampleTextureSize: [textureWidth, textureHeight] as Pair,
    rowStride: Math.ceil(canvas.width / cellSize[0]),
  }
}
