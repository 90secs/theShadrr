import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { hasVisibleImagePixels, type CanvasSize, type CanvasView, type EditorDocument, type EditorDocumentState, type Layer, type MeshPoint } from './editor-document'
import { createEffectRenderer } from './effect-renderer'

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

export type PreviewStatus = 'ready' | 'processing' | 'error'

export function CanvasPreview({ document, importing, onStatusChange }: { document: EditorDocument; importing: boolean; onStatusChange: (status: PreviewStatus) => void }) {
  const [error, setError] = useState('')
  const [spacePressed, setSpacePressed] = useState(false)
  const [activeDragMode, setActiveDragMode] = useState<PreviewDrag['mode'] | null>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const spaceHeld = useRef(false)
  const drag = useRef<PreviewDrag | null>(null)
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
    const canvas = canvasRef.current
    if (!canvas) return
    let renderer: ReturnType<typeof createEffectRenderer>
    try { renderer = createEffectRenderer() } catch (cause) {
      const failed = requestAnimationFrame(() => { setError(cause instanceof Error ? cause.message : '图像处理启动失败。'); onStatusChange('error') })
      return () => cancelAnimationFrame(failed)
    }
    let renderedState: EditorDocumentState | null = null
    let processing = false
    const draw = () => {
      processing = false
      const state = document.getSnapshot()
      const { width, height } = canvas.getBoundingClientRect()
      const ratio = window.devicePixelRatio || 1
      canvas.width = Math.round(width * ratio)
      canvas.height = Math.round(height * ratio)
      const context = canvas.getContext('2d')
      if (!context || !state.canvas) { onStatusChange('ready'); return }
      context.scale(ratio, ratio)
      const rect = canvasRect(state.canvas, state.view, width, height)
      try {
        const rendered = renderer.render(state)
        if (rendered) context.drawImage(rendered, rect.x, rect.y, rect.w, rect.h)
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
        onStatusChange('ready')
      } catch (cause) { setError(cause instanceof Error ? cause.message : '图像处理失败。'); onStatusChange('error') }
    }
    let frame = 0
    const schedule = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const state = document.getSnapshot()
        if (!processing && hasVisibleImagePixels(state) && (state.canvas !== renderedState?.canvas || state.layers !== renderedState?.layers)) {
          // Paint the real pending state before blocking GPU work. A second frame
          // leaves a paint opportunity; cached pan/zoom redraws need no busy state.
          flushSync(() => onStatusChange('processing'))
          processing = true
          frame = requestAnimationFrame(draw)
        } else draw()
      })
    }
    const unsubscribe = document.subscribe(schedule)
    const observer = new ResizeObserver(schedule)
    observer.observe(canvas)
    schedule()
    return () => { cancelAnimationFrame(frame); unsubscribe(); observer.disconnect(); renderer.dispose(); document.endGesture(); onStatusChange('ready') }
  }, [document, onStatusChange])
  const pointerMode = importing ? undefined : activeDragMode ?? (spacePressed ? 'pan' : selectedLayer(document.getSnapshot())?.kind === 'image' ? 'image' : undefined)
  return <><canvas ref={canvasRef} className="image-preview" data-pointer-mode={pointerMode} data-dragging={activeDragMode !== null || undefined} tabIndex={0} aria-label="图片预览，拖动选中图像，按住空格拖动平移"
    onPointerDown={(event) => {
      // Finishing an import records its own edit and must not interrupt a drag.
      if (importing || event.button !== 0 || drag.current) return
      const state = document.getSnapshot()
      if (!state.canvas) return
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
