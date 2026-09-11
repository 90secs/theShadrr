import { createStore } from 'zustand/vanilla'

export type ImageFormat = 'png' | 'jpg' | 'webp'
export type EffectType = 'noise' | 'halftone' | 'color-map' | 'mesh-gradient' | 'pixel-stretch' | 'gaussian-blur'
export type BlendMode = 'normal' | 'multiply' | 'screen' | 'overlay' | 'soft-light' | 'hard-light' | 'color-dodge' | 'difference'
type ParameterValue = number | string | boolean | readonly { readonly [key: string]: number | string }[]

export const noiseDefaults = { intensity: 0.3, size: 1, colored: false, seed: 1 } as const
export const halftoneDefaults = { size: 8, shape: 'circle', angle: 45, contrast: 1 } as const
export const colorMapDefaults = { shadows: '#172554', midtones: '#a3e635', highlights: '#fff7ed', intensity: 1 } as const
export const blendModes: readonly BlendMode[] = ['normal', 'multiply', 'screen', 'overlay', 'soft-light', 'hard-light', 'color-dodge', 'difference']

export interface ImageMetadata {
  readonly name: string
  readonly format: ImageFormat
  readonly width: number
  readonly height: number
  readonly originalWidth: number
  readonly originalHeight: number
}

export interface EffectLayer {
  readonly id: string
  readonly type: EffectType
  readonly parameters: Readonly<Record<string, ParameterValue>>
  readonly visible: boolean
  readonly opacity: number
  readonly blendMode: BlendMode
}

export interface CanvasView {
  readonly zoom: number
  readonly pan: { readonly x: number; readonly y: number }
}

export interface EditorDocumentState {
  readonly image: ImageMetadata | null
  /** Ephemeral local pixels; never persist with document settings. */
  readonly imagePixels: HTMLCanvasElement | null
  readonly layers: readonly EffectLayer[]
  readonly selectedLayerId: string | null
  readonly view: CanvasView
  readonly exportSettings: { readonly format: ImageFormat; readonly quality: number }
}

/** The shared document boundary for UI, rendering, and behavioral tests. */
export function createEditorDocument() {
  const store = createStore<EditorDocumentState>(() => ({
    image: null,
    imagePixels: null,
    layers: [],
    selectedLayerId: null,
    view: { zoom: 1, pan: { x: 0, y: 0 } },
    exportSettings: { format: 'png', quality: 0.92 },
  }))

  const requireLayer = (id: string) => {
    const layer = store.getState().layers.find((candidate) => candidate.id === id)
    if (!layer) throw new Error('效果层不存在。')
    return layer
  }
  const updateLayer = (id: string, patch: Partial<EffectLayer>) => {
    requireLayer(id)
    store.setState((state) => ({ layers: state.layers.map((layer) => layer.id === id ? { ...layer, ...patch } : layer) }))
  }

  return {
    getSnapshot: store.getState,
    subscribe: (listener: () => void) => store.subscribe(listener),
    addEffect(type: 'noise' | 'halftone' | 'color-map') {
      if (type !== 'noise' && type !== 'halftone' && type !== 'color-map') throw new Error('此效果尚未提供。')
      const id = crypto.randomUUID()
      const layer: EffectLayer = { id, type, parameters: { ...(type === 'color-map' ? colorMapDefaults : type === 'noise' ? noiseDefaults : halftoneDefaults) }, visible: true, opacity: 1, blendMode: 'normal' }
      store.setState((state) => ({ layers: [...state.layers, layer], selectedLayerId: id }))
      return id
    },
    selectLayer(id: string | null) {
      if (id !== null) requireLayer(id)
      store.setState({ selectedLayerId: id })
    },
    moveLayer(id: string, index: number) {
      const layer = requireLayer(id)
      const current = store.getState().layers
      if (!Number.isInteger(index) || index < 0 || index >= current.length) throw new RangeError('无效的效果层位置。')
      const layers = current.filter((candidate) => candidate.id !== id)
      layers.splice(index, 0, layer)
      store.setState({ layers })
    },
    setLayerVisible(id: string, visible: boolean) { updateLayer(id, { visible }) },
    updateParameters(id: string, parameters: Readonly<Record<string, ParameterValue>>) {
      const layer = requireLayer(id)
      for (const [key, value] of Object.entries(parameters)) {
        const valid = layer.type === 'color-map' ? (
          key === 'intensity' ? typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1
            : ['shadows', 'midtones', 'highlights'].includes(key) && typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
        ) : layer.type === 'halftone' ? (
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
        if (!valid) throw new RangeError(layer.type === 'color-map' ? '无效的色彩映射参数。' : layer.type === 'halftone' ? '无效的半调参数。' : '无效的噪点参数。')
      }
      updateLayer(id, { parameters: { ...layer.parameters, ...parameters } })
    },
    resetLayerParameters(id: string) {
      const layer = requireLayer(id)
      updateLayer(id, { parameters: { ...(layer.type === 'color-map' ? colorMapDefaults : layer.type === 'halftone' ? halftoneDefaults : noiseDefaults) } })
    },
    setLayerOpacity(id: string, opacity: number) {
      if (!Number.isFinite(opacity) || opacity < 0 || opacity > 1) throw new RangeError('不透明度必须在 0 到 1 之间。')
      updateLayer(id, { opacity })
    },
    setLayerBlendMode(id: string, blendMode: BlendMode) {
      if (!blendModes.includes(blendMode)) throw new RangeError('不支持此混合模式。')
      updateLayer(id, { blendMode })
    },
    removeLayer(id: string) {
      requireLayer(id)
      const state = store.getState()
      const index = state.layers.findIndex((layer) => layer.id === id)
      const layers = state.layers.filter((layer) => layer.id !== id)
      store.setState({ layers, selectedLayerId: state.selectedLayerId === id ? (layers[Math.min(index, layers.length - 1)]?.id ?? null) : state.selectedLayerId })
    },
    importImage(input: { name: string; format: string; width: number; height: number }, source?: CanvasImageSource) {
      if (input.format !== 'png' && input.format !== 'jpg' && input.format !== 'webp') {
        throw new Error('不支持此图片格式，请选择 PNG、JPG 或 WebP 图片。')
      }
      if (!Number.isSafeInteger(input.width) || !Number.isSafeInteger(input.height) || input.width <= 0 || input.height <= 0) {
        throw new Error('无法读取图片尺寸，请选择有效的图片。')
      }
      const scale = Math.min(1, 4096 / Math.max(input.width, input.height))
      const image: ImageMetadata = { ...input, format: input.format, width: Math.max(1, Math.round(input.width * scale)), height: Math.max(1, Math.round(input.height * scale)), originalWidth: input.width, originalHeight: input.height }
      let imagePixels: HTMLCanvasElement | null = null
      if (source) {
        imagePixels = globalThis.document.createElement('canvas')
        imagePixels.width = image.width
        imagePixels.height = image.height
        const context = imagePixels.getContext('2d')
        if (!context) throw new Error('无法创建本地图像，请重试或更换浏览器。')
        context.imageSmoothingQuality = 'high'
        context.drawImage(source, 0, 0, image.width, image.height)
      }
      store.setState({ image, imagePixels, view: { zoom: 1, pan: { x: 0, y: 0 } } })
    },
    setView(view: CanvasView) {
      if (!Number.isFinite(view.zoom) || view.zoom <= 0 ||
        !Number.isFinite(view.pan.x) || !Number.isFinite(view.pan.y)) {
        throw new RangeError('Canvas view requires a positive finite zoom and finite coordinates.')
      }
      store.setState({ view: { zoom: view.zoom, pan: { ...view.pan } } })
    },
  }
}

export type EditorDocument = ReturnType<typeof createEditorDocument>
