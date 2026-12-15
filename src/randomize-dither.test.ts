import { expect, it } from 'vitest'
import { ditherDefaults, patternKinds, restoreDither, type Dither } from './dither'
import { createEditorDocument } from './editor-document'
import { palettes } from './palettes'
import { randomizeDither } from './randomize-dither'

function seededSampler() {
  let seed = 42
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 2 ** 32
  }
}

it('samples legal, varied Dither settings while retaining the layer’s custom palette', () => {
  const sample = seededSampler()
  const custom = ['#123456', '#abc123']
  const current = { ...ditherDefaults, custom: [...custom], palette: 'Custom' }
  const results = Array.from({ length: 1024 }, () => randomizeDither(current, sample))
  for (const result of results) {
    restoreDither(result)
    expect(result.custom).toEqual(custom)
  }
  expect(current.palette).toBe('Custom')
  const patterns = results.flatMap((value) => value.dual ? [value.a, value.b] : [value.a])
  expect(new Set(results.map((value) => value.mode))).toEqual(new Set(['color', 'monochrome', 'palette']))
  expect(new Set(results.filter((value) => value.mode === 'palette').map((value) => value.palette))).toEqual(new Set(Object.keys(palettes)))
  expect(new Set(results.map((value) => value.a.kind))).toEqual(new Set(patternKinds))
  expect(new Set(results.filter((value) => value.dual).map((value) => value.b.kind))).toEqual(new Set(patternKinds))
  expect(new Set(patterns.filter((pattern) => pattern.kind === 'wave').map((pattern) => pattern.waveform)))
    .toEqual(new Set(['sine', 'triangle', 'sawtooth', 'square']))
  expect(results.some((value) => !value.dual && !value.linked)).toBe(true)
  expect(patterns.filter((pattern) => pattern.scale <= 16).length).toBeGreaterThan(patterns.length / 2)
  expect(patterns.some((pattern) => pattern.scale > 60)).toBe(true)
  expect(patterns.filter(({ offsetX, offsetY }) => Math.abs(offsetX) <= 16 && Math.abs(offsetY) <= 16).length)
    .toBeGreaterThan(patterns.length / 2)
  expect(patterns.some(({ offsetX, offsetY }) => Math.abs(offsetX) > 480 && Math.abs(offsetY) > 100)).toBe(true)
  expect(results.filter((value) => Math.abs(value.gamma - 1) < 0.4).length).toBeGreaterThan(results.length / 2)
  expect(results.filter((value) => value.distortion <= 25).length).toBeGreaterThan(results.length / 2)
})

it('commits a generated Dither configuration once and restores the actual result on redo and refresh', () => {
  const records = new Map<string, string>()
  const storage = { getItem: (key: string) => records.get(key) ?? null, setItem: (key: string, data: string) => records.set(key, data) }
  const document = createEditorDocument(storage)
  const id = document.addEffect('ordered-dither')
  const neighbor = document.addEffect('ordered-dither')
  document.updateParameters(id, { mode: 'palette', palette: 'Custom', custom: ['#123456', '#ABC123'] })
  document.setLayerVisible(id, false)
  document.setLayerOpacity(id, 0.3)
  document.setLayerBlendMode(id, 'hard-light')
  document.setDitherSectionExpanded('distortion', true)
  const before = document.getSnapshot()
  const target = before.layers[0]
  if (target.kind !== 'effect') throw new Error('Missing Dither layer')
  const current = target.parameters as Dither
  const result = randomizeDither(current, seededSampler())
  expect(result).not.toEqual(current)
  document.updateParameters(id, result)
  const after = document.getSnapshot()
  expect(after).toMatchObject({
    ditherSections: { distortion: true },
    selectedLayerId: neighbor,
    layers: [{ id, visible: false, opacity: 0.3, blendMode: 'hard-light', parameters: result }, before.layers[1]],
  })
  expect(result.custom).toEqual(current.custom)

  document.undo()
  expect(document.getSnapshot().layers).toEqual(before.layers)
  document.redo()
  expect(document.getSnapshot()).toEqual(after)
  expect(createEditorDocument(storage).getSnapshot()).toEqual({ ...after, canUndo: false, canRedo: false })
})
