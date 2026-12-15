import { useRef, useState, useSyncExternalStore } from 'react'
import type { EditorDocument, ImageFormat } from './editor-document'
import type { RenderedFrameLookup } from './effect-renderer'
import { downloadImage, encodeImageExport } from './image-export'

interface ExportControlsProps {
  document: EditorDocument
  findRenderedFrame: RenderedFrameLookup
  importing: boolean
  canExport: boolean
  noticeId?: string
}

export function ExportControls({ document, findRenderedFrame, importing, canExport, noticeId }: ExportControlsProps) {
  const state = useSyncExternalStore(document.subscribe, document.getSnapshot)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const running = useRef(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const exportImage = async () => {
    if (running.current) return
    running.current = true
    setBusy(true)
    setError('')
    setMessage('正在本地渲染完整效果链并编码图片…')
    try {
      const plan = document.prepareExport()
      // Allow the processing status to paint before synchronous GPU work begins.
      await new Promise<void>((resolve) => requestAnimationFrame(() => { setTimeout(resolve, 0) }))
      const blob = await encodeImageExport(plan, findRenderedFrame)
      downloadImage(blob, plan.filename)
      setMessage(`已生成 ${plan.filename}，下载已开始。`)
    } catch (cause) {
      setMessage('')
      setError(cause instanceof Error ? cause.message : '导出失败，请重试。')
    } finally { running.current = false; setBusy(false) }
  }
  return <div className="export-controls">
    <button disabled={importing || (!open && !canExport)} aria-expanded={open} aria-describedby={noticeId} onClick={() => setOpen(!open)}>导出图像 ↗</button>
    {open && <section className="export-panel" aria-label="导出设置" aria-busy={busy}>
      <h2>本地图片导出</h2>
      <label>导出格式<select aria-label="导出格式" disabled={busy} value={state.exportSettings.format} onChange={(event) => document.setExportSettings({ ...state.exportSettings, format: event.target.value as ImageFormat })}><option value="png">PNG</option><option value="jpg">JPG</option><option value="webp">WebP</option></select></label>
      {state.exportSettings.format !== 'png' && <label>导出质量 {Math.round(state.exportSettings.quality * 100)}%<input aria-label="导出质量" disabled={busy} type="range" min="0" max="1" step="0.01" value={state.exportSettings.quality} onChange={(event) => document.setExportSettings({ ...state.exportSettings, quality: Number(event.target.value) })} /></label>}
      {state.canvas && <p>{state.canvas.width} × {state.canvas.height} px · 完整效果链</p>}
      <p>{state.exportSettings.format === 'jpg' ? '透明区域将合成到白色背景。' : '保留透明背景。'}</p>
      <button disabled={busy || importing || !canExport} aria-describedby={noticeId} onClick={() => void exportImage()}>{busy ? '正在导出…' : '下载图片'}</button>
      <p role="status">{message}</p>
      {error && <p role="alert">{error}</p>}
    </section>}
  </div>
}
