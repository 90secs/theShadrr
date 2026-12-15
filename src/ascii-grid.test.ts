import { describe, expect, it } from 'vitest'
import { asciiDefaults } from './ascii'
import { asciiGrid } from './ascii-grid'

describe('ASCII grid', () => {
  const canvas = { width: 40, height: 24 }

  it('anchors the untransformed grid at the document origin and measures Repeat from unrotated columns', () => {
    const base = { ...asciiDefaults, size: 8, aspect: 1 }
    const grid = asciiGrid(base, canvas, [6, 10], 0, 4096)
    const moved = asciiGrid({ ...base, rotation: 90, offsetX: 4, offsetY: -2 }, canvas, [6, 10], 0, 4096)

    expect(grid.low).toEqual([0, 0])
    expect(grid.high).toEqual([40, 24])
    expect(grid.counts).toEqual([5, 3])
    expect(moved.low).toEqual([10, -4])
    expect(moved.high).toEqual([34, 36])
    expect(moved.rowStride).toBe(5)
    expect(asciiGrid({ ...base, rotation: 360 }, canvas, [6, 10], 0, 4096)).toEqual(grid)
  })

  it('includes glyphs whose centers are outside the canvas when they can cross its edges', () => {
    const ascii = { ...asciiDefaults, size: 8, aspect: 0.1, characterScale: 200, characterRotation: 90 }
    const grid = asciiGrid(ascii, canvas, [6, 10], 0, 4096)

    expect(grid.cellSize).toEqual([1, 8])
    expect(grid.first).toEqual([-8, 0])
    expect(grid.counts).toEqual([56, 3])
    expect(grid.rowStride).toBe(40)
  })

  it('packs more than one texture row worth of rotated grid columns at the maximum canvas size', () => {
    const ascii = { ...asciiDefaults, size: 4, aspect: 0.1, rotation: 45, characterScale: 200, characterRotation: 80 }
    const grid = asciiGrid(ascii, { width: 4096, height: 4096 }, [24, 40], 1, 4096)
    const [width, height] = grid.sampleTextureSize

    expect(grid.counts[0]).toBeGreaterThan(4096)
    expect(grid.rowStride).toBe(4096)
    expect(width).toBe(4096)
    expect(height).toBeLessThan(4096)
    const sampleCount = grid.sampleCounts[0] * grid.sampleCounts[1] + 1
    expect(width * height).toBeGreaterThanOrEqual(sampleCount)
    expect(width * (height - 1)).toBeLessThan(sampleCount)
  })

  it('does not change sample storage when a glyph grows across more cells', () => {
    const ascii = { ...asciiDefaults, size: 8, aspect: 0.1, characterRotation: 90 }
    const small = asciiGrid({ ...ascii, characterScale: 10 }, canvas, [6, 10], 0, 4096)
    const large = asciiGrid({ ...ascii, characterScale: 200 }, canvas, [24, 40], 1, 4096)

    expect(small.sampleFirst).toEqual(large.sampleFirst)
    expect(small.sampleCounts).toEqual(large.sampleCounts)
    expect(small.sampleTextureSize).toEqual(large.sampleTextureSize)
    expect(small.cellCount).toBeLessThan(large.cellCount)
  })

  it('reports an allocation failure if the packed sample grid exceeds the device limit', () => {
    const ascii = { ...asciiDefaults, size: 4, aspect: 0.1, rotation: 45 }
    expect(() => asciiGrid(ascii, { width: 4096, height: 4096 }, [6, 10], 0, 2048)).toThrow('无法分配字符画网格')
  })
})
