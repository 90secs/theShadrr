import { expect, it } from 'vitest'
import { asciiCharacterSetLength, asciiDefaults, asciiSectionDefaults, type Ascii, type AsciiColor } from './ascii'
import { createEditorDocument, editorStorageKey, isEffectLayer, prepareImageImport, type EditorDocument } from './editor-document'

function memoryStorage() {
  const values = new Map<string, string>()
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value) },
  }
}

function ascii(document: EditorDocument, id: string) {
  return document.getSnapshot().layers.filter(isEffectLayer).find((layer) => layer.id === id)?.parameters as Ascii
}

const defaultForeground = { mode: 'solid', color: '#FFFFFF', palette: 'Black & White', custom: [] }
const defaultBackground = { mode: 'solid', color: '#000000', palette: 'Black & White', custom: [] }

it('adds ASCII layers with independent parameters and resets Levels when the set changes', () => {
  const document = createEditorDocument()
  const first = document.addEffect('ascii')
  const second = document.addEffect('ascii')
  expect(document.getSnapshot().layers).toEqual([first, second].map((id) => ({
    id, kind: 'effect', type: 'ascii', visible: true, opacity: 1, blendMode: 'normal',
    parameters: {
      characterSet: 'classic', style: 'pixel', mode: 'density', gamma: 1, levels: 10, seed: 0, threshold: 50, invert: false,
      size: 16, aspect: 0.6, characterScale: 100, rotation: 0, characterRotation: 0, offsetX: 0, offsetY: 0, sampling: 'average',
      foreground: defaultForeground, background: defaultBackground, preserveAlpha: true,
    },
  })))

  document.updateParameters(first, { gamma: 1.7, levels: 3 })
  document.updateParameters(first, { mode: 'random', seed: 54321, threshold: 74 })
  document.updateParameters(first, { mode: 'sequence', characterSet: 'extended', levels: 3 })
  const changedSet = { mode: 'sequence', characterSet: 'extended', levels: asciiCharacterSetLength('extended'), gamma: 1.7, seed: 54321, threshold: 74 }
  expect(ascii(document, first)).toMatchObject(changedSet)
  document.undo()
  expect(ascii(document, first)).toMatchObject({ ...changedSet, mode: 'random', characterSet: 'classic', levels: 3 })
  document.redo()
  expect(ascii(document, first)).toMatchObject(changedSet)
  document.updateParameters(first, { characterSet: 'binary' })
  expect(ascii(document, first).levels).toBe(2)
  expect(ascii(document, second)).toEqual(asciiDefaults)
})

it('accepts the ASCII parameter bounds and rejects invalid edits and saved parameters', () => {
  const storage = memoryStorage()
  const document = createEditorDocument(storage)
  const id = document.addEffect('ascii')
  const minimum = {
    gamma: 0.1, levels: 2, seed: 0, threshold: 0, size: 4, aspect: 0.1,
    characterScale: 10, rotation: 0, characterRotation: 0, offsetX: -512, offsetY: -512,
  }
  const maximum = {
    gamma: 4, levels: 10, seed: 999999, threshold: 100, size: 128, aspect: 4,
    characterScale: 200, rotation: 360, characterRotation: 360, offsetX: 512, offsetY: 512,
  }
  document.updateParameters(id, minimum)
  expect(ascii(document, id)).toEqual({ ...asciiDefaults, ...minimum })
  document.updateParameters(id, maximum)
  expect(ascii(document, id)).toEqual({ ...asciiDefaults, ...maximum })
  document.undo()
  const before = document.getSnapshot()
  const raw = storage.getItem(editorStorageKey)!

  const invalid: Parameters<EditorDocument['updateParameters']>[1][] = [
    { characterSet: 'toString' }, { style: 'outline' }, { mode: 'mono' }, { sampling: 'nearest' }, { invert: 0 },
    { gamma: 0.09 }, { gamma: Infinity }, { levels: 1 }, { levels: 11 }, { levels: 2.5 }, { seed: 999999.1 },
    { seed: -1 }, { seed: 1.2 }, { threshold: -1 }, { threshold: 101 }, { size: 3 }, { size: 129 }, { aspect: NaN },
    { aspect: 4.1 }, { characterScale: 9 }, { characterScale: 201 }, { rotation: 361 }, { characterRotation: -1 },
    { offsetX: -513 }, { offsetY: 513 }, { preserveAlpha: 'false' }, { other: 1 },
    { foreground: { ...asciiDefaults.foreground, color: '#fff' } },
    { foreground: { ...asciiDefaults.foreground, palette: 'Custom', custom: ['#FFFFFF'] } },
    { background: { ...asciiDefaults.background, palette: 'toString' } },
    { background: { ...asciiDefaults.background, custom: Array.from({ length: 17 }, () => '#FFFFFF') } },
    { characterSet: 'binary', levels: 3 },
  ]
  for (const parameters of invalid) {
    expect(() => document.updateParameters(id, parameters)).toThrow(RangeError)
    expect(document.getSnapshot()).toBe(before)
    expect(storage.getItem(editorStorageKey)).toBe(raw)
  }
  document.redo()
  expect(ascii(document, id)).toEqual({ ...asciiDefaults, ...maximum })

  const saved = JSON.parse(raw)
  saved.layers[0].parameters.levels = 20
  const corrupt = JSON.stringify(saved)
  storage.setItem(editorStorageKey, corrupt)
  expect(createEditorDocument(storage).getSnapshot().layers).toEqual([])
  expect(storage.getItem(editorStorageKey)).toBe(corrupt)
})

it('groups ASCII value edits and keeps fold preferences across history and reload', () => {
  const storage = memoryStorage()
  const document = createEditorDocument(storage)
  const id = document.addEffect('ascii')
  const other = document.addEffect('ascii')
  const storedArtwork = storage.getItem(editorStorageKey)
  document.setAsciiSectionExpanded('foreground', false)
  document.setDitherSectionExpanded('composition', false)
  expect(storage.getItem(editorStorageKey)).toBe(storedArtwork)
  expect(document.getSnapshot().asciiSections).toEqual({ ...asciiSectionDefaults, foreground: false })
  document.undo()
  expect(document.getSnapshot().layers.map((layer) => layer.id)).toEqual([id])
  document.redo()
  expect(document.getSnapshot().selectedLayerId).toBe(other)

  document.beginGesture()
  for (const size of [20, 30, 40.5]) document.updateParameters(id, { size })
  document.endGesture()
  document.updateParameters(id, { seed: 999999 })
  document.undo()
  expect(ascii(document, id)).toMatchObject({ size: 40.5, seed: 0 })
  document.undo()
  expect(ascii(document, id)).toEqual(asciiDefaults)
  document.setAsciiSectionExpanded('composition', false)
  document.redo()
  document.redo()
  expect(ascii(document, id)).toMatchObject({ size: 40.5, seed: 999999 })

  const restored = createEditorDocument(storage)
  expect(restored.getSnapshot()).toMatchObject({
    asciiSections: { ...asciiSectionDefaults, foreground: false, composition: false },
    ditherSections: { composition: false, color: true }, canUndo: false, canRedo: false,
  })
  storage.setItem('theShadrr.asciiSections.v1', '{broken')
  expect(createEditorDocument(storage).getSnapshot()).toMatchObject({
    asciiSections: asciiSectionDefaults, ditherSections: { composition: false }, layers: document.getSnapshot().layers,
  })
})

it('restores mixed works with independent palettes and resets only one layer’s parameters', () => {
  const storage = memoryStorage()
  const document = createEditorDocument(storage)
  const poster = prepareImageImport({ name: 'poster.png', format: 'png', width: 220, height: 120 })
  const logo = prepareImageImport({ name: 'logo.png', format: 'png', width: 35, height: 40 })
  const [image] = document.importImages([poster])
  const dither = document.addEffect('ordered-dither')
  document.updateParameters(dither, { mode: 'monochrome', levels: 8, size: 3 })
  const [overlay] = document.importImages([logo])
  const v04 = document.getSnapshot()
  expect(createEditorDocument(storage).getSnapshot().layers).toEqual(v04.layers)

  const first = document.addEffect('ascii')
  const second = document.addEffect('ascii')
  document.moveLayer(first, 1)
  document.setLayerOpacity(first, 0.4)
  document.setLayerBlendMode(first, 'overlay')
  document.setLayerVisible(first, false)
  const foreground: AsciiColor = { ...asciiDefaults.foreground, mode: 'palette', palette: 'Custom', custom: ['#112233', '#445566'] }
  const background: AsciiColor = { ...asciiDefaults.background, mode: 'palette', palette: 'Custom', custom: ['#ABCDEF', '#123456'] }
  document.updateParameters(first, { foreground, seed: 749, mode: 'random' })
  document.updateParameters(first, { background })
  document.updateParameters(first, {
    foreground: { ...ascii(document, first).foreground, mode: 'original' },
    background: { ...ascii(document, first).background, mode: 'transparent' },
  })

  const restored = createEditorDocument(storage)
  expect(restored.getSnapshot().layers).toEqual(document.getSnapshot().layers)
  expect(restored.getSnapshot().layers.map((layer) => layer.id)).toEqual([image, first, dither, overlay, second])
  expect(ascii(restored, second)).toEqual(asciiDefaults)
  expect(ascii(restored, first)).toMatchObject({
    foreground: { ...foreground, mode: 'original' }, background: { ...background, mode: 'transparent' }, seed: 749,
  })
  restored.updateParameters(first, {
    foreground: { ...ascii(restored, first).foreground, mode: 'palette' },
    background: { ...ascii(restored, first).background, mode: 'palette' },
  })
  expect(ascii(restored, first)).toMatchObject({ foreground, background })
  for (const [id, prepared] of [[image, poster], [overlay, logo]] as const) {
    const pixels = { width: prepared.image.width, height: prepared.image.height } as HTMLCanvasElement
    expect(restored.reimportImage(id, { ...prepared, pixels })).toBe(true)
  }
  expect(restored.prepareExport().state.layers).toBe(restored.getSnapshot().layers)

  const firstBeforeReset = restored.getSnapshot().layers[1]
  restored.resetLayerParameters(first)
  expect(restored.getSnapshot()).toMatchObject({ selectedLayerId: second, layers: [
    { id: image }, { ...firstBeforeReset, parameters: asciiDefaults }, { id: dither }, { id: overlay }, { id: second, parameters: asciiDefaults },
  ] })
  restored.undo()
  expect(restored.getSnapshot().layers[1]).toEqual(firstBeforeReset)
  restored.redo()
  expect(ascii(restored, first)).toEqual(asciiDefaults)
})
