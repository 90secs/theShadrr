import { describe, expect, it } from 'vitest'
import { asciiSectionDefaults } from './ascii'
import { ditherDefaults, ditherSectionDefaults } from './dither'
import { createEditorDocument, editorStorageKey, isEffectLayer, isImageLayer, prepareImageImport, type EditorDocument } from './editor-document'

const effectLayers = (document: EditorDocument) => document.getSnapshot().layers.filter(isEffectLayer)

it('undoes an image drag in one step and resets the image to its initial fit without changing composition or order', () => {
  const document = createEditorDocument()
  const poster = document.importImage({ name: 'poster.png', format: 'png', width: 240, height: 160 })
  const logo = document.importImage({ name: 'logo.png', format: 'png', width: 480, height: 160 })
  document.moveLayer(logo, 0)
  document.setLayerVisible(logo, false)
  document.setLayerOpacity(logo, 0.4)
  document.setLayerBlendMode(logo, 'screen')
  document.updateImageTransform(logo, { scale: 0.75 })

  document.beginGesture()
  document.updateImageTransform(logo, { x: -12 })
  document.updateImageTransform(logo, { x: -18.5, y: 34 })
  document.endGesture()
  expect(document.getSnapshot().layers[0]).toMatchObject({ transform: { x: -18.5, y: 34, scale: 0.75 } })
  document.undo()
  expect(document.getSnapshot().layers[0]).toMatchObject({ transform: { x: 0, y: 40, scale: 0.75 } })
  document.redo()

  document.resetLayerParameters(logo)
  expect(document.getSnapshot().layers).toMatchObject([
    { id: logo, visible: false, opacity: 0.4, blendMode: 'screen', transform: { x: 0, y: 40, scale: 0.5 } },
    { id: poster },
  ])
  document.undo()
  expect(document.getSnapshot().layers[0]).toMatchObject({ transform: { x: -18.5, y: 34, scale: 0.75 } })
})

it('composes a batch on the first image’s canvas and undoes it as one edit', () => {
  const document = createEditorDocument()
  const [poster, texture, logo] = document.importImages([
    prepareImageImport({ name: 'poster.png', format: 'png', width: 240, height: 160 }),
    prepareImageImport({ name: 'texture.jpg', format: 'jpg', width: 480, height: 200 }),
    prepareImageImport({ name: 'logo.webp', format: 'webp', width: 40, height: 20 }),
  ])

  expect(document.getSnapshot()).toMatchObject({
    canvas: { width: 240, height: 160 },
    selectedLayerId: logo,
    layers: [
      { kind: 'image', id: poster, image: { name: 'poster.png' }, transform: { x: 0, y: 0, scale: 1 } },
      { kind: 'image', id: texture, image: { name: 'texture.jpg' }, transform: { x: 0, y: 30, scale: 0.5 } },
      { kind: 'image', id: logo, image: { name: 'logo.webp' }, transform: { x: 100, y: 70, scale: 1 }, initialTransform: { x: 100, y: 70, scale: 1 } },
    ],
  })
  document.undo()
  expect(document.getSnapshot()).toMatchObject({ canvas: null, selectedLayerId: null, layers: [], canUndo: false })
  document.redo()
  expect(document.getSnapshot().layers.map(({ id }) => id)).toEqual([poster, texture, logo])
})

it('keeps the canvas and effects when the image is hidden or deleted through history', () => {
  const document = createEditorDocument()
  const imageId = document.importImages([preparedWithPixels('poster.png', 240, 160)])[0]
  const effectId = document.addEffect('noise')
  document.selectLayer(imageId)
  document.setLayerVisible(imageId, false)
  expect(() => document.prepareExport()).toThrow()

  document.removeLayer(imageId)
  expect(document.getSnapshot()).toMatchObject({
    canvas: { width: 240, height: 160 },
    layers: [{ id: effectId }],
    selectedLayerId: effectId,
  })
  document.undo()
  expect(document.getSnapshot()).toMatchObject({
    canvas: { width: 240, height: 160 },
    layers: [{ id: imageId, visible: false }, { id: effectId }],
    selectedLayerId: imageId,
  })
  document.undo()
  expect(document.prepareExport().filename).toBe('poster-theshadrr.png')
  document.redo()
  document.redo()
  expect(document.getSnapshot().layers.map(({ id }) => id)).toEqual([effectId])

  document.importImage({ name: 'replacement.jpg', format: 'jpg', width: 320, height: 80 })
  expect(document.getSnapshot()).toMatchObject({
    canvas: { width: 240, height: 160 },
    layers: [{ id: effectId }, { kind: 'image', image: { name: 'replacement.jpg' } }],
  })
})

it('starts a new canvas as one edit and lets the next import establish its dimensions', () => {
  const document = createEditorDocument()
  const poster = document.importImage({ name: 'poster.png', format: 'png', width: 240, height: 160 })
  const noise = document.addEffect('noise')
  const view = { zoom: 2, pan: { x: 16, y: -8 } }
  const exportSettings = { format: 'jpg', quality: 0.8 } as const
  document.setView(view)
  document.setExportSettings(exportSettings)

  document.newCanvas()
  expect(document.getSnapshot()).toMatchObject({ canvas: null, layers: [], selectedLayerId: null, view: { zoom: 1, pan: { x: 0, y: 0 } }, exportSettings })
  document.undo()
  expect(document.getSnapshot()).toMatchObject({ canvas: { width: 240, height: 160 }, layers: [{ id: poster }, { id: noise }], selectedLayerId: noise, view })
  document.redo()
  const replacement = document.importImage({ name: 'replacement.jpg', format: 'jpg', width: 320, height: 80 })
  expect(document.getSnapshot()).toMatchObject({ canvas: { width: 320, height: 80 }, layers: [{ id: replacement }], selectedLayerId: replacement })
})

it('preserves existing edits, view, and history when appending images or committing an empty batch', () => {
  const document = createEditorDocument()
  const poster = document.importImage({ name: 'poster.png', format: 'png', width: 240, height: 160 })
  const view = { zoom: 2, pan: { x: 16, y: -8 } }
  document.setView(view)
  const before = document.getSnapshot()
  expect(document.importImages([])).toEqual([])
  expect(document.getSnapshot()).toBe(before)

  const logo = document.importImage({ name: 'logo.webp', format: 'webp', width: 40, height: 20 })
  document.moveLayer(logo, 0)
  expect(document.getSnapshot()).toMatchObject({
    canvas: { width: 240, height: 160 }, view, selectedLayerId: logo, layers: [{ id: logo }, { id: poster }],
  })
  document.undo()
  document.undo()
  expect(document.getSnapshot()).toMatchObject({ view, selectedLayerId: poster, layers: [{ id: poster }] })
})

it('reorders images and effects across each other while preserving selection through history', () => {
  const document = createEditorDocument()
  const poster = document.importImage({ name: 'poster.png', format: 'png', width: 240, height: 160 })
  const noise = document.addEffect('noise')
  const logo = document.importImage({ name: 'logo.png', format: 'png', width: 40, height: 20 })
  document.moveLayer(logo, 0)
  expect(document.getSnapshot().layers.map(({ id }) => id)).toEqual([logo, poster, noise])
  document.moveLayer(noise, 0)
  expect(document.getSnapshot().layers.map(({ id }) => id)).toEqual([noise, logo, poster])
  document.undo()
  document.undo()
  expect(document.getSnapshot().layers.map(({ id }) => id)).toEqual([poster, noise, logo])
  document.redo()
  document.redo()
  expect(document.getSnapshot()).toMatchObject({ selectedLayerId: logo, layers: [{ id: noise }, { id: logo }, { id: poster }] })
})

it('adds effects immediately above either selected layer type or at the top without selection', () => {
  const document = createEditorDocument()
  const poster = document.importImage({ name: 'poster.png', format: 'png', width: 240, height: 160 })
  const logo = document.importImage({ name: 'logo.png', format: 'png', width: 40, height: 20 })

  document.selectLayer(poster)
  const dither = document.addEffect('ordered-dither')
  expect(document.getSnapshot()).toMatchObject({ selectedLayerId: dither, layers: [{ id: poster }, { id: dither }, { id: logo }] })

  const noise = document.addEffect('noise')
  expect(document.getSnapshot()).toMatchObject({ selectedLayerId: noise, layers: [{ id: poster }, { id: dither }, { id: noise }, { id: logo }] })

  document.selectLayer(null)
  const blur = document.addEffect('gaussian-blur')
  expect(document.getSnapshot()).toMatchObject({ selectedLayerId: blur, layers: [{ id: poster }, { id: dither }, { id: noise }, { id: logo }, { id: blur }] })
})

it('prepares full-resolution local exports with format-specific transparency and quality', () => {
  const document = createEditorDocument()
  expect(() => document.prepareExport()).toThrow()
  document.importImages([preparedWithPixels('art.source.png', 6000, 3000)])
  document.addEffect('noise')
  document.setView({ zoom: 0.2, pan: { x: 42, y: 50 } })
  expect(document.prepareExport()).toMatchObject({ mimeType: 'image/png', background: null, quality: undefined, filename: 'art.source-theshadrr.png', state: { canvas: { width: 4096, height: 2048 }, layers: [{ kind: 'image' }, { type: 'noise' }] } })
  document.setExportSettings({ format: 'jpg', quality: 0.8 })
  expect(document.prepareExport()).toMatchObject({ mimeType: 'image/jpeg', background: '#ffffff', quality: 0.8, filename: 'art.source-theshadrr.jpg' })
  document.setExportSettings({ format: 'webp', quality: 0 })
  expect(document.prepareExport()).toMatchObject({ mimeType: 'image/webp', background: null, quality: 0 })
})

function memoryStorage() {
  const values = new Map<string, string>()
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value) } }
}

function preparedWithPixels(name: string, width: number, height: number) {
  // The document holds session canvases by reference. Browser acceptance verifies their pixels.
  const prepared = prepareImageImport({ name, format: 'png', width, height })
  const pixels = { width: prepared.image.width, height: prepared.image.height } as HTMLCanvasElement
  return { ...prepared, pixels }
}

it('rejects unsupported export formats and invalid quality without changing the document', () => {
  const document = createEditorDocument()
  const before = document.getSnapshot()
  // @ts-expect-error Runtime callers can supply unsupported formats.
  expect(() => document.setExportSettings({ format: 'gif', quality: 0.9 })).toThrow()
  for (const quality of [-0.1, 1.1, NaN, Infinity]) expect(() => document.setExportSettings({ format: 'jpg', quality })).toThrow()
  expect(document.getSnapshot()).toBe(before)
  document.setExportSettings({ format: 'webp', quality: 1 })
  expect(document.getSnapshot().exportSettings).toEqual({ format: 'webp', quality: 1 })
})

it('persists undo and redo results and every supported effect alongside image metadata', () => {
  const storage = memoryStorage()
  const document = createEditorDocument(storage)
  document.importImage({ name: 'secret-file.png', format: 'png', width: 100, height: 50 })
  for (const type of ['noise', 'halftone', 'color-map', 'mesh-gradient', 'pixel-stretch', 'gaussian-blur', 'ordered-dither', 'ascii', 'rgb-channel-offset'] as const) document.addEffect(type)
  document.undo()
  expect(createEditorDocument(storage).getSnapshot().layers).toHaveLength(9)
  document.redo()
  expect(createEditorDocument(storage).getSnapshot().layers).toEqual(document.getSnapshot().layers)
})

it('keeps editing usable when browser storage is blocked or full', () => {
  const document = createEditorDocument({ getItem() { throw new Error('blocked') }, setItem() { throw new Error('full') } })
  const id = document.addEffect('noise')
  document.updateParameters(id, { intensity: 0.9 })
  document.undo()
  expect(effectLayers(document)[0].parameters.intensity).toBe(0.3)
  document.redo()
  expect(effectLayers(document)[0].parameters.intensity).toBe(0.9)
})

it('ignores corrupt, obsolete and invalid saved documents and allows fresh editing', () => {
  const storage = memoryStorage()
  const document = createEditorDocument(storage)
  document.addEffect('noise')
  const valid = JSON.parse(storage.getItem(editorStorageKey)!)
  const invalid = [null, {}, { ...valid, version: 0 }, { ...valid, layers: null },
    { ...valid, layers: [{ ...valid.layers[0], type: 'unknown' }] },
    { ...valid, layers: [{ ...valid.layers[0], parameters: { intensity: 5 } }] },
    { ...valid, layers: [{ ...valid.layers[0], visible: 'false' }] },
    { ...valid, layers: [{ ...valid.layers[0], opacity: 2 }] },
    { ...valid, layers: [{ ...valid.layers[0], blendMode: 'unknown' }] },
    { ...valid, layers: [valid.layers[0], valid.layers[0]] },
    { ...valid, selectedLayerId: 'missing' }, { ...valid, view: { zoom: -1, pan: { x: 0, y: 0 } } },
    { ...valid, canvas: { width: 4097, height: 128 } }, { ...valid, exportSettings: { format: 'webp', quality: 2 } }]
  for (const raw of ['{broken', ...invalid.map((data) => JSON.stringify(data))]) {
    storage.setItem(editorStorageKey, raw)
    const restored = createEditorDocument(storage)
    expect(restored.getSnapshot().layers).toEqual([])
    expect(() => restored.addEffect('noise')).not.toThrow()
    expect(createEditorDocument(storage).getSnapshot().layers).toHaveLength(1)
  }
})

it('keeps a corrupt current document and its prior settings intact until editing starts', () => {
  const storage = memoryStorage()
  const legacyKey = 'theShadrr.editor.v1'
  const legacy = JSON.stringify({
    version: 1, needsImageReimport: true, selectedLayerId: null, layers: [],
    view: { zoom: 1, pan: { x: 0, y: 0 } },
  })
  storage.setItem(legacyKey, '{broken')
  expect(createEditorDocument(storage).getSnapshot().layers).toEqual([])
  expect(storage.getItem(editorStorageKey)).toBeNull()
  storage.setItem(legacyKey, legacy)
  storage.setItem(editorStorageKey, '{broken')
  const restored = createEditorDocument(storage)
  expect(restored.getSnapshot().layers).toEqual([])
  expect(storage.getItem(editorStorageKey)).toBe('{broken')
  const image = restored.importImage({ name: 'fresh.png', format: 'png', width: 20, height: 10 })
  expect(createEditorDocument(storage).getSnapshot().layers).toMatchObject([{ id: image }])
  expect(storage.getItem(legacyKey)).toBe(legacy)
})

it('recovers edited layers, canvas, and preferences without session pixels or history', () => {
  const storage = memoryStorage()
  const document = createEditorDocument(storage)
  const poster = document.importImages([preparedWithPixels('private.png', 100, 100)])[0]
  const noise = document.addEffect('noise')
  const logo = document.importImages([preparedWithPixels('private.png', 20, 10)])[0]
  const mesh = document.addEffect('mesh-gradient')
  document.updateParameters(noise, { intensity: 0.7, colored: true, seed: 42 })
  document.setLayerVisible(logo, false)
  document.setLayerOpacity(noise, 0.4)
  document.setLayerBlendMode(logo, 'screen')
  document.updateImageTransform(logo, { x: -5, y: 14, scale: 0.75 })
  document.moveLayer(mesh, 1)
  document.selectLayer(logo)
  document.setView({ zoom: 2, pan: { x: 15, y: -20 } })
  document.setExportSettings({ format: 'webp', quality: 0.55 })
  const restored = createEditorDocument(storage)
  expect(restored.getSnapshot()).toMatchObject({
    layers: [
      { id: poster, image: { name: 'private.png', width: 100, height: 100 }, pixels: null },
      { id: mesh },
      { id: noise, parameters: { intensity: 0.7, colored: true, seed: 42 }, opacity: 0.4 },
      { id: logo, image: { name: 'private.png', width: 20, height: 10 }, pixels: null, visible: false, blendMode: 'screen',
        transform: { x: -5, y: 14, scale: 0.75 }, initialTransform: { x: 40, y: 45, scale: 1 } },
    ],
    selectedLayerId: logo, view: { zoom: 2, pan: { x: 15, y: -20 } },
    canvas: { width: 100, height: 100 }, exportSettings: { format: 'webp', quality: 0.55 }, canUndo: false, canRedo: false,
  })
  expect(storage.getItem(editorStorageKey)).not.toMatch(/pixels|thumbnail|data:|blob:/)
})

it('restores a same-named layer by ID while preserving transform, composition, and selection', () => {
  const storage = memoryStorage()
  const document = createEditorDocument(storage)
  const [poster, logo] = document.importImages([preparedWithPixels('same.png', 100, 100), preparedWithPixels('same.png', 20, 10)])
  document.updateImageTransform(logo, { x: -5, y: 14, scale: 0.75 })
  document.setLayerOpacity(logo, 0.4)
  document.setLayerBlendMode(logo, 'screen')
  document.selectLayer(poster)

  const restored = createEditorDocument(storage)
  const replacement = preparedWithPixels('new.png', 35, 55)
  expect(restored.reimportImage(logo, replacement)).toBe(true)
  expect(restored.getSnapshot()).toMatchObject({
    canvas: { width: 100, height: 100 }, selectedLayerId: poster,
    layers: [
      { id: poster, image: { name: 'same.png' }, pixels: null },
      { id: logo, image: { name: 'new.png', width: 35, height: 55 }, pixels: replacement.pixels, opacity: 0.4, blendMode: 'screen',
        transform: { x: -5, y: 14, scale: 0.75 }, initialTransform: { x: 40, y: 45, scale: 1 } },
    ],
  })
  const after = restored.getSnapshot()
  expect(restored.reimportImage(logo, preparedWithPixels('superseded.png', 1, 1))).toBe(false)
  expect(restored.getSnapshot()).toBe(after)
  restored.undo()
  expect(restored.getSnapshot().layers[1]).toMatchObject({ id: logo, image: { name: 'same.png' }, pixels: null })
  restored.redo()
  const appended = restored.importImages([preparedWithPixels('same.png', 15, 15)])[0]
  expect(restored.getSnapshot().layers).toMatchObject([{ id: poster, pixels: null }, { id: logo, pixels: replacement.pixels }, { id: appended }])
})

it('migrates 0.2 processing order and keeps a stable bottom-layer target for its original', () => {
  const storage = memoryStorage()
  const legacyKey = 'theShadrr.editor.v1'
  const legacy = JSON.stringify({
    version: 1, needsImageReimport: true, selectedLayerId: 'dither',
    view: { zoom: 1.5, pan: { x: 8, y: -6 } },
    layers: [
      { id: 'legacy-original', type: 'noise', parameters: { intensity: 0.75, size: 3, colored: true, seed: 23 }, visible: false, opacity: 0.8, blendMode: 'screen' },
      { id: 'dither', type: 'ordered-dither', parameters: { mode: 'monochrome', levels: 5, size: 4 }, visible: true, opacity: 0.6, blendMode: 'normal' },
    ],
  })
  storage.setItem(legacyKey, legacy)
  const restored = createEditorDocument(storage)
  expect(restored.getSnapshot()).toMatchObject({
    canvas: null, selectedLayerId: 'dither', view: { zoom: 1.5, pan: { x: 8, y: -6 } },
    layers: [
      { kind: 'image', image: null, pixels: null, transform: { x: 0, y: 0, scale: 1 } },
      { id: 'legacy-original', type: 'noise', parameters: { intensity: 0.75, size: 3, colored: true, seed: 23 }, visible: false, opacity: 0.8, blendMode: 'screen' },
      { id: 'dither', type: 'ordered-dither', parameters: { mode: 'monochrome', mono: { levels: 5 }, a: { scale: 4 } }, visible: true, opacity: 0.6, blendMode: 'normal' },
    ],
  })
  const original = restored.getSnapshot().layers[0].id
  expect(original).not.toBe('legacy-original')
  expect(createEditorDocument(storage).getSnapshot().layers[0].id).toBe(original)
  expect(storage.getItem(editorStorageKey)).toBeNull()
  expect(restored.reimportImage(original, preparedWithPixels('poster.png', 180, 120))).toBe(true)
  expect(restored.getSnapshot()).toMatchObject({
    canvas: { width: 180, height: 120 }, selectedLayerId: 'dither', view: { zoom: 1.5, pan: { x: 8, y: -6 } },
    layers: [{ id: original, image: { name: 'poster.png' } }, { id: 'legacy-original' }, { id: 'dither' }],
  })
  expect(storage.getItem(legacyKey)).toBe(legacy)
  expect(createEditorDocument(storage).getSnapshot().layers[0]).toMatchObject({ id: original, image: { name: 'poster.png' }, pixels: null })

  restored.undo()
  const appended = restored.importImages([preparedWithPixels('ordinary.png', 30, 20)])[0]
  expect(restored.getSnapshot()).toMatchObject({
    canvas: { width: 30, height: 20 }, layers: [{ id: original, image: null }, { id: 'legacy-original' }, { id: 'dither' }, { id: appended }],
  })
  expect(restored.reimportImage(original, preparedWithPixels('poster.png', 180, 120))).toBe(true)
  expect(restored.getSnapshot()).toMatchObject({
    canvas: { width: 30, height: 20 }, layers: [{ id: original, image: { name: 'poster.png' } }, { id: 'legacy-original' }, { id: 'dither' }, { id: appended }],
  })
})

it('blocks export while any missing layer is visible, even at zero opacity', () => {
  const storage = memoryStorage()
  const document = createEditorDocument(storage)
  const [poster, logo] = document.importImages([preparedWithPixels('poster.png', 100, 100), preparedWithPixels('logo.png', 20, 10)])
  document.setLayerOpacity(logo, 0)
  const restored = createEditorDocument(storage)
  restored.reimportImage(poster, preparedWithPixels('poster.png', 100, 100))
  expect(() => restored.prepareExport()).toThrow('请重新导入或隐藏缺失的图像层后再导出。')
  restored.setLayerVisible(logo, false)
  expect(restored.prepareExport().filename).toBe('poster-theshadrr.png')
  restored.setLayerVisible(poster, false)
  expect(() => restored.prepareExport()).toThrow('请先显示或导入图片。')
})

it('undoes and redoes an added layer with its stable identity and selection', () => {
  const document = createEditorDocument()
  expect(document.getSnapshot()).toMatchObject({ canUndo: false, canRedo: false })
  const id = document.addEffect('noise')
  document.undo()
  expect(document.getSnapshot()).toMatchObject({ layers: [], selectedLayerId: null, canUndo: false, canRedo: true })
  document.redo()
  expect(document.getSnapshot()).toMatchObject({ layers: [{ id }], selectedLayerId: id, canUndo: true, canRedo: false })
})

it('round trips edits, selection, order, removal, and reset through document history', () => {
  const document = createEditorDocument()
  const first = document.addEffect('noise')
  const second = document.addEffect('mesh-gradient')
  const edits = [
    () => document.selectLayer(first),
    () => document.moveLayer(second, 0),
    () => document.setLayerVisible(first, false),
    () => document.updateParameters(first, { intensity: 0.8, seed: 42 }),
    () => document.setLayerOpacity(first, 0.4),
    () => document.setLayerBlendMode(first, 'screen'),
    () => document.resetLayerParameters(first),
    () => document.removeLayer(first),
    () => document.selectLayer(null),
    () => document.updateParameters(second, { points: [{ color: '#000000', x: 0, y: 0 }, { color: '#ffffff', x: 1, y: 1 }] }),
    () => document.resetLayerParameters(second),
  ]
  const visible = () => ({ layers: document.getSnapshot().layers, selectedLayerId: document.getSnapshot().selectedLayerId })
  const states = [visible()]
  for (const edit of edits) { edit(); states.push(visible()) }
  for (let i = states.length - 2; i >= 0; i--) { document.undo(); expect(visible()).toEqual(states[i]) }
  for (const state of states.slice(1)) { document.redo(); expect(visible()).toEqual(state) }
})

it('keeps the latest 50 undo states and safely stops at both history ends', () => {
  const document = createEditorDocument()
  document.undo()
  document.redo()
  const id = document.addEffect('noise')
  for (let seed = 2; seed <= 61; seed++) document.updateParameters(id, { seed })
  for (let i = 0; i < 50; i++) document.undo()
  expect(effectLayers(document)[0].parameters.seed).toBe(11)
  expect(document.getSnapshot().canUndo).toBe(false)
  const oldest = document.getSnapshot()
  document.undo()
  expect(document.getSnapshot()).toBe(oldest)
  for (let i = 0; i < 50; i++) document.redo()
  expect(effectLayers(document)[0].parameters.seed).toBe(61)
  expect(document.getSnapshot().canRedo).toBe(false)
  const latest = document.getSnapshot()
  document.redo()
  expect(document.getSnapshot()).toBe(latest)
})

it('preserves redo after no-op or invalid edits and discards it after a new edit', () => {
  const document = createEditorDocument()
  const id = document.addEffect('noise')
  document.updateParameters(id, { intensity: 0.8 })
  document.undo()
  const before = document.getSnapshot()
  document.selectLayer(id)
  document.moveLayer(id, 0)
  document.setLayerVisible(id, true)
  document.setLayerOpacity(id, 1)
  document.setLayerBlendMode(id, 'normal')
  document.updateParameters(id, { intensity: 0.3 })
  document.resetLayerParameters(id)
  expect(() => document.updateParameters(id, { intensity: 2 })).toThrow()
  expect(document.getSnapshot()).toBe(before)
  document.setLayerOpacity(id, 0.5)
  expect(document.getSnapshot().canRedo).toBe(false)
  document.redo()
  expect(document.getSnapshot().layers[0]).toMatchObject({ opacity: 0.5, parameters: { intensity: 0.3 } })
  document.undo()
  document.undo()
  expect(document.getSnapshot()).toMatchObject({ layers: [], canUndo: false })
})

it('undoes and redoes the first image import with the effects and canvas view intact', () => {
  const document = createEditorDocument()
  const effectId = document.addEffect('noise')
  const previousView = { zoom: 2, pan: { x: 20, y: -30 } }
  document.setView(previousView)
  const imageId = document.importImage({ name: 'first.png', format: 'png', width: 100, height: 80 })
  document.undo()
  expect(document.getSnapshot()).toMatchObject({ canvas: null, layers: [{ id: effectId }], view: previousView })
  document.redo()
  expect(document.getSnapshot()).toMatchObject({
    canvas: { width: 100, height: 80 },
    layers: [{ id: effectId }, { id: imageId, image: { name: 'first.png' } }],
    view: { zoom: 1, pan: { x: 0, y: 0 } },
  })
})

it('validates blur radius atomically, including zero and the maximum radius', () => {
  const document = createEditorDocument()
  const id = document.addEffect('gaussian-blur')
  for (const radius of [0, 0.5, 64]) {
    document.updateParameters(id, { radius })
    expect(effectLayers(document)[0].parameters).toEqual({ radius })
  }
  const before = document.getSnapshot()
  const invalidParameters: Record<string, number | string>[] = [{ radius: -1 }, { radius: 65 }, { radius: NaN }, { radius: Infinity }, { radius: '8' }, { radius: 8, intensity: 1 }]
  for (const parameters of invalidParameters) {
    expect(() => document.updateParameters(id, parameters)).toThrow(RangeError)
    expect(document.getSnapshot()).toBe(before)
  }
})

it('adds and resets Gaussian blur while retaining its composition and order', () => {
  const document = createEditorDocument()
  const noise = document.addEffect('noise')
  const blur = document.addEffect('gaussian-blur')
  expect(document.getSnapshot().layers[1]).toMatchObject({ id: blur, parameters: { radius: 8 }, visible: true, opacity: 1, blendMode: 'normal' })
  document.updateParameters(blur, { radius: 24 })
  document.setLayerOpacity(blur, 0.4)
  document.setLayerBlendMode(blur, 'screen')
  document.setLayerVisible(blur, false)
  document.moveLayer(blur, 0)
  document.resetLayerParameters(blur)
  expect(document.getSnapshot().layers.map((layer) => layer.id)).toEqual([blur, noise])
  expect(document.getSnapshot().layers[0]).toMatchObject({ parameters: { radius: 8 }, visible: false, opacity: 0.4, blendMode: 'screen' })
  expect(document.getSnapshot().selectedLayerId).toBe(blur)
})

describe('Editor Document', () => {
  it('validates pixel stretch edits atomically and accepts parameter boundaries', () => {
    const document = createEditorDocument()
    const id = document.addEffect('pixel-stretch')
    const before = document.getSnapshot()
    const invalidParameters: Record<string, number | string>[] = [{ direction: 'diagonal' }, { distance: -1 }, { distance: 4097 }, { distance: 0.5 }, { distance: NaN }, { density: -0.1 }, { density: 1.1 }, { density: Infinity }, { seed: -1 }, { seed: 1000000 }, { seed: 1.5 }, { seed: '1' }, { direction: 'vertical', intensity: 1 }]
    for (const parameters of invalidParameters) {
      expect(() => document.updateParameters(id, parameters)).toThrow()
      expect(document.getSnapshot()).toBe(before)
    }
    document.updateParameters(id, { direction: 'vertical', distance: 0, density: 0, seed: 0 })
    expect(effectLayers(document)[0].parameters).toEqual({ direction: 'vertical', distance: 0, density: 0, seed: 0 })
    document.updateParameters(id, { direction: 'horizontal', distance: 4096, density: 1, seed: 999999 })
    expect(effectLayers(document)[0].parameters).toEqual({ direction: 'horizontal', distance: 4096, density: 1, seed: 999999 })
  })
  it('adds pixel stretch with defaults and resets it within the shared chain', () => {
    const document = createEditorDocument()
    const noise = document.addEffect('noise')
    const id = document.addEffect('pixel-stretch')
    expect(document.getSnapshot().selectedLayerId).toBe(id)
    expect(document.getSnapshot().layers[1]).toMatchObject({ type: 'pixel-stretch', parameters: { direction: 'horizontal', distance: 160, density: 0.35, seed: 1 } })
    document.updateParameters(id, { direction: 'vertical', distance: 300, density: 0.8, seed: 42 })
    document.moveLayer(id, 0)
    document.setLayerVisible(id, false)
    document.setLayerOpacity(id, 0.4)
    document.setLayerBlendMode(id, 'difference')
    expect(effectLayers(document)[0].parameters).toEqual({ direction: 'vertical', distance: 300, density: 0.8, seed: 42 })
    document.resetLayerParameters(id)
    expect(document.getSnapshot().layers[0]).toMatchObject({ id, parameters: { direction: 'horizontal', distance: 160, density: 0.35, seed: 1 }, visible: false, opacity: 0.4, blendMode: 'difference' })
    expect(document.getSnapshot().layers[1].id).toBe(noise)
  })
  it('manages mesh points with atomic bounds, independent copies and shared composition', () => {
    const document = createEditorDocument()
    const noise = document.addEffect('noise')
    const id = document.addEffect('mesh-gradient')
    const defaults = effectLayers(document)[1].parameters
    const point = { color: '#ff0000', x: 0, y: 1 }
    for (const points of [[], [point], Array(2), Array(6).fill(point), [{ ...point, x: NaN }, point], [{ ...point, x: -0.1 }, point], [{ ...point, y: 2 }, point], [{ ...point, color: 'red' }, point]]) {
      const before = document.getSnapshot()
      expect(() => document.updateParameters(id, { points })).toThrow()
      expect(document.getSnapshot()).toBe(before)
    }
    for (const blur of [-1, 1.1, NaN, Infinity]) expect(() => document.updateParameters(id, { blur })).toThrow()
    const points = Array.from({ length: 5 }, () => ({ ...point }))
    expect(defaults).toEqual({ points: [{ color: '#172554', x: 0.2, y: 0.25 }, { color: '#a3e635', x: 0.8, y: 0.3 }, { color: '#f5a9cb', x: 0.5, y: 0.8 }], blur: 0.5 })
    document.updateParameters(id, { points, blur: 0 })
    points[0].x = 0.8
    expect(effectLayers(document)[1].parameters.points).toEqual(Array(5).fill(point))
    document.updateParameters(id, { points: [point, { color: '#ABCDEF', x: 1, y: 0 }], blur: 1 })
    document.moveLayer(id, 0)
    document.setLayerVisible(id, false)
    document.setLayerOpacity(id, 0.4)
    document.setLayerBlendMode(id, 'screen')
    document.resetLayerParameters(id)
    expect(document.getSnapshot().layers[0]).toMatchObject({ id, parameters: defaults, visible: false, opacity: 0.4, blendMode: 'screen' })
    expect(document.getSnapshot().layers[1].id).toBe(noise)
  })
  it('validates color mapping colors and intensity atomically at their boundaries', () => {
    const document = createEditorDocument()
    const id = document.addEffect('color-map')
    const before = document.getSnapshot()
    const invalidParameters: Record<string, number | string>[] = [{ shadows: '#fff' }, { midtones: 'red' }, { highlights: '#gg0000' }, { highlights: '#ffffffff' }, { shadows: 5 }, { intensity: -0.1 }, { intensity: 1.1 }, { intensity: NaN }, { intensity: Infinity }, { intensity: '0.5' }, { size: 2 }, { intensity: 0.5, seed: 1 }]
    for (const parameters of invalidParameters) {
      expect(() => document.updateParameters(id, parameters)).toThrow()
      expect(document.getSnapshot()).toBe(before)
    }
    document.updateParameters(id, { shadows: '#000000', midtones: '#ABCDEF', highlights: '#ffffff', intensity: 0 })
    expect(effectLayers(document)[0].parameters).toEqual({ shadows: '#000000', midtones: '#ABCDEF', highlights: '#ffffff', intensity: 0 })
    document.updateParameters(id, { intensity: 1 })
    expect(effectLayers(document)[0].parameters.intensity).toBe(1)
  })
  it('adds, adjusts and resets color mapping within the shared effect chain', () => {
    const document = createEditorDocument()
    const noise = document.addEffect('noise')
    const id = document.addEffect('color-map')
    expect(document.getSnapshot().selectedLayerId).toBe(id)
    expect(document.getSnapshot().layers[1]).toEqual({ id, kind: 'effect', type: 'color-map', parameters: { shadows: '#172554', midtones: '#a3e635', highlights: '#fff7ed', intensity: 1 }, visible: true, opacity: 1, blendMode: 'normal' })
    document.updateParameters(id, { shadows: '#000000', midtones: '#808080', highlights: '#ffffff', intensity: 0.4 })
    document.moveLayer(id, 0)
    document.setLayerVisible(id, false)
    document.setLayerOpacity(id, 0.5)
    document.setLayerBlendMode(id, 'screen')
    expect(document.getSnapshot().layers[0]).toMatchObject({ id, parameters: { shadows: '#000000', midtones: '#808080', highlights: '#ffffff', intensity: 0.4 } })
    document.resetLayerParameters(id)
    expect(document.getSnapshot().layers[0]).toMatchObject({ parameters: { shadows: '#172554', midtones: '#a3e635', highlights: '#fff7ed', intensity: 1 }, visible: false, opacity: 0.5, blendMode: 'screen' })
    expect(document.getSnapshot().layers[1]).toMatchObject({ id: noise, parameters: { intensity: 0.3, size: 1, colored: false, seed: 1 } })
  })
  it('validates halftone boundaries atomically without accepting noise parameters', () => {
    const document = createEditorDocument()
    const id = document.addEffect('halftone')
    const before = document.getSnapshot()
    const invalidParameters: Record<string, number | string>[] = [{ size: 1 }, { size: 65 }, { size: 2.5 }, { angle: -1 }, { angle: 181 }, { angle: NaN }, { contrast: -1 }, { contrast: 3.1 }, { contrast: Infinity }, { shape: 'triangle' }, { intensity: 0.2 }, { size: 12, seed: 4 }]
    for (const parameters of invalidParameters) {
      expect(() => document.updateParameters(id, parameters)).toThrow()
      expect(document.getSnapshot()).toBe(before)
    }
    document.updateParameters(id, { size: 2, angle: 0, contrast: 0, shape: 'square' })
    expect(effectLayers(document)[0].parameters).toEqual({ size: 2, angle: 0, contrast: 0, shape: 'square' })
    document.updateParameters(id, { size: 64, angle: 180, contrast: 3, shape: 'diamond' })
    expect(effectLayers(document)[0].parameters).toEqual({ size: 64, angle: 180, contrast: 3, shape: 'diamond' })
  })
  it('adds halftone with print defaults and resets only its parameters', () => {
    const document = createEditorDocument()
    const noise = document.addEffect('noise')
    const id = document.addEffect('halftone')
    expect(document.getSnapshot().selectedLayerId).toBe(id)
    expect(document.getSnapshot().layers[1]).toEqual({ id, kind: 'effect', type: 'halftone', parameters: { size: 8, shape: 'circle', angle: 45, contrast: 1 }, visible: true, opacity: 1, blendMode: 'normal' })
    document.updateParameters(id, { size: 16, shape: 'square', angle: 90, contrast: 2 })
    document.setLayerOpacity(id, 0.5)
    document.setLayerBlendMode(id, 'multiply')
    document.setLayerVisible(id, false)
    document.moveLayer(id, 0)
    expect(document.getSnapshot().layers[0]).toMatchObject({ id, parameters: { size: 16, shape: 'square', angle: 90, contrast: 2 } })
    document.resetLayerParameters(id)
    expect(document.getSnapshot().layers[0]).toMatchObject({ parameters: { size: 8, shape: 'circle', angle: 45, contrast: 1 }, opacity: 0.5, blendMode: 'multiply', visible: false })
    expect(document.getSnapshot().layers[1]).toMatchObject({ id: noise, parameters: { intensity: 0.3, size: 1, colored: false, seed: 1 } })
  })
  it('rejects invalid edits atomically and accepts noise parameter boundaries', () => {
    const document = createEditorDocument()
    const id = document.addEffect('noise')
    const before = document.getSnapshot()
    const invalidParameters: Record<string, number | string>[] = [{ intensity: -0.1 }, { intensity: NaN }, { size: 0 }, { size: 33 }, { size: 1.5 }, { seed: -1 }, { seed: 1000000 }, { seed: Infinity }, { colored: 'yes' }, { unknown: 1 }]
    for (const parameters of invalidParameters) {
      expect(() => document.updateParameters(id, parameters)).toThrow()
      expect(document.getSnapshot()).toBe(before)
    }
    for (const opacity of [-1, 2, NaN]) expect(() => document.setLayerOpacity(id, opacity)).toThrow()
    expect(() => document.moveLayer(id, 4)).toThrow()
    expect(() => document.selectLayer('missing')).toThrow()
    expect(() => document.removeLayer('missing')).toThrow()
    expect(document.getSnapshot()).toBe(before)
    document.updateParameters(id, { intensity: 0, size: 1, seed: 0 })
    document.setLayerOpacity(id, 0)
    expect(document.getSnapshot().layers[0]).toMatchObject({ parameters: { intensity: 0, size: 1, seed: 0 }, opacity: 0 })
    document.updateParameters(id, { intensity: 1, size: 32, seed: 999999 })
    document.setLayerOpacity(id, 1)
    expect(document.getSnapshot().layers[0]).toMatchObject({ parameters: { intensity: 1, size: 32, seed: 999999 }, opacity: 1 })
  })
  it('edits noise and composition independently and resets only current effect parameters', () => {
    const document = createEditorDocument()
    const first = document.addEffect('noise')
    const second = document.addEffect('noise')
    document.updateParameters(first, { intensity: 0.8, size: 12, colored: true, seed: 42 })
    document.setLayerOpacity(first, 0.4)
    for (const mode of ['normal', 'multiply', 'screen', 'overlay', 'soft-light', 'hard-light', 'color-dodge', 'difference'] as const) {
      document.setLayerBlendMode(first, mode)
      expect(document.getSnapshot().layers[0].blendMode).toBe(mode)
    }
    expect(document.getSnapshot().layers[0]).toMatchObject({ parameters: { intensity: 0.8, size: 12, colored: true, seed: 42 }, opacity: 0.4 })
    expect(document.getSnapshot().layers[1]).toMatchObject({ id: second, parameters: { intensity: 0.3, size: 1, colored: false, seed: 1 }, opacity: 1 })
    document.resetLayerParameters(first)
    expect(document.getSnapshot().layers[0]).toMatchObject({ parameters: { intensity: 0.3, size: 1, colored: false, seed: 1 }, opacity: 0.4, blendMode: 'difference' })
  })
  it('publishes ordered, selected, hidden and deleted layers for rendering', () => {
    const document = createEditorDocument()
    const first = document.addEffect('noise')
    const second = document.addEffect('noise')
    const third = document.addEffect('noise')
    document.selectLayer(first)
    document.moveLayer(third, 0)
    document.setLayerVisible(first, false)
    expect(document.getSnapshot().layers.map(({ id, visible }) => ({ id, visible }))).toEqual([
      { id: third, visible: true }, { id: first, visible: false }, { id: second, visible: true },
    ])
    expect(document.getSnapshot().selectedLayerId).toBe(first)
    document.removeLayer(third)
    expect(document.getSnapshot().selectedLayerId).toBe(first)
    document.removeLayer(first)
    expect(document.getSnapshot().selectedLayerId).toBe(second)
    document.removeLayer(second)
    expect(document.getSnapshot().layers).toEqual([])
    expect(document.getSnapshot().selectedLayerId).toBeNull()
  })
  it('adds independently identified noise layers with usable defaults and selects the newest', () => {
    const document = createEditorDocument()
    const first = document.addEffect('noise')
    const second = document.addEffect('noise')
    expect(first).not.toBe(second)
    expect(document.getSnapshot().layers).toEqual([first, second].map((id) => ({
      id, kind: 'effect', type: 'noise', parameters: { intensity: 0.3, size: 1, colored: false, seed: 1 },
      visible: true, opacity: 1, blendMode: 'normal',
    })))
    expect(document.getSnapshot().selectedLayerId).toBe(second)
  })
  it('preserves the current image and view when an import is invalid', () => {
    const document = createEditorDocument()
    document.importImage({ name: 'valid.png', format: 'png', width: 100, height: 100 })
    const before = document.getSnapshot()
    for (const input of [
      { name: 'bad.gif', format: 'gif', width: 100, height: 100 },
      { name: 'bad.png', format: 'png', width: 0, height: 100 },
      { name: 'bad.png', format: 'png', width: 100, height: Infinity },
      { name: 'bad.png', format: 'png', width: 1.5, height: 100 },
    ]) {
      expect(() => document.importImage(input)).toThrow()
      expect(document.getSnapshot()).toBe(before)
    }
  })
  it.each([
    [8192, 4096, 4096, 2048],
    [2000, 8000, 1024, 4096],
    [4096, 123, 4096, 123],
    [1, 10000, 1, 4096],
  ])('fits %s × %s within the local editing limit', (width, height, expectedWidth, expectedHeight) => {
    const document = createEditorDocument()
    document.importImage({ name: 'large.png', format: 'png', width, height })
    expect(document.getSnapshot().layers.find(isImageLayer)?.image).toEqual({ name: 'large.png', format: 'png', width: expectedWidth, height: expectedHeight, originalWidth: width, originalHeight: height })
  })
  it.each(['png', 'jpg', 'webp'] as const)('imports a local %s image and resets the preview', (format) => {
    const document = createEditorDocument()
    document.setView({ zoom: 3, pan: { x: 80, y: -40 } })
    document.importImage({ name: 'sample', format, width: 1200, height: 800 })
    expect(document.getSnapshot().layers.find(isImageLayer)?.image).toEqual({ name: 'sample', format, width: 1200, height: 800, originalWidth: 1200, originalHeight: 800 })
    expect(document.getSnapshot().view).toEqual({ zoom: 1, pan: { x: 0, y: 0 } })
  })
  it('rejects invalid canvas coordinates and zoom without changing the document', () => {
    const document = createEditorDocument()
    const before = document.getSnapshot()
    for (const view of [
      { zoom: 0, pan: { x: 0, y: 0 } },
      { zoom: -1, pan: { x: 0, y: 0 } },
      { zoom: Infinity, pan: { x: 0, y: 0 } },
      { zoom: 1, pan: { x: NaN, y: 0 } },
      { zoom: 1, pan: { x: 0, y: Infinity } },
    ]) {
      expect(() => document.setView(view)).toThrow(RangeError)
      expect(document.getSnapshot()).toBe(before)
    }
  })
  it('publishes view changes without React and keeps documents independent', () => {
    const document = createEditorDocument()
    const otherDocument = createEditorDocument()
    let observedZoom = 1
    const unsubscribe = document.subscribe(() => {
      observedZoom = document.getSnapshot().view.zoom
    })
    document.setView({ zoom: 2, pan: { x: 40, y: -20 } })
    expect(document.getSnapshot().view).toEqual({ zoom: 2, pan: { x: 40, y: -20 } })
    expect(observedZoom).toBe(2)
    expect(otherDocument.getSnapshot().view.zoom).toBe(1)
    unsubscribe()
    document.setView({ zoom: 1, pan: { x: 0, y: 0 } })
    expect(observedZoom).toBe(2)
  })
  it('undoes and redoes a continuous pan as one edit', () => {
    const document = createEditorDocument()
    document.beginGesture()
    for (let x = 1; x <= 80; x++) document.setView({ zoom: 1, pan: { x, y: 20 } })
    document.endGesture()
    document.undo()
    expect(document.getSnapshot().view.pan).toEqual({ x: 0, y: 0 })
    expect(document.getSnapshot().canUndo).toBe(false)
    document.redo()
    expect(document.getSnapshot().view.pan).toEqual({ x: 80, y: 20 })
  })
  it('keeps a mesh drag and the next edit in separate undo steps', () => {
    const document = createEditorDocument()
    const id = document.addEffect('mesh-gradient')
    const before = effectLayers(document)[0].parameters.points
    document.beginGesture()
    for (let step = 1; step <= 60; step++) {
      document.updateParameters(id, { points: [{ color: '#172554', x: step / 100, y: 0.4 }, { color: '#a3e635', x: 0.8, y: 0.3 }] })
    }
    document.endGesture()
    const after = effectLayers(document)[0].parameters.points
    document.setLayerOpacity(id, 0.5)
    document.undo()
    expect(effectLayers(document)[0].parameters.points).toEqual(after)
    document.undo()
    expect(effectLayers(document)[0].parameters.points).toEqual(before)
    document.redo()
    expect(effectLayers(document)[0].parameters.points).toEqual(after)
  })
  it('keeps 50 gestures and clears redo only when a gesture changes the document', () => {
    const document = createEditorDocument()
    for (let x = 1; x <= 55; x++) {
      document.beginGesture()
      document.setView({ zoom: 1, pan: { x: x - 0.5, y: 0 } })
      document.setView({ zoom: 1, pan: { x, y: 0 } })
      document.endGesture()
    }
    for (let step = 0; step < 50; step++) document.undo()
    expect(document.getSnapshot().view.pan.x).toBe(5)
    expect(document.getSnapshot().canUndo).toBe(false)
    document.beginGesture()
    document.setView(document.getSnapshot().view)
    document.endGesture()
    expect(document.getSnapshot().canRedo).toBe(true)
    document.redo()
    expect(document.getSnapshot().view.pan.x).toBe(6)
    document.beginGesture()
    document.setView({ zoom: 1, pan: { x: 100, y: 0 } })
    document.endGesture()
    expect(document.getSnapshot().canRedo).toBe(false)
    document.undo()
    expect(document.getSnapshot().view.pan.x).toBe(6)
  })
  it('ends an active gesture before undo so later edits remain independent', () => {
    const document = createEditorDocument()
    document.beginGesture()
    document.setView({ zoom: 1, pan: { x: 30, y: 0 } })
    document.undo()
    document.setView({ zoom: 1, pan: { x: 60, y: 0 } })
    document.undo()
    expect(document.getSnapshot().view.pan.x).toBe(0)
    expect(document.getSnapshot().canUndo).toBe(false)
  })
  it('opens an empty document ready for a first image', () => {
    const document = createEditorDocument()
    expect(document.getSnapshot()).toEqual({
      canUndo: false,
      canRedo: false,
      canvas: null,
      layers: [],
      selectedLayerId: null,
      view: { zoom: 1, pan: { x: 0, y: 0 } },
      exportSettings: { format: 'png', quality: 0.92 },
      ditherSections: ditherSectionDefaults,
      asciiSections: asciiSectionDefaults,
    })
  })
})

it('accepts legacy Dither edits with their original bounds and remembers the active tone', () => {
  const document = createEditorDocument()
  const id = document.addEffect('ordered-dither')
  document.updateParameters(id, { mode: 'monochrome', levels: 2, size: 1 })
  document.updateParameters(id, { mode: 'color', levels: 16, size: 16 })
  expect(effectLayers(document)[0].parameters).toMatchObject({ mode: 'color', rgb: { levels: 16 }, mono: { levels: 2 }, a: { scale: 16 } })
  document.undo()
  const before = document.getSnapshot()
  expect(before.layers.filter(isEffectLayer)[0].parameters).toMatchObject({ mode: 'monochrome', mono: { levels: 2 }, a: { scale: 1 } })
  const invalid: Record<string, number | string | boolean>[] = [
    { mode: 'grayscale' }, { mode: true }, { levels: 1 }, { levels: 17 }, { levels: 4.5 },
    { levels: '4' }, { levels: NaN }, { size: 0 }, { size: 17 }, { size: 1.5 },
    { size: '2' }, { size: Infinity }, { seed: 1000000 }, { mode: 'color', size: -1 },
  ]
  for (const parameters of invalid) {
    expect(() => document.updateParameters(id, parameters)).toThrow(RangeError)
    expect(document.getSnapshot()).toBe(before)
  }
  document.redo()
  expect(effectLayers(document)[0].parameters).toMatchObject({ mode: 'color', rgb: { levels: 16 }, mono: { levels: 2 }, a: { scale: 16 } })
})

it('restores Dither in a saved chain and resets only its parameters', () => {
  const storage = memoryStorage()
  const document = createEditorDocument(storage)
  const noise = document.addEffect('noise')
  const id = document.addEffect('ordered-dither')
  const defaults = ditherDefaults
  expect(document.getSnapshot().layers[1]).toMatchObject({ id, type: 'ordered-dither', parameters: defaults, visible: true, opacity: 1, blendMode: 'normal' })
  document.updateParameters(id, { mode: 'monochrome', levels: 8, size: 3 })
  document.setLayerVisible(id, false)
  document.setLayerOpacity(id, 0.4)
  document.setLayerBlendMode(id, 'screen')
  document.moveLayer(id, 0)
  const restored = createEditorDocument(storage)
  expect(restored.getSnapshot().layers).toEqual(document.getSnapshot().layers)
  expect(restored.getSnapshot().selectedLayerId).toBe(id)
  restored.resetLayerParameters(id)
  expect(restored.getSnapshot().layers.map((layer) => layer.id)).toEqual([id, noise])
  expect(restored.getSnapshot().layers[0]).toMatchObject({ parameters: defaults, visible: false, opacity: 0.4, blendMode: 'screen' })
})

describe('RGB channel offset', () => {
  it('uses the shared layer, history, persistence and export operations', () => {
    const storage = memoryStorage()
    const document = createEditorDocument(storage)
    const originalImage = { name: 'channels.png', format: 'png', width: 240, height: 160 }
    const imageId = document.importImage(originalImage)
    const noise = document.addEffect('noise')
    const id = document.addEffect('rgb-channel-offset')
    const defaults = { direction: 0, distance: 12 }
    const adjusted = { direction: 360, distance: 128 }
    expect(document.getSnapshot()).toMatchObject({ selectedLayerId: id, layers: [
      { kind: 'image' },
      { id: noise },
      { id, type: 'rgb-channel-offset', parameters: defaults, visible: true, opacity: 1, blendMode: 'normal' },
    ] })
    document.updateParameters(id, adjusted)
    document.moveLayer(id, 1)
    document.setLayerVisible(id, false)
    document.setLayerOpacity(id, 0.4)
    document.setLayerBlendMode(id, 'screen')
    const configured = { id, kind: 'effect', type: 'rgb-channel-offset', parameters: adjusted, visible: false, opacity: 0.4, blendMode: 'screen' }
    document.resetLayerParameters(id)
    expect(effectLayers(document)[0]).toEqual({ ...configured, parameters: defaults })
    document.undo()
    expect(effectLayers(document)[0]).toEqual(configured)
    document.redo()
    expect(effectLayers(document)[0].parameters).toEqual(defaults)
    document.undo()

    const restored = createEditorDocument(storage)
    expect(restored.getSnapshot()).toMatchObject({
      selectedLayerId: id, layers: [{ id: imageId, pixels: null }, configured, { id: noise }],
    })
    restored.reimportImage(imageId, preparedWithPixels('channels.png', 240, 160))
    expect(restored.prepareExport().state.layers).toEqual(restored.getSnapshot().layers)
    restored.selectLayer(id)
    restored.removeLayer(id)
    expect(restored.getSnapshot()).toMatchObject({ selectedLayerId: noise, layers: [{ kind: 'image' }, { id: noise }] })
    restored.undo()
    expect(effectLayers(restored)[0]).toEqual(configured)
  })

  it('validates integer ranges and rejects invalid updates atomically', () => {
    const document = createEditorDocument()
    const id = document.addEffect('rgb-channel-offset')
    document.updateParameters(id, { direction: 360, distance: 128 })
    document.updateParameters(id, { direction: 0, distance: 0 })
    const before = document.getSnapshot()
    expect(before.layers.filter(isEffectLayer)[0].parameters).toEqual({ direction: 0, distance: 0 })
    for (const direction of [-1, 361, 90.5, NaN, Infinity, '90']) {
      expect(() => document.updateParameters(id, { distance: 12, direction })).toThrow(RangeError)
      expect(document.getSnapshot()).toBe(before)
    }
    for (const distance of [-1, 129, 0.5, NaN, Infinity, '12']) {
      expect(() => document.updateParameters(id, { direction: 90, distance })).toThrow(RangeError)
      expect(document.getSnapshot()).toBe(before)
    }
    expect(() => document.updateParameters(id, { direction: 90, angle: 90 })).toThrow(RangeError)
    expect(document.getSnapshot()).toBe(before)
    document.undo()
    expect(effectLayers(document)[0].parameters).toEqual({ direction: 360, distance: 128 })
  })
})
