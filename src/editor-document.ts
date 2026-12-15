import { createStore } from 'zustand/vanilla'
import { asciiDefaults, asciiSectionDefaults, restoreAscii, restoreAsciiSections, updateAscii, type Ascii, type AsciiColor, type AsciiSection, type AsciiSections } from './ascii'
import { ditherDefaults, ditherSectionDefaults, restoreDither, restoreDitherSections, updateDither, type Dither, type DitherSection, type DitherSections, type Pattern, type Tone } from './dither'

export type ImageFormat = 'png' | 'jpg' | 'webp'
export type EffectType = keyof typeof effectDefaults
export type BlendMode = 'normal' | 'multiply' | 'screen' | 'overlay' | 'soft-light' | 'hard-light' | 'color-dodge' | 'difference'
type ParameterValue = number | string | boolean | readonly { readonly [key: string]: number | string }[] | Pattern | Tone | AsciiColor | readonly string[]

export const noiseDefaults = { intensity: 0.3, size: 1, colored: false, seed: 1 } as const
export const halftoneDefaults = { size: 8, shape: 'circle', angle: 45, contrast: 1 } as const
export const colorMapDefaults = { shadows: '#172554', midtones: '#a3e635', highlights: '#fff7ed', intensity: 1 } as const
export type MeshPoint = { readonly color: string; readonly x: number; readonly y: number }
export const meshGradientDefaults = { points: [{ color: '#172554', x: 0.2, y: 0.25 }, { color: '#a3e635', x: 0.8, y: 0.3 }, { color: '#f5a9cb', x: 0.5, y: 0.8 }], blur: 0.5 } as const
export const rgbChannelOffsetDefaults = { direction: 0, distance: 12 } as const
export const pixelStretchDefaults = { direction: 'horizontal', distance: 160, density: 0.35, seed: 1 } as const
export const gaussianBlurDefaults = { radius: 8 } as const
const effectDefaults = {
  noise: noiseDefaults,
  halftone: halftoneDefaults,
  'color-map': colorMapDefaults,
  'mesh-gradient': meshGradientDefaults,
  'pixel-stretch': pixelStretchDefaults,
  'gaussian-blur': gaussianBlurDefaults,
  'ordered-dither': ditherDefaults,
  ascii: asciiDefaults,
  'rgb-channel-offset': rgbChannelOffsetDefaults,
}
const defaultsFor = (type: EffectType) => structuredClone(effectDefaults[type])
export const blendModes: readonly BlendMode[] = ['normal', 'multiply', 'screen', 'overlay', 'soft-light', 'hard-light', 'color-dodge', 'difference']

export interface ImageMetadata {
  readonly name: string
  readonly format: ImageFormat
  readonly width: number
  readonly height: number
  readonly originalWidth: number
  readonly originalHeight: number
}

interface LayerComposition {
  readonly id: string
  readonly visible: boolean
  readonly opacity: number
  readonly blendMode: BlendMode
}

export interface EffectLayer extends LayerComposition {
  readonly kind: 'effect'
  readonly type: EffectType
  readonly parameters: Readonly<Record<string, ParameterValue>>
}

export interface ImageTransform {
  readonly x: number
  readonly y: number
  readonly scale: number
}

export interface ImageLayer extends LayerComposition {
  readonly kind: 'image'
  /** A migrated 0.2 original has no metadata until it is restored. */
  readonly image: ImageMetadata | null
  readonly transform: ImageTransform
  readonly initialTransform: ImageTransform
  /** Session-only source pixels, shared by reference with history snapshots. */
  readonly pixels: HTMLCanvasElement | null
}

export type Layer = EffectLayer | ImageLayer

export const isImageLayer = (layer: Layer): layer is ImageLayer => layer.kind === 'image'
export const isEffectLayer = (layer: Layer): layer is EffectLayer => layer.kind === 'effect'
const isVisibleImageSource = (layer: Layer): layer is ImageLayer & { image: ImageMetadata; pixels: HTMLCanvasElement } =>
  isImageLayer(layer) && layer.visible && layer.opacity > 0 && layer.image !== null && layer.pixels !== null
export const hasVisibleImagePixels = (state: EditorDocumentState) =>
  state.layers.some(isVisibleImageSource)

export function imageExportAvailability(state: EditorDocumentState) {
  if (state.layers.some((layer) => layer.kind === 'image' && layer.visible && layer.pixels === null)) {
    return { source: null, reason: '请重新导入或隐藏缺失的图像层后再导出。', missingImages: true } as const
  }
  const source = state.canvas && state.layers.find(isVisibleImageSource)
  if (!source) return { source: null, reason: '请先显示或导入图片。', missingImages: false } as const
  return { source, reason: null, missingImages: false } as const
}

export interface CanvasSize {
  readonly width: number
  readonly height: number
}

export interface CanvasView {
  readonly zoom: number
  readonly pan: { readonly x: number; readonly y: number }
}

const initialView: CanvasView = { zoom: 1, pan: { x: 0, y: 0 } }
const initialExportSettings = { format: 'png', quality: 0.92 } as const

export interface EditorDocumentState {
  readonly canUndo: boolean
  readonly canRedo: boolean
  readonly canvas: CanvasSize | null
  /** Layers run from the back of the canvas to the front. */
  readonly layers: readonly Layer[]
  readonly selectedLayerId: string | null
  readonly view: CanvasView
  readonly exportSettings: { readonly format: ImageFormat; readonly quality: number }
  readonly ditherSections: DitherSections
  readonly asciiSections: AsciiSections
}

export const editorStorageKey = 'theShadrr.editor.v2'
export const maxImageDimension = 4096
const legacyStorageKey = 'theShadrr.editor.v1'
const ditherSectionsStorageKey = 'theShadrr.ditherSections.v1'
const asciiSectionsStorageKey = 'theShadrr.asciiSections.v1'
type EditorStorage = Pick<Storage, 'getItem' | 'setItem'>
type DocumentSettings = Pick<EditorDocumentState, 'canvas' | 'layers' | 'selectedLayerId' | 'view' | 'exportSettings'>
type SavedLayer = EffectLayer | Omit<ImageLayer, 'pixels'>
type SavedDocument = Omit<DocumentSettings, 'layers'> & {
  version: 2
  layers: SavedLayer[]
}
type LegacyDocument = Pick<DocumentSettings, 'view' | 'selectedLayerId'> & {
  version: 1
  needsImageReimport: boolean
  layers: Omit<EffectLayer, 'kind'>[]
}

type ImageImportInput = { name: string; format: string; width: number; height: number }
type PreparedImage = { image: ImageMetadata; pixels: HTMLCanvasElement | null }

/** Copy a decoded source into session-owned pixels before closing its bitmap. */
export function prepareImageImport(input: ImageImportInput, source?: CanvasImageSource): PreparedImage {
  if (input.format !== 'png' && input.format !== 'jpg' && input.format !== 'webp') {
    throw new Error('不支持此图片格式，请选择 PNG、JPG 或 WebP 图片。')
  }
  if (!Number.isSafeInteger(input.width) || !Number.isSafeInteger(input.height) || input.width <= 0 || input.height <= 0) {
    throw new Error('无法读取图片尺寸，请选择有效的图片。')
  }
  const scale = Math.min(1, maxImageDimension / Math.max(input.width, input.height))
  const image: ImageMetadata = { name: input.name, format: input.format, width: Math.max(1, Math.round(input.width * scale)), height: Math.max(1, Math.round(input.height * scale)), originalWidth: input.width, originalHeight: input.height }
  if (!source) return { image, pixels: null }
  const pixels = globalThis.document.createElement('canvas')
  pixels.width = image.width
  pixels.height = image.height
  const context = pixels.getContext('2d')
  if (!context) throw new Error('无法创建本地图像，请重试或更换浏览器。')
  context.imageSmoothingQuality = 'high'
  context.drawImage(source, 0, 0, image.width, image.height)
  return { image, pixels }
}

const validDimension = (value: number) => Number.isSafeInteger(value) && value > 0 && value <= maxImageDimension

function restoreMetadata(image: ImageMetadata) {
  const { name, format, width, height, originalWidth, originalHeight } = image
  const { image: metadata } = prepareImageImport({ name, format, width: originalWidth, height: originalHeight })
  if (typeof name !== 'string' || metadata.width !== width || metadata.height !== height) throw new Error('Invalid saved image metadata')
  return metadata
}

function validatedTransform({ x, y, scale }: ImageTransform): ImageTransform {
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(scale) || scale <= 0) {
    throw new RangeError('图像位置必须为有效数值，缩放比例须大于 0。')
  }
  return { x, y, scale }
}

function validatedView({ zoom, pan: { x, y } }: CanvasView): CanvasView {
  if (!Number.isFinite(zoom) || zoom <= 0 || !Number.isFinite(x) || !Number.isFinite(y)) {
    throw new RangeError('Canvas view requires a positive finite zoom and finite coordinates.')
  }
  return { zoom, pan: { x, y } }
}

function validatedExportSettings({ format, quality }: EditorDocumentState['exportSettings']) {
  if (!['png', 'jpg', 'webp'].includes(format)) throw new RangeError('请选择 PNG、JPG 或 WebP 格式。')
  if (!Number.isFinite(quality) || quality < 0 || quality > 1) throw new RangeError('导出质量必须在 0 到 1 之间。')
  return { format, quality }
}

function validateEffectType(type: EffectType) {
  if (typeof type !== 'string' || !Object.hasOwn(effectDefaults, type)) throw new Error('此效果尚未提供。')
}

function validateEffectParameters(type: Exclude<EffectType, 'ordered-dither' | 'ascii'>, parameters: EffectLayer['parameters']) {
  for (const [key, value] of Object.entries(parameters)) {
    const valid = type === 'gaussian-blur' ? (
      key === 'radius' && typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 64
    ) : type === 'rgb-channel-offset' ? (
      typeof value === 'number' && Number.isInteger(value) && value >= 0 &&
      ((key === 'direction' && value <= 360) || (key === 'distance' && value <= 128))
    ) : type === 'pixel-stretch' ? (
      key === 'direction' ? value === 'horizontal' || value === 'vertical'
        : typeof value === 'number' && Number.isFinite(value) && (
          key === 'distance' ? Number.isInteger(value) && value >= 0 && value <= 4096
            : key === 'density' ? value >= 0 && value <= 1
              : key === 'seed' && Number.isInteger(value) && value >= 0 && value <= 999999)
    ) : type === 'mesh-gradient' ? (
      key === 'blur' ? typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1
        : key === 'points' && Array.isArray(value) && value.length >= 2 && value.length <= 5 && Array.from(value).every((point) =>
          point && typeof point.color === 'string' && /^#[0-9a-f]{6}$/i.test(point.color) &&
          ['x', 'y'].every((axis) => typeof point[axis] === 'number' && Number.isFinite(point[axis]) && point[axis] >= 0 && point[axis] <= 1) &&
          Object.keys(point).every((key) => ['x', 'y', 'color'].includes(key)))
    ) : type === 'color-map' ? (
      key === 'intensity' ? typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1
        : ['shadows', 'midtones', 'highlights'].includes(key) && typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
    ) : type === 'halftone' ? (
      key === 'shape' ? value === 'circle' || value === 'square' || value === 'diamond'
        : typeof value === 'number' && Number.isFinite(value) && (
          key === 'size' ? Number.isInteger(value) && value >= 2 && value <= 64
            : key === 'angle' ? value >= 0 && value <= 180
              : key === 'contrast' && value >= 0 && value <= 3)
    ) : key === 'colored' ? typeof value === 'boolean'
      : typeof value === 'number' && Number.isFinite(value) && (
        key === 'intensity' ? value >= 0 && value <= 1
          : key === 'size' ? Number.isInteger(value) && value >= 1 && value <= 32
            : key === 'seed' && Number.isInteger(value) && value >= 0 && value <= 999999)
    if (!valid) throw new RangeError(type === 'gaussian-blur' ? '模糊半径必须在 0 到 64 像素之间。' : type === 'rgb-channel-offset' ? 'RGB 通道偏移的方向须为 0 到 360 的整数，距离须为 0 到 128 的整数。' : type === 'pixel-stretch' ? '无效的像素拉伸参数。' : type === 'mesh-gradient' ? '网格渐变需要 2 至 5 个有效颜色点，位置与模糊度在 0 到 1 之间。' : type === 'color-map' ? '无效的色彩映射参数。' : type === 'halftone' ? '无效的半调参数。' : '无效的噪点参数。')
  }
}

function migrateLegacyDocument(raw: string): SavedDocument {
  const legacy = JSON.parse(raw) as LegacyDocument
  if (legacy.version !== 1 || !Array.isArray(legacy.layers) || typeof legacy.needsImageReimport !== 'boolean') throw new Error('Invalid legacy document')
  const { selectedLayerId, view } = legacy
  const ids = new Set(legacy.layers.map(({ id }) => id))
  if (selectedLayerId !== null && !ids.has(selectedLayerId)) throw new Error('Invalid legacy selection')
  const layers: SavedLayer[] = legacy.layers.map((layer) => ({ ...layer, kind: 'effect' }))
  if (legacy.needsImageReimport) {
    let id = 'legacy-original'
    while (ids.has(id)) id += '-'
    const transform = { x: 0, y: 0, scale: 1 }
    layers.unshift({ kind: 'image', id, image: null, transform, initialTransform: transform, visible: true, opacity: 1, blendMode: 'normal' })
  }
  return { version: 2, canvas: null, layers, selectedLayerId, view, exportSettings: initialExportSettings }
}

function readSavedDocument(data: SavedDocument) {
  if (data.version !== 2 || !Array.isArray(data.layers)) throw new Error('Invalid saved document')
  const { canvas, selectedLayerId } = data
  if (canvas !== null && (!validDimension(canvas.width) || !validDimension(canvas.height))) throw new Error('Invalid saved canvas')
  const ids = new Set<string>()
  let migratedDither = false
  const layers = data.layers.map((layer): Layer => {
    const { id, visible, opacity, blendMode } = layer
    if (typeof id !== 'string' || !id || ids.has(id) || typeof visible !== 'boolean' ||
      !Number.isFinite(opacity) || opacity < 0 || opacity > 1 || !blendModes.includes(blendMode)) throw new Error('Invalid saved layer')
    ids.add(id)
    const composition = { id, visible, opacity, blendMode }
    if (layer.kind === 'image') {
      if (layer.image !== null && !canvas) throw new Error('A saved image requires a canvas')
      return { ...composition, kind: 'image', image: layer.image === null ? null : restoreMetadata(layer.image),
        transform: validatedTransform(layer.transform), initialTransform: validatedTransform(layer.initialTransform), pixels: null }
    }
    if (layer.kind !== 'effect') throw new Error('Invalid saved layer type')
    // Use the same parameter rules as interactive edits.
    validateEffectType(layer.type)
    if (layer.type === 'ordered-dither') {
      const parameters = restoreDither(layer.parameters)
      migratedDither ||= parameters !== layer.parameters
      return { ...composition, kind: 'effect', type: layer.type, parameters }
    }
    if (layer.type === 'ascii') {
      return { ...composition, kind: 'effect', type: layer.type, parameters: restoreAscii(layer.parameters) }
    }
    const expected = Object.keys(defaultsFor(layer.type))
    if (!layer.parameters || Object.keys(layer.parameters).length !== expected.length || !expected.every((key) => Object.hasOwn(layer.parameters, key))) throw new Error('Invalid saved parameters')
    validateEffectParameters(layer.type, layer.parameters)
    return { ...composition, kind: 'effect', type: layer.type, parameters: layer.parameters }
  })
  if (selectedLayerId !== null && !ids.has(selectedLayerId)) throw new Error('Invalid saved selection')
  const settings: DocumentSettings = {
    canvas: canvas && { width: canvas.width, height: canvas.height },
    layers, selectedLayerId,
    view: validatedView(data.view),
    exportSettings: validatedExportSettings(data.exportSettings),
  }
  return { settings, migratedDither }
}

function saveDocument(storage: EditorStorage, { canvas, layers, selectedLayerId, view, exportSettings }: DocumentSettings) {
  const data: SavedDocument = {
    version: 2, canvas, selectedLayerId, view, exportSettings,
    layers: layers.map((layer) => {
      if (layer.kind === 'effect') return layer
      const { id, image, transform, initialTransform, visible, opacity, blendMode } = layer
      return { kind: 'image', id, image, transform, initialTransform, visible, opacity, blendMode }
    }),
  }
  storage.setItem(editorStorageKey, JSON.stringify(data))
}

// History compares source canvases by reference and other state by value.
const omitPixels = (key: string, value: unknown) => key === 'pixels' ? undefined : value
const inLayerBounds = (index: number, length: number) => Number.isInteger(index) && index >= 0 && index < length

function sameLayerPixels(current: readonly Layer[], next: readonly Layer[]) {
  return current === next || current.every((layer, index) => {
    const replacement = next[index]
    return layer.kind === 'effect' || (replacement?.kind === 'image' && layer.pixels === replacement.pixels)
  })
}

/** The shared document boundary for UI, rendering, and behavioral tests. */
export function createEditorDocument(storage?: EditorStorage) {
  const store = createStore<EditorDocumentState>(() => ({
    canUndo: false,
    canRedo: false,
    canvas: null,
    layers: [],
    selectedLayerId: null,
    view: initialView,
    exportSettings: initialExportSettings,
    ditherSections: ditherSectionDefaults,
    asciiSections: asciiSectionDefaults,
  }))

  if (storage) {
    try {
      const saved = storage.getItem(editorStorageKey)
      if (saved !== null) {
        const { settings, migratedDither } = readSavedDocument(JSON.parse(saved) as SavedDocument)
        store.setState(settings)
        if (migratedDither) saveDocument(storage, settings)
      } else {
        const legacy = storage.getItem(legacyStorageKey)
        if (legacy !== null) store.setState(readSavedDocument(migrateLegacyDocument(legacy)).settings)
      }
    } catch { /* Local storage may be unavailable; editing still works. */ }
    try {
      const raw = storage.getItem(ditherSectionsStorageKey)
      if (raw !== null) store.setState({ ditherSections: restoreDitherSections(JSON.parse(raw)) })
    } catch { /* Preferences can be restored independently from the artwork. */ }
    try {
      const raw = storage.getItem(asciiSectionsStorageKey)
      if (raw !== null) store.setState({ asciiSections: restoreAsciiSections(JSON.parse(raw)) })
    } catch { /* Preferences can be restored independently from the artwork. */ }
    store.subscribe((state, previous) => {
      try {
        if (state.ditherSections !== previous.ditherSections) {
          storage.setItem(ditherSectionsStorageKey, JSON.stringify(state.ditherSections))
        } else if (state.asciiSections !== previous.asciiSections) {
          storage.setItem(asciiSectionsStorageKey, JSON.stringify(state.asciiSections))
        } else {
          saveDocument(storage, state)
        }
      } catch { /* Quota or privacy settings must not interrupt editing. */ }
    })
  }

  const past: EditorDocumentState[] = []
  const future: EditorDocumentState[] = []
  let gesture: 'idle' | 'pending' | 'recorded' = 'idle'
  const commit = (patch: Partial<EditorDocumentState> | ((state: EditorDocumentState) => Partial<EditorDocumentState>)) => {
    const current = store.getState()
    const next = { ...current, ...(typeof patch === 'function' ? patch(current) : patch) }
    if (sameLayerPixels(current.layers, next.layers) && JSON.stringify(current, omitPixels) === JSON.stringify(next, omitPixels)) return
    if (gesture !== 'recorded') {
      past.push(current)
      if (past.length > 50) past.shift()
    }
    if (gesture === 'pending') gesture = 'recorded'
    future.length = 0
    store.setState({ ...next, canUndo: true, canRedo: false })
  }

  const requireLayer = (id: string) => {
    const layer = store.getState().layers.find((candidate) => candidate.id === id)
    if (!layer) throw new Error('图层不存在。')
    return layer
  }
  const requireEffect = (id: string) => {
    const layer = requireLayer(id)
    if (layer.kind !== 'effect') throw new Error('请选择效果层。')
    return layer
  }
  const replaceLayer = (layer: Layer) => {
    commit((state) => ({ layers: state.layers.map((candidate) => candidate.id === layer.id ? layer : candidate) }))
  }

  const canMoveLayer = (id: string, index: number) => {
    const { layers } = store.getState()
    const origin = layers.findIndex((layer) => layer.id === id)
    return origin >= 0 && origin !== index && inLayerBounds(index, layers.length)
  }

  const importImages = (images: readonly PreparedImage[]) => {
    if (images.length === 0) return []
    const state = store.getState()
    const { width, height } = images[0].image
    const canvas = state.canvas ?? { width, height }
    const imported = images.map(({ image, pixels }): ImageLayer => {
      const scale = Math.min(1, canvas.width / image.width, canvas.height / image.height)
      const transform = { x: (canvas.width - image.width * scale) / 2, y: (canvas.height - image.height * scale) / 2, scale }
      return { id: crypto.randomUUID(), kind: 'image', image, pixels, transform, initialTransform: transform, visible: true, opacity: 1, blendMode: 'normal' }
    })
    gesture = 'idle'
    commit({
      canvas,
      layers: [...state.layers, ...imported],
      selectedLayerId: imported.at(-1)!.id,
      view: state.canvas ? state.view : initialView,
    })
    return imported.map(({ id }) => id)
  }

  return {
    getSnapshot: store.getState,
    subscribe: (listener: () => void) => store.subscribe(listener),
    beginGesture() { gesture = 'pending' },
    endGesture() { gesture = 'idle' },
    setDitherSectionExpanded(section: DitherSection, expanded: boolean) {
      if (!Object.hasOwn(ditherSectionDefaults, section) || typeof expanded !== 'boolean') {
        throw new RangeError('无效的抖动面板设置。')
      }
      const { ditherSections } = store.getState()
      if (ditherSections[section] !== expanded) {
        store.setState({ ditherSections: { ...ditherSections, [section]: expanded } })
      }
    },
    setAsciiSectionExpanded(section: AsciiSection, expanded: boolean) {
      if (!Object.hasOwn(asciiSectionDefaults, section) || typeof expanded !== 'boolean') {
        throw new RangeError('无效的字符画面板设置。')
      }
      const { asciiSections } = store.getState()
      if (asciiSections[section] !== expanded) {
        store.setState({ asciiSections: { ...asciiSections, [section]: expanded } })
      }
    },
    setExportSettings(exportSettings: EditorDocumentState['exportSettings']) {
      commit({ exportSettings: validatedExportSettings(exportSettings) })
    },
    prepareExport() {
      const state = store.getState()
      const { source, reason } = imageExportAvailability(state)
      if (!source) throw new Error(reason)
      const { format, quality } = state.exportSettings
      return {
        state,
        mimeType: format === 'jpg' ? 'image/jpeg' : `image/${format}`,
        quality: format === 'png' ? undefined : quality,
        background: format === 'jpg' ? '#ffffff' : null,
        filename: `${source.image.name.replace(/\.[^.]+$/, '') || 'image'}-theshadrr.${format}`,
      }
    },
    undo() {
      gesture = 'idle'
      const previous = past.pop()
      if (!previous) return
      const current = store.getState()
      future.push(current)
      store.setState({ ...previous, ditherSections: current.ditherSections, asciiSections: current.asciiSections, canUndo: past.length > 0, canRedo: true })
    },
    redo() {
      gesture = 'idle'
      const next = future.pop()
      if (!next) return
      const current = store.getState()
      past.push(current)
      store.setState({ ...next, ditherSections: current.ditherSections, asciiSections: current.asciiSections, canUndo: true, canRedo: future.length > 0 })
    },
    addEffect(type: EffectType) {
      validateEffectType(type)
      const id = crypto.randomUUID()
      const layer: EffectLayer = { id, kind: 'effect', type, parameters: defaultsFor(type), visible: true, opacity: 1, blendMode: 'normal' }
      commit(({ layers, selectedLayerId }) => {
        const selectedIndex = layers.findIndex((candidate) => candidate.id === selectedLayerId)
        const index = selectedIndex === -1 ? layers.length : selectedIndex + 1
        const nextLayers = layers.slice()
        nextLayers.splice(index, 0, layer)
        return { layers: nextLayers, selectedLayerId: id }
      })
      return id
    },
    selectLayer(id: string | null) {
      if (id !== null) requireLayer(id)
      commit({ selectedLayerId: id })
    },
    canMoveLayer,
    moveLayer(id: string, index: number) {
      const layer = requireLayer(id)
      const current = store.getState().layers
      if (!inLayerBounds(index, current.length)) throw new RangeError('无效的图层位置。')
      if (!canMoveLayer(id, index)) return
      const layers = current.filter((candidate) => candidate.id !== id)
      layers.splice(index, 0, layer)
      commit({ layers })
    },
    setLayerVisible(id: string, visible: boolean) { replaceLayer({ ...requireLayer(id), visible }) },
    updateParameters(id: string, parameters: Readonly<Record<string, ParameterValue>>) {
      const layer = requireEffect(id)
      if (layer.type === 'ordered-dither') {
        replaceLayer({ ...layer, parameters: updateDither(layer.parameters as Dither, parameters) })
        return
      }
      if (layer.type === 'ascii') {
        replaceLayer({ ...layer, parameters: updateAscii(layer.parameters as Ascii, parameters) })
        return
      }
      validateEffectParameters(layer.type, parameters)
      replaceLayer({ ...layer, parameters: { ...layer.parameters, ...structuredClone(parameters) } })
    },
    updateImageTransform(id: string, patch: Partial<ImageTransform>) {
      const layer = requireLayer(id)
      if (layer.kind !== 'image') throw new Error('请选择图像层。')
      replaceLayer({ ...layer, transform: validatedTransform({ ...layer.transform, ...patch }) })
    },
    resetLayerParameters(id: string) {
      const layer = requireLayer(id)
      replaceLayer(layer.kind === 'image' ? { ...layer, transform: layer.initialTransform } : { ...layer, parameters: defaultsFor(layer.type) })
    },
    setLayerOpacity(id: string, opacity: number) {
      if (!Number.isFinite(opacity) || opacity < 0 || opacity > 1) throw new RangeError('不透明度必须在 0 到 1 之间。')
      replaceLayer({ ...requireLayer(id), opacity })
    },
    setLayerBlendMode(id: string, blendMode: BlendMode) {
      if (!blendModes.includes(blendMode)) throw new RangeError('不支持此混合模式。')
      replaceLayer({ ...requireLayer(id), blendMode })
    },
    removeLayer(id: string) {
      requireLayer(id)
      const state = store.getState()
      const index = state.layers.findIndex((layer) => layer.id === id)
      const layers = state.layers.filter((layer) => layer.id !== id)
      commit({ layers, selectedLayerId: state.selectedLayerId === id ? (layers[Math.min(index, layers.length - 1)]?.id ?? null) : state.selectedLayerId })
    },
    importImages,
    importImage(input: ImageImportInput, source?: CanvasImageSource) {
      return importImages([prepareImageImport(input, source)])[0]
    },
    reimportImage(id: string, { image, pixels }: PreparedImage) {
      const state = store.getState()
      const index = state.layers.findIndex((layer) => layer.id === id)
      const layer = state.layers[index]
      if (!pixels || layer?.kind !== 'image' || layer.pixels !== null) return false
      const layers = state.layers.slice()
      layers[index] = { ...layer, image, pixels }
      gesture = 'idle'
      commit({ canvas: state.canvas ?? { width: image.width, height: image.height }, layers })
      return true
    },
    newCanvas() {
      gesture = 'idle'
      commit({ canvas: null, layers: [], selectedLayerId: null, view: initialView })
    },
    resetView() { commit({ view: initialView }) },
    setView(view: CanvasView) {
      commit({ view: validatedView(view) })
    },
  }
}

export type EditorDocument = ReturnType<typeof createEditorDocument>
