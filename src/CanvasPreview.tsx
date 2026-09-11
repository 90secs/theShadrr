import { useEffect, useRef, useState } from 'react'
import type { EditorDocument, EditorDocumentState, MeshPoint } from './editor-document'
import { createEffectRenderer } from './effect-renderer'

function imageRect(state: EditorDocumentState, width: number, height: number) {
  const image = state.image!
  const fit = Math.min((width - 48) / image.width, (height - 48) / image.height, 1)
  const scale = Math.max(0.001, fit) * state.view.zoom
  const w = image.width * scale, h = image.height * scale
  return { x: (width - w) / 2 + state.view.pan.x, y: (height - h) / 2 + state.view.pan.y, w, h }
}
const selectedMesh = (state: EditorDocumentState) => state.layers.find((layer) => layer.id === state.selectedLayerId && layer.type === 'mesh-gradient' && layer.visible)

export function CanvasPreview({ document }: { document: EditorDocument }) {
  const [error, setError] = useState('')
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const drag = useRef<{ id: number; x: number; y: number; layerId?: string; point?: number } | null>(null)
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    let renderer: ReturnType<typeof createEffectRenderer>
    try { renderer = createEffectRenderer() } catch (cause) {
      const failed = requestAnimationFrame(() => setError(cause instanceof Error ? cause.message : '图像处理启动失败。'))
      return () => cancelAnimationFrame(failed)
    }
    const draw = () => {
      const state = document.getSnapshot()
      const { width, height } = canvas.getBoundingClientRect()
      const ratio = window.devicePixelRatio || 1
      canvas.width = Math.round(width * ratio)
      canvas.height = Math.round(height * ratio)
      const context = canvas.getContext('2d')
      if (!context || !state.image || !state.imagePixels) return
      context.scale(ratio, ratio)
      const rect = imageRect(state, width, height)
      try {
        const rendered = renderer.render(state)
        if (rendered) context.drawImage(rendered, rect.x, rect.y, rect.w, rect.h)
        const mesh = selectedMesh(state)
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
      } catch (cause) { setError(cause instanceof Error ? cause.message : '图像处理失败。') }
    }
    let frame = 0
    const schedule = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(draw)
    }
    const unsubscribe = document.subscribe(schedule)
    const observer = new ResizeObserver(schedule)
    observer.observe(canvas)
    schedule()
    return () => { cancelAnimationFrame(frame); unsubscribe(); observer.disconnect(); renderer.dispose() }
  }, [document])
  return <><canvas ref={canvasRef} className="image-preview" aria-label="图片预览；拖动平移，使用上方按钮缩放"
    onPointerDown={(event) => {
      if (event.button !== 0) return
      drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY }
      const state = document.getSnapshot()
      const mesh = selectedMesh(state)
      if (state.image && mesh) {
        const bounds = event.currentTarget.getBoundingClientRect()
        const rect = imageRect(state, bounds.width, bounds.height)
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
        if (!state.image || mesh?.id !== previous.layerId) { drag.current = null; return }
        const bounds = event.currentTarget.getBoundingClientRect()
        const rect = imageRect(state, bounds.width, bounds.height)
        const clamp = (value: number) => Math.max(0, Math.min(1, value))
        document.updateParameters(mesh.id, { points: (mesh.parameters.points as readonly MeshPoint[]).map((point, i) => i === previous.point ? { ...point, x: clamp((event.clientX - bounds.left - rect.x) / rect.w), y: clamp((event.clientY - bounds.top - rect.y) / rect.h) } : point) })
        return
      }
      const view = document.getSnapshot().view
      document.setView({ ...view, pan: { x: view.pan.x + event.clientX - previous.x, y: view.pan.y + event.clientY - previous.y } })
      drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY }
    }}
    onPointerUp={() => { drag.current = null }}
    onPointerCancel={() => { drag.current = null }}
    onLostPointerCapture={() => { drag.current = null }}
  />{error && <p className="render-error" role="alert">{error}</p>}</>
}
