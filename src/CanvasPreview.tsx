import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import type { Ascii } from './ascii'
import { hasVisibleImagePixels, type CanvasSize, type CanvasView, type EditorDocument, type EditorDocumentState, type Layer, type MeshPoint } from './editor-document'
import { createEffectRenderer, type RenderedFrameLookup } from './effect-renderer'
import type { NumericDragListener } from './NumericControl'

const fastPreviewMinArea = 1_500_000
const fastPreviewMaxEdge = 480
const fastAsciiMinCells = 32_768
const sliderDecisionDelay = 120

function canvasRect(size: CanvasSize, view: CanvasView, width: number, height: number) {
  const fit = Math.min((width - 48) / size.width, (height - 48) / size.height, 1)
  const scale = Math.max(0.001, fit) * view.zoom
  const w = size.width * scale, h = size.height * scale
  return { x: (width - w) / 2 + view.pan.x, y: (height - h) / 2 + view.pan.y, w, h, scale }
}
const selectedLayer = (state: EditorDocumentState) => state.layers.find(({ id }) => id === state.selectedLayerId)
const meshLayer = (layer: Layer | undefined) =>
  layer?.kind === 'effect' && layer.type === 'mesh-gradient' && layer.visible ? layer : undefined

type PreviewDrag = { id: number; x: number; y: number } & (
  { mode: 'pan' } | { mode: 'image'; layerId: string } | { mode: 'mesh'; layerId: string; point: number }
)

export type PreviewStatus = 'ready' | 'processing' | 'fast' | 'error'

interface CanvasPreviewProps {
  document: EditorDocument
  onFrameLookupChange: (lookup: RenderedFrameLookup | null) => void
  onPreviewDragChange: (listener: NumericDragListener | null) => void
  importing: boolean
  onStatusChange: (status: PreviewStatus) => void
  pickLayerId?: string
  pickEffectLabel?: string
  onPickColor: (color: string) => void
}

interface PickSource {
  layerId: string
  rect: ReturnType<typeof canvasRect>
  readPixel: ReturnType<typeof createEffectRenderer>['readPixel']
}

export function CanvasPreview({ document, onFrameLookupChange, onPreviewDragChange, importing, onStatusChange, pickLayerId, pickEffectLabel = '抖动', onPickColor }: CanvasPreviewProps) {
  const [error, setError] = useState('')
  const [spacePressed, setSpacePressed] = useState(false)
  const [activeDragMode, setActiveDragMode] = useState<PreviewDrag['mode'] | null>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const spaceHeld = useRef(false)
  const drag = useRef<PreviewDrag | null>(null)
  const pickTarget = useRef<string | undefined>(undefined)
  const pickSource = useRef<PickSource | null>(null)
  const requestDraw = useRef<(() => void) | null>(null)
  const endDrag = () => {
    drag.current = null
    document.endGesture()
    setActiveDragMode(null)
  }
  useEffect(() => {
    const releaseSpace = () => { spaceHeld.current = false; setSpacePressed(false) }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== 'Space' || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return
      spaceHeld.current = true
      setSpacePressed(true)
      const { target } = event
      const onControl = target instanceof HTMLElement && (target.isContentEditable || target.closest('input, textarea, select, button, [role="button"]'))
      // Preserve Space on a focused control. A canvas pointerdown takes focus if a drag starts.
      if (!onControl) event.preventDefault()
    }
    const onKeyUp = (event: KeyboardEvent) => { if (event.code === 'Space') releaseSpace() }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', releaseSpace)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', releaseSpace)
    }
  }, [])
  useEffect(() => {
    pickTarget.current = pickLayerId
    pickSource.current = null
    requestDraw.current?.()
  }, [pickLayerId])
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    let renderer: ReturnType<typeof createEffectRenderer>
    try { renderer = createEffectRenderer() } catch (cause) {
      const failed = requestAnimationFrame(() => { setError(cause instanceof Error ? cause.message : '图像处理启动失败。'); onStatusChange('error') })
      return () => cancelAnimationFrame(failed)
    }
    onFrameLookupChange(renderer.getRenderedFrame)
    let renderedState: EditorDocumentState | null = null
    let renderedFast = false
    let previewDrag: 'idle' | 'pending' | 'moving' = 'idle'
    let previewDragLayerId: string | null = null
    let sliderDecisionTimer = 0
    let inputBaseLayers: EditorDocumentState['layers'] | null = null
    let inputLayers: EditorDocumentState['layers'] = []
    let inputTargetId: string | undefined
    const renderState = () => {
      const state = document.getSnapshot()
      const target = pickTarget.current
      if (target === undefined) return state
      if (inputBaseLayers !== state.layers || inputTargetId !== target) {
        inputBaseLayers = state.layers
        inputTargetId = target
        const index = state.layers.findIndex(({ id }) => id === target)
        inputLayers = index === -1 ? state.layers : state.layers.slice(0, index)
      }
      return { ...state, layers: inputLayers }
    }
    const canUseFastPreview = (state: EditorDocumentState) => {
      if (pickTarget.current !== undefined || !state.canvas) return false
      if (previewDragLayerId !== null && state.selectedLayerId !== previewDragLayerId) return false
      const layer = selectedLayer(state)
      if (layer?.kind !== 'effect' || !layer.visible) return false
      const { width, height } = state.canvas
      const area = width * height
      if (layer.type === 'ordered-dither') return area >= fastPreviewMinArea
      if (layer.type !== 'ascii' || Math.max(width, height) <= fastPreviewMaxEdge) return false
      const { size, aspect } = layer.parameters as Ascii
      const cellArea = Math.max(1, size * aspect) * size
      return area >= fastPreviewMinArea || area / cellArea >= fastAsciiMinCells
    }
    const isFastPreview = (state: EditorDocumentState) => previewDrag === 'moving' && canUseFastPreview(state)
    let processing = false
    const draw = () => {
      processing = false
      pickSource.current = null
      const state = renderState()
      const fast = isFastPreview(state)
      const { width, height } = canvas.getBoundingClientRect()
      const ratio = window.devicePixelRatio || 1
      canvas.width = Math.round(width * ratio)
      canvas.height = Math.round(height * ratio)
      const context = canvas.getContext('2d')
      if (!context || !state.canvas) { onStatusChange('ready'); return }
      context.scale(ratio, ratio)
      const rect = canvasRect(state.canvas, state.view, width, height)
      try {
        const rendered = renderer.render(state, fast ? fastPreviewMaxEdge : undefined)
        if (rendered) {
          context.drawImage(rendered, rect.x, rect.y, rect.w, rect.h)
          if (pickTarget.current !== undefined) pickSource.current = { layerId: pickTarget.current, rect, readPixel: renderer.readPixel }
        }
        const visibleImage = hasVisibleImagePixels(state)
        if (!visibleImage) {
          context.strokeStyle = '#a5af9e'
          context.strokeRect(rect.x, rect.y, rect.w, rect.h)
        }
        const mesh = visibleImage && meshLayer(selectedLayer(state))
        if (mesh) (mesh.parameters.points as readonly MeshPoint[]).forEach((point, index) => {
          const x = rect.x + point.x * rect.w, y = rect.y + point.y * rect.h
          context.beginPath(); context.arc(x, y, 13, 0, Math.PI * 2)
          context.fillStyle = point.color; context.fill()
          context.lineWidth = 3; context.strokeStyle = '#ffffff'; context.stroke()
          context.font = 'bold 12px sans-serif'; context.textAlign = 'center'; context.textBaseline = 'middle'
          context.lineWidth = 3; context.strokeStyle = '#172554'; context.strokeText(String(index + 1), x, y)
          context.fillStyle = '#ffffff'; context.fillText(String(index + 1), x, y)
        })
        setError('')
        renderedState = state
        renderedFast = fast
        onStatusChange(fast ? 'fast' : 'ready')
      } catch (cause) { setError(cause instanceof Error ? cause.message : '图像处理失败。'); onStatusChange('error') }
    }
    let frame = 0
    const schedule = () => {
      cancelAnimationFrame(frame)
      if (previewDrag === 'pending' && canUseFastPreview(document.getSnapshot())) return
      frame = requestAnimationFrame(() => {
        const state = renderState()
        const fast = isFastPreview(state)
        const needsRender = state.canvas !== renderedState?.canvas || state.layers !== renderedState?.layers || fast !== renderedFast
        if (!fast && !processing && hasVisibleImagePixels(state) && needsRender) {
          // Paint the real pending state before blocking GPU work. A second frame
          // leaves a paint opportunity; cached pan/zoom redraws need no busy state.
          flushSync(() => onStatusChange('processing'))
          processing = true
          frame = requestAnimationFrame(draw)
        } else draw()
      })
    }
    const finishPreviewDrag = () => {
      clearTimeout(sliderDecisionTimer)
      if (previewDrag === 'idle') return
      previewDrag = 'idle'
      previewDragLayerId = null
      schedule()
    }
    onPreviewDragChange((phase) => {
      clearTimeout(sliderDecisionTimer)
      const state = document.getSnapshot()
      if (phase === 'end' || !canUseFastPreview(state)) {
        finishPreviewDrag()
        return
      }
      previewDragLayerId = state.selectedLayerId
      if (phase === 'start') {
        // A click or held pointer without movement still renders at full size.
        previewDrag = 'pending'
        schedule()
        sliderDecisionTimer = window.setTimeout(finishPreviewDrag, sliderDecisionDelay)
      } else {
        const enteringFastPreview = previewDrag !== 'moving'
        previewDrag = 'moving'
        if (enteringFastPreview) schedule()
      }
    })
    window.addEventListener('blur', finishPreviewDrag)
    requestDraw.current = schedule
    const unsubscribe = document.subscribe(schedule)
    const observer = new ResizeObserver(schedule)
    observer.observe(canvas)
    schedule()
    return () => {
      requestDraw.current = null
      onFrameLookupChange(null)
      onPreviewDragChange(null)
      pickSource.current = null
      clearTimeout(sliderDecisionTimer)
      window.removeEventListener('blur', finishPreviewDrag)
      cancelAnimationFrame(frame)
      unsubscribe()
      observer.disconnect()
      renderer.dispose()
      document.endGesture()
      onStatusChange('ready')
    }
  }, [document, onStatusChange, onFrameLookupChange, onPreviewDragChange])
  const restingPointerMode = pickLayerId !== undefined ? 'pick' : selectedLayer(document.getSnapshot())?.kind === 'image' ? 'image' : undefined
  const pointerMode = importing ? undefined : activeDragMode ?? (spacePressed ? 'pan' : restingPointerMode)
  return <><canvas ref={canvasRef} className="image-preview" data-pointer-mode={pointerMode} data-dragging={activeDragMode !== null || undefined} tabIndex={0}
    aria-label={pickLayerId === undefined ? '图片预览，拖动选中图像，按住空格拖动平移' : `${pickEffectLabel}输入预览，点击可见像素取色，按 Esc 取消`}
    onPointerDown={(event) => {
      // Finishing an import records its own edit and must not interrupt a drag.
      if (importing || event.button !== 0 || drag.current) return
      const state = document.getSnapshot()
      if (!state.canvas) return
      if (pickLayerId !== undefined && !spaceHeld.current) {
        const source = pickSource.current
        if (source?.layerId !== pickLayerId) return
        const bounds = event.currentTarget.getBoundingClientRect()
        const x = Math.floor((event.clientX - bounds.left - source.rect.x) / source.rect.scale)
        const y = Math.floor((event.clientY - bounds.top - source.rect.y) / source.rect.scale)
        const pixel = source.readPixel(x, y)
        if (pixel?.[3]) {
          event.preventDefault()
          onPickColor(`#${Array.from(pixel.subarray(0, 3), (channel) => channel.toString(16).padStart(2, '0')).join('').toUpperCase()}`)
        }
        return
      }
      const start = { id: event.pointerId, x: event.clientX, y: event.clientY }
      const layer = selectedLayer(state)
      if (spaceHeld.current) {
        drag.current = { ...start, mode: 'pan' }
      } else if (layer?.kind === 'image') {
        drag.current = { ...start, mode: 'image', layerId: layer.id }
      } else {
        const mesh = meshLayer(layer)
        if (!mesh || !hasVisibleImagePixels(state)) return
        const bounds = event.currentTarget.getBoundingClientRect()
        const rect = canvasRect(state.canvas, state.view, bounds.width, bounds.height)
        const points = mesh.parameters.points as readonly MeshPoint[]
        const point = points.findLastIndex((point) => Math.hypot(event.clientX - bounds.left - rect.x - point.x * rect.w, event.clientY - bounds.top - rect.y - point.y * rect.h) <= 16)
        if (point < 0) return
        drag.current = { ...start, mode: 'mesh', layerId: mesh.id, point }
      }
      event.currentTarget.focus({ preventScroll: true })
      document.beginGesture()
      event.currentTarget.setPointerCapture(event.pointerId)
      setActiveDragMode(drag.current.mode)
    }}
    onPointerMove={(event) => {
      const previous = drag.current
      if (!previous || previous.id !== event.pointerId) return
      const state = document.getSnapshot()
      const { view } = state
      const dx = event.clientX - previous.x, dy = event.clientY - previous.y
      drag.current = { ...previous, x: event.clientX, y: event.clientY }
      if (previous.mode === 'pan') {
        document.setView({ ...view, pan: { x: view.pan.x + dx, y: view.pan.y + dy } })
        return
      }
      if (!state.canvas || state.selectedLayerId !== previous.layerId) { endDrag(); return }
      const bounds = event.currentTarget.getBoundingClientRect()
      const rect = canvasRect(state.canvas, view, bounds.width, bounds.height)
      const layer = selectedLayer(state)
      if (previous.mode === 'image') {
        if (layer?.kind !== 'image') { endDrag(); return }
        document.updateImageTransform(layer.id, { x: layer.transform.x + dx / rect.scale, y: layer.transform.y + dy / rect.scale })
        return
      }
      const mesh = meshLayer(layer)
      if (!mesh || !hasVisibleImagePixels(state)) { endDrag(); return }
      const clamp = (value: number) => Math.max(0, Math.min(1, value))
      document.updateParameters(mesh.id, { points: (mesh.parameters.points as readonly MeshPoint[]).map((point, i) => i === previous.point ? { ...point, x: clamp((event.clientX - bounds.left - rect.x) / rect.w), y: clamp((event.clientY - bounds.top - rect.y) / rect.h) } : point) })
    }}
    onBlur={(event) => {
      // Focusing another control ends the drag before a keyboard edit can start.
      const pointer = drag.current?.id
      if (pointer === undefined) return
      endDrag()
      if (event.currentTarget.hasPointerCapture(pointer)) event.currentTarget.releasePointerCapture(pointer)
    }}
    onPointerUp={(event) => { if (drag.current?.id === event.pointerId) endDrag() }}
    onPointerCancel={(event) => { if (drag.current?.id === event.pointerId) endDrag() }}
    onLostPointerCapture={(event) => { if (drag.current?.id === event.pointerId) endDrag() }}
  />{error && <p className="render-error" role="alert">{error}</p>}</>
}
