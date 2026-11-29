import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { isVisibleImageLayer, type CanvasSize, type CanvasView, type EditorDocument, type EditorDocumentState, type EffectLayer, type MeshPoint } from './editor-document'
import { createEffectRenderer } from './effect-renderer'

function canvasRect(size: CanvasSize, view: CanvasView, width: number, height: number) {
  const fit = Math.min((width - 48) / size.width, (height - 48) / size.height, 1)
  const scale = Math.max(0.001, fit) * view.zoom
  const w = size.width * scale, h = size.height * scale
  return { x: (width - w) / 2 + view.pan.x, y: (height - h) / 2 + view.pan.y, w, h }
}
const selectedMesh = (state: EditorDocumentState) => state.layers.find((layer): layer is EffectLayer =>
  layer.kind === 'effect' && layer.id === state.selectedLayerId && layer.type === 'mesh-gradient' && layer.visible)
const hasVisiblePixels = (state: EditorDocumentState) => Boolean(state.layers.find(isVisibleImageLayer)?.pixels)

export type PreviewStatus = 'ready' | 'processing' | 'error'

export function CanvasPreview({ document, onStatusChange }: { document: EditorDocument; onStatusChange: (status: PreviewStatus) => void }) {
  const [error, setError] = useState('')
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const drag = useRef<{ id: number; x: number; y: number; layerId?: string; point?: number } | null>(null)
  const endDrag = () => { drag.current = null; document.endGesture() }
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
        else {
          context.strokeStyle = '#a5af9e'
          context.strokeRect(rect.x, rect.y, rect.w, rect.h)
        }
        const mesh = rendered && selectedMesh(state)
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
        if (!processing && hasVisiblePixels(state) && (state.canvas !== renderedState?.canvas || state.layers !== renderedState?.layers)) {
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
  return <><canvas ref={canvasRef} className="image-preview" aria-label="图片预览；拖动平移，使用上方按钮缩放"
    onPointerDown={(event) => {
      if (event.button !== 0 || drag.current) return
      document.beginGesture()
      drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY }
      const state = document.getSnapshot()
      const mesh = selectedMesh(state)
      if (state.canvas && hasVisiblePixels(state) && mesh) {
        const bounds = event.currentTarget.getBoundingClientRect()
        const rect = canvasRect(state.canvas, state.view, bounds.width, bounds.height)
        const points = mesh.parameters.points as readonly MeshPoint[]
        const point = points.findLastIndex((point) => Math.hypot(event.clientX - bounds.left - rect.x - point.x * rect.w, event.clientY - bounds.top - rect.y - point.y * rect.h) <= 16)
        if (point >= 0) drag.current = { ...drag.current, layerId: mesh.id, point }
      }
      event.currentTarget.setPointerCapture(event.pointerId)
    }}
    onPointerMove={(event) => {
      const previous = drag.current
      if (!previous || previous.id !== event.pointerId) return
      if (previous.layerId && previous.point !== undefined) {
        const state = document.getSnapshot()
        const mesh = selectedMesh(state)
        if (!state.canvas || !hasVisiblePixels(state) || mesh?.id !== previous.layerId) { endDrag(); return }
        const bounds = event.currentTarget.getBoundingClientRect()
        const rect = canvasRect(state.canvas, state.view, bounds.width, bounds.height)
        const clamp = (value: number) => Math.max(0, Math.min(1, value))
        document.updateParameters(mesh.id, { points: (mesh.parameters.points as readonly MeshPoint[]).map((point, i) => i === previous.point ? { ...point, x: clamp((event.clientX - bounds.left - rect.x) / rect.w), y: clamp((event.clientY - bounds.top - rect.y) / rect.h) } : point) })
        return
      }
      const view = document.getSnapshot().view
      document.setView({ ...view, pan: { x: view.pan.x + event.clientX - previous.x, y: view.pan.y + event.clientY - previous.y } })
      drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY }
    }}
    onPointerUp={(event) => { if (drag.current?.id === event.pointerId) endDrag() }}
    onPointerCancel={(event) => { if (drag.current?.id === event.pointerId) endDrag() }}
    onLostPointerCapture={(event) => { if (drag.current?.id === event.pointerId) endDrag() }}
  />{error && <p className="render-error" role="alert">{error}</p>}</>
}
