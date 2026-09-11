import { createStore } from 'zustand/vanilla'

export type ImageFormat = 'png' | 'jpg' | 'webp'
export type EffectType = 'noise' | 'halftone' | 'color-map' | 'mesh-gradient' | 'pixel-stretch' | 'gaussian-blur'
export type BlendMode = 'normal' | 'multiply' | 'screen' | 'overlay' | 'soft-light' | 'hard-light' | 'color-dodge' | 'difference'
type ParameterValue = number | string | boolean | readonly { readonly [key: string]: number | string }[]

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

  return {
    getSnapshot: store.getState,
    subscribe: (listener: () => void) => store.subscribe(listener),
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
