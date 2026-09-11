import { useEffect, useRef, useSyncExternalStore } from 'react'
import type { EditorDocument } from './editor-document'

export function CanvasPreview({ document }: { document: EditorDocument }) {
  const state = useSyncExternalStore(document.subscribe, document.getSnapshot)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const drag = useRef<{ id: number; x: number; y: number } | null>(null)
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const draw = () => {
      const { width, height } = canvas.getBoundingClientRect()
      const ratio = window.devicePixelRatio || 1
      canvas.width = Math.round(width * ratio)
      canvas.height = Math.round(height * ratio)
      const context = canvas.getContext('2d')
      if (!context || !state.image || !state.imagePixels) return
      context.scale(ratio, ratio)
      const fit = Math.min((width - 48) / state.image.width, (height - 48) / state.image.height, 1)
      const scale = Math.max(0.001, fit) * state.view.zoom
      const w = state.image.width * scale
      const h = state.image.height * scale
      context.drawImage(state.imagePixels, (width - w) / 2 + state.view.pan.x, (height - h) / 2 + state.view.pan.y, w, h)
    }
    const observer = new ResizeObserver(draw)
    observer.observe(canvas)
    draw()
    return () => observer.disconnect()
  }, [state])
  return <canvas ref={canvasRef} className="image-preview" aria-label="图片预览；拖动平移，使用上方按钮缩放"
    onPointerDown={(event) => {
      if (event.button !== 0) return
      drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY }
      event.currentTarget.setPointerCapture(event.pointerId)
    }}
    onPointerMove={(event) => {
      const previous = drag.current
      if (!previous || previous.id !== event.pointerId) return
      const view = document.getSnapshot().view
      document.setView({ ...view, pan: { x: view.pan.x + event.clientX - previous.x, y: view.pan.y + event.clientY - previous.y } })
      drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY }
    }}
    onPointerUp={() => { drag.current = null }}
    onPointerCancel={() => { drag.current = null }}
    onLostPointerCapture={() => { drag.current = null }}
  />
}
