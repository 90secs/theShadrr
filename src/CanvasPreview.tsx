import { useEffect, useRef, useState } from 'react'
import type { EditorDocument } from './editor-document'
import { createEffectRenderer } from './effect-renderer'

export function CanvasPreview({ document }: { document: EditorDocument }) {
  const [error, setError] = useState('')
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const drag = useRef<{ id: number; x: number; y: number } | null>(null)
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
      const fit = Math.min((width - 48) / state.image.width, (height - 48) / state.image.height, 1)
      const scale = Math.max(0.001, fit) * state.view.zoom
      const w = state.image.width * scale
      const h = state.image.height * scale
      try {
        const rendered = renderer.render(state)
        if (rendered) context.drawImage(rendered, (width - w) / 2 + state.view.pan.x, (height - h) / 2 + state.view.pan.y, w, h)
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
  />{error && <p className="render-error" role="alert">{error}</p>}</>
}
