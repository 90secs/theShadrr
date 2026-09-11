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
  readonly layers: readonly EffectLayer[]
  readonly selectedLayerId: string | null
  readonly view: CanvasView
  readonly exportSettings: { readonly format: ImageFormat; readonly quality: number }
}

/** The shared document boundary for UI, rendering, and behavioral tests. */
export function createEditorDocument() {
  const store = createStore<EditorDocumentState>(() => ({
    image: null,
    layers: [],
    selectedLayerId: null,
    view: { zoom: 1, pan: { x: 0, y: 0 } },
    exportSettings: { format: 'png', quality: 0.92 },
  }))

  return {
    getSnapshot: store.getState,
    subscribe: (listener: () => void) => store.subscribe(listener),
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
