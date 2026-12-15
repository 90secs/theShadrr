import { expect, it, vi } from 'vitest'
import { ditherDefaults, patternKinds, type Dither, type Pattern } from './dither'
import { createEditorDocument, editorStorageKey, prepareImageImport, type EditorDocument } from './editor-document'

const dither = (document: EditorDocument, id: string) => {
  const layer = document.getSnapshot().layers.find((layer) => layer.id === id)
  if (layer?.kind !== 'effect' || layer.type !== 'ordered-dither') throw new Error('Missing Dither layer')
  return layer.parameters as Dither
}

function memoryStorage() {
  const records = new Map<string, string>()
  return {
    getItem: (key: string) => records.get(key) ?? null,
    setItem: vi.fn((key: string, value: string) => { records.set(key, value) }),
  }
}

it('remembers each slot and color mode independently across switching, disabling and refreshing', () => {
  const storage = memoryStorage()
  const document = createEditorDocument(storage)
  const first = document.addEffect('ordered-dither')
  const second = document.addEffect('ordered-dither')
  const defaults = dither(document, first)
  expect(defaults).toMatchObject({
    a: { kind: 'bayer', matrix: 4, scale: 2, rotation: 0, aspect: 1, offsetX: 0, offsetY: 0, invert: false },
    dual: false, mix: 50, mode: 'color', linked: true,
    rgb: { levels: 4, strength: 100, bias: 0 },
    gamma: 1, jitter: 0, noise: 0, distortion: 0, seed: 0,
  })
  const wave: Pattern = { ...defaults.a, kind: 'wave', scale: 9.5, rotation: 225, waveform: 'sawtooth', phaseShift: 18 }
  const bayer: Pattern = { ...defaults.b, matrix: 16, offsetX: -1 }
  const red = { levels: 3, strength: 30, bias: -20 }
  const green = { levels: 7, strength: 200, bias: 70 }
  const blue = { levels: 9, strength: 10, bias: 1 }
  const mono = { levels: 17, strength: 75, bias: -50 }
  document.updateParameters(first, { a: wave, b: bayer, dual: true, mix: 72, linked: false, red, green, blue })
  for (const kind of patternKinds) {
    const a = dither(document, first).a
    document.updateParameters(first, { a: { ...a, kind } })
    expect(dither(document, first)).toMatchObject({ a: { kind, scale: 9.5, rotation: 225 }, b: bayer })
  }
  document.updateParameters(first, { mode: 'monochrome', mono, dual: false })
  expect(dither(document, first)).toMatchObject({ mode: 'monochrome', mono, dual: false, b: bayer, mix: 72 })
  document.updateParameters(first, { mode: 'palette', palette: 'Game Boy', paletteStrength: 30, paletteBias: -20 })
  document.updateParameters(first, { mode: 'color', a: { ...dither(document, first).a, kind: 'wave' }, dual: true })

  const restored = createEditorDocument(storage)
  expect(dither(restored, first)).toMatchObject({
    a: wave, b: bayer, dual: true, mix: 72, mode: 'color', linked: false,
    rgb: defaults.rgb, red, green, blue, mono, palette: 'Game Boy', paletteStrength: 30, paletteBias: -20,
  })
  expect(dither(restored, second)).toEqual(defaults)
})

it('accepts extremal settings and rejects malformed Dither patches without altering undo or redo', () => {
  const document = createEditorDocument()
  const id = document.addEffect('ordered-dither')
  const defaults = dither(document, id)
  const low: Pattern = { ...defaults.a, scale: 1, rotation: 0, aspect: 0.1, offsetX: -512, offsetY: -512,
    matrix: 2, blockSize: 1, spread: 0, spacing: 2, hatchSpacing: 2, angle: 0, balance: 0, armLength: 0,
    thickness: 0, roundness: 0, dotRoundness: 0, clusterSize: 2, amplitude: 0, frequency: 0.1,
    waveSpacing: 2, phase: 0, phaseShift: 0 }
  const high: Pattern = { ...defaults.b, scale: 64, rotation: 360, aspect: 10, offsetX: 512, offsetY: 512,
    matrix: 16, blockSize: 8, spread: 100, spacing: 32, hatchSpacing: 32, angle: 180, balance: 100, armLength: 100,
    thickness: 100, roundness: 100, dotRoundness: 100, clusterSize: 16, amplitude: 200, frequency: 10,
    waveSpacing: 32, phase: 360, phaseShift: 360 }
  const lowTone = { levels: 2, strength: 0, bias: -100 }
  const highTone = { levels: 32, strength: 200, bias: 100 }
  const firstEdit = { a: low, b: high, mix: 0, mono: lowTone, rgb: highTone, gamma: 0.1, paletteStrength: 0,
    paletteBias: -100, jitter: 0, noise: 0, distortion: 0, frequency: 0.1, complexity: 1, seed: 0 }
  const secondEdit = { ...firstEdit, a: high, b: low, mix: 100, mono: highTone, rgb: lowTone, gamma: 4, paletteStrength: 200,
    paletteBias: 100, jitter: 100, noise: 100, distortion: 100, frequency: 10, complexity: 6, seed: 999999 }
  document.updateParameters(id, firstEdit)
  document.updateParameters(id, secondEdit)
  document.undo()
  const before = document.getSnapshot()
  expect(dither(document, id)).toMatchObject(firstEdit)
  const invalid = [
    { a: { kind: 'bayer' } }, { b: { ...low, other: 1 } }, { b: null },
    ...[
      { kind: 'unknown' }, { matrix: 3 }, { rotation: 360.1 }, { scale: 65 }, { aspect: 0.09 },
      { offsetX: -513 }, { offsetY: 513 }, { invert: 1 }, { blockSize: 1.5 }, { spread: 101 },
      { spacing: 1 }, { profile: 'curved' }, { hatchSpacing: 33 }, { angle: 181 }, { balance: -1 },
      { armLength: -1 }, { thickness: 101 }, { roundness: Infinity }, { arrangement: 'random' },
      { dotRoundness: NaN }, { clusterSize: 17 }, { waveform: 'noise' }, { amplitude: 201 },
      { frequency: 0 }, { waveSpacing: 2.5 }, { phase: -1 }, { phaseShift: 361 },
    ].map((patch) => ({ a: { ...low, ...patch } })),
    { mode: 'rgb' }, { linked: 'yes' }, { dual: 0 }, { mix: -1 }, { gamma: 4.01 }, { rgb: { ...lowTone, levels: 2.5 } },
    { green: { ...lowTone, strength: 201 } }, { red: { ...lowTone, bias: -101 } }, { blue: { ...lowTone, levels: 33 } },
    { palette: 'nonexistent' }, { palette: 'constructor' }, { custom: ['#abcdef'] }, { custom: Array(2) },
    { custom: Array(17).fill('#abcdef') }, { custom: ['#000', '#ffffff'] }, { palette: 'Custom' },
    { paletteStrength: 201 }, { paletteBias: 101 }, { jitter: -1 }, { noise: 101 }, { distortion: NaN },
    { frequency: Infinity }, { complexity: 1.5 }, { seed: 1000000 }, { unknown: true },
  ]
  for (const patch of invalid) {
    expect(() => document.updateParameters(id, patch as Partial<Dither>), JSON.stringify(patch)).toThrow(RangeError)
    expect(document.getSnapshot()).toBe(before)
  }
  document.updateParameters(id, firstEdit)
  expect(document.getSnapshot()).toBe(before)
  document.redo()
  expect(dither(document, id)).toMatchObject(secondEdit)
})

it('keeps a separate Custom color list across preset selections and restores it through editing history', () => {
  const storage = memoryStorage()
  const document = createEditorDocument(storage)
  const first = document.addEffect('ordered-dither')
  const second = document.addEffect('ordered-dither')
  const custom = ['#132456', '#DBAB17', '#FFFFFF']
  document.updateParameters(first, { mode: 'palette', palette: 'Custom', custom })
  custom.reverse()
  document.updateParameters(first, { palette: 'CGA' })
  expect(dither(document, first)).toMatchObject({ palette: 'CGA', custom: ['#132456', '#DBAB17', '#FFFFFF'] })
  document.updateParameters(first, { palette: 'Custom', custom: ['#000000', '#55FFFF', '#FF55FF', '#D3D3D3'] })
  document.undo()
  expect(dither(document, first)).toMatchObject({ palette: 'CGA', custom: ['#132456', '#DBAB17', '#FFFFFF'] })
  document.updateParameters(first, { palette: 'Custom' })
  expect(dither(document, second).custom).toEqual([])
  expect(dither(createEditorDocument(storage), first)).toEqual(dither(document, first))
})

it('coalesces value gestures, records seed changes, and resets only one layer while retaining panel preferences', () => {
  const storage = memoryStorage()
  const document = createEditorDocument(storage)
  const first = document.addEffect('ordered-dither')
  const second = document.addEffect('ordered-dither')
  document.setLayerVisible(first, false)
  document.setLayerOpacity(first, 0.3)
  document.setLayerBlendMode(first, 'overlay')
  document.updateParameters(second, { seed: 110 })
  expect(document.getSnapshot().ditherSections).toMatchObject({ distortion: false, color: true })

  document.beginGesture()
  for (let step = 1; step < 50; step++) {
    document.updateParameters(first, { a: { ...dither(document, first).a, scale: 2 + step, kind: 'dots' } })
  }
  document.endGesture()
  document.setDitherSectionExpanded('color', false)
  document.setDitherSectionExpanded('distortion', true)
  const preferences = document.getSnapshot().ditherSections
  document.undo()
  expect(dither(document, first)).toEqual(ditherDefaults)
  expect(document.getSnapshot().ditherSections).toEqual(preferences)
  document.setDitherSectionExpanded('composition', false)
  document.redo()
  expect(dither(document, first).a).toMatchObject({ scale: 51, kind: 'dots' })
  expect(document.getSnapshot().ditherSections.composition).toBe(false)
  document.updateParameters(first, { seed: 555 })
  const seeded = dither(document, first)
  document.undo()
  expect(dither(document, first)).toEqual({ ...seeded, seed: 0 })
  document.redo()
  expect(dither(document, first)).toEqual(seeded)

  document.updateParameters(first, { palette: 'Custom', custom: ['#111111', '#EEEEEE'], b: { ...seeded.b, kind: 'cross', armLength: 25 } })
  const beforeReset = dither(document, first)
  document.resetLayerParameters(first)
  expect(document.getSnapshot()).toMatchObject({
    selectedLayerId: second, ditherSections: { ...preferences, composition: false },
    layers: [
      { id: first, parameters: ditherDefaults, visible: false, opacity: 0.3, blendMode: 'overlay' },
      { id: second, parameters: { seed: 110 } },
    ],
  })
  document.undo()
  expect(dither(document, first)).toEqual(beforeReset)
  document.redo()
  expect(dither(document, first)).toEqual(ditherDefaults)
  expect(createEditorDocument(storage).getSnapshot()).toMatchObject({
    ditherSections: { ...preferences, composition: false }, canUndo: false, canRedo: false,
  })
})

it('migrates a 0.3 multi-image document once and retains every layer and recovery target', () => {
  const storage = memoryStorage()
  const document = createEditorDocument(storage)
  const [poster, logo] = [document.importImage({ name: 'poster.png', format: 'png', width: 220, height: 180 }),
    document.importImage({ name: 'logo.png', format: 'png', width: 25, height: 50 })]
  document.selectLayer(poster)
  const mono = document.addEffect('ordered-dither')
  document.selectLayer(logo)
  const rgb = document.addEffect('ordered-dither')
  const noise = document.addEffect('noise')
  document.updateParameters(noise, { seed: 503 })
  document.setLayerVisible(mono, false)
  document.setLayerOpacity(rgb, 0.4)
  document.setLayerBlendMode(rgb, 'screen')
  document.selectLayer(rgb)
  document.setExportSettings({ format: 'webp', quality: 0.55 })
  document.setView({ zoom: 2, pan: { x: -51, y: 20 } })
  const saved = JSON.parse(storage.getItem(editorStorageKey)!)
  const legacyParameters = [{ mode: 'monochrome', levels: 16, size: 1 }, { mode: 'color', levels: 8, size: 16 }]
  saved.layers[1].parameters = legacyParameters[0]
  saved.layers[3].parameters = legacyParameters[1]
  storage.setItem(editorStorageKey, JSON.stringify(saved))
  storage.setItem.mockClear()

  const upgraded = createEditorDocument(storage)
  expect(upgraded.getSnapshot()).toMatchObject({
    canvas: saved.canvas, exportSettings: saved.exportSettings, view: saved.view,
    selectedLayerId: rgb, canUndo: false, canRedo: false,
    layers: [
      { ...saved.layers[0], pixels: null },
      { ...saved.layers[1], parameters: { mode: 'monochrome', mono: { levels: 16 }, a: { scale: 1 }, dual: false } },
      { ...saved.layers[2], pixels: null },
      { ...saved.layers[3], parameters: { mode: 'color', rgb: { levels: 8 }, a: { scale: 16 }, dual: false } },
      saved.layers[4],
    ],
  })
  expect(createEditorDocument(storage).getSnapshot()).toEqual(upgraded.getSnapshot())
  expect(storage.setItem).toHaveBeenCalledTimes(1)
  const prepared = prepareImageImport({ name: 'replacement.png', format: 'png', width: 30, height: 60 })
  const pixels = { width: 30, height: 60 } as HTMLCanvasElement
  expect(upgraded.reimportImage(logo, { ...prepared, pixels })).toBe(true)
  expect(upgraded.getSnapshot().layers[2]).toMatchObject({ id: logo, pixels })

  saved.layers[1].parameters = { ...legacyParameters[0], levels: 17 }
  const invalid = JSON.stringify(saved)
  storage.setItem(editorStorageKey, invalid)
  expect(createEditorDocument(storage).getSnapshot().layers).toEqual([])
  expect(storage.getItem(editorStorageKey)).toBe(invalid)
})
