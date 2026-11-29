import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createEditorDocument, isImageLayer, type EditorDocument } from './editor-document'
import { loadLocalImage } from './local-image'
import { CanvasPreview, type PreviewStatus } from './CanvasPreview'
import { LayerStack, EffectParameters } from './EffectPanels'
import { ExportControls } from './ExportControls'
import './App.css'

function supportsWebGL2() {
  try {
    const context = document.createElement('canvas').getContext('webgl2')
    if (!context) return false
    context.getExtension('WEBGL_lose_context')?.loseContext()
    return true
  } catch {
    return false
  }
}

function Workspace({ document }: { document: EditorDocument }) {
  const state = useSyncExternalStore(document.subscribe, document.getSnapshot)
  const fileInput = useRef<HTMLInputElement>(null)
  const importQueue = useRef<Promise<void> | null>(null)
  const importSession = useRef(0)
  const [busy, setBusy] = useState(false)
  const [previewStatus, setPreviewStatus] = useState<PreviewStatus>('ready')
  const [importErrors, setImportErrors] = useState<string[]>([])
  useEffect(() => () => { importSession.current += 1 }, [])
  const importFiles = (files: FileList | null) => {
    // File inputs clear their FileList and drops only expose it during the event.
    const batch = Array.from(files ?? [])
    if (batch.length === 0) return
    const session = importSession.current
    if (!importQueue.current) setImportErrors([])
    setBusy(true)
    const pending = (importQueue.current ?? Promise.resolve()).then(async () => {
      if (session !== importSession.current) return
      const images: Awaited<ReturnType<typeof loadLocalImage>>[] = []
      const failures: string[] = []
      for (const file of batch) {
        try {
          images.push(await loadLocalImage(file))
        } catch (cause) {
          failures.push(`${file.name}：${cause instanceof Error ? cause.message : '图片导入失败，请重试。'}`)
        }
        if (session !== importSession.current) return
      }
      document.importImages(images)
      if (failures.length) setImportErrors((previous) => [...previous, ...failures])
    }).catch((cause: unknown) => {
      if (session === importSession.current) setImportErrors((previous) => [...previous, cause instanceof Error ? cause.message : '图片导入失败，请重试。'])
    })
    importQueue.current = pending
    void pending.then(() => {
      if (session !== importSession.current || importQueue.current !== pending) return
      importQueue.current = null
      setBusy(false)
    })
  }
  const zoom = (factor: number) => document.setView({ ...state.view, zoom: Math.max(0.1, Math.min(8, state.view.zoom * factor)) })
  const { canvas } = state
  const images = state.layers.filter(isImageLayer).map(({ image }) => image)
  const image = images[0]
  const resizedImages = images.filter((image) => image.width !== image.originalWidth || image.height !== image.originalHeight)
  const dimensions = canvas && `${canvas.width} × ${canvas.height}`
  return (
    <div className="workspace"
      onDragOver={(event) => { if (event.dataTransfer.types.includes('Files')) { event.preventDefault(); event.dataTransfer.dropEffect = 'copy' } }}
      onDrop={(event) => { if (event.dataTransfer.files.length) { event.preventDefault(); importFiles(event.dataTransfer.files) } }}>
      <input ref={fileInput} type="file" hidden multiple accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp" aria-label="选择本地图片" onChange={(event) => { importFiles(event.target.files); event.target.value = '' }} />
      <header className="topbar">
        <a className="wordmark" href={import.meta.env.BASE_URL}>theShadrr<span>®</span></a>
        <span className="project-name">未命名实验 <span>/ 001</span></span>
        <span className="local-badge"><i />本地工作台</span>
        <button disabled={busy || (!canvas && !state.layers.length && !state.needsImageReimport)}
          onClick={() => { document.newCanvas(); setImportErrors([]) }}>新建画布</button>
        <div className="history-controls" role="group" aria-label="编辑历史">
          <button disabled={!state.canUndo || busy} onClick={() => document.undo()}>↶ 撤销</button>
          <button disabled={!state.canRedo || busy} onClick={() => document.redo()}>↷ 重做</button>
        </div>
        <ExportControls key={canvas ? 'canvas' : 'empty'} document={document} importing={busy} />
      </header>
      <main className="editor" aria-label="图像效果工作台">
        <LayerStack key={canvas ? 'canvas' : 'empty'} document={document} />
        <section className="canvas-panel" aria-labelledby="canvas-title">
          <div className="canvas-toolbar"><h2 id="canvas-title">画布 <span>/ PREVIEW</span></h2><div className="view-controls"><button disabled={!canvas} onClick={() => zoom(1 / 1.25)} aria-label="缩小预览">−</button><span>{Math.round(state.view.zoom * 100)}%</span><button disabled={!canvas} onClick={() => zoom(1.25)} aria-label="放大预览">＋</button><button disabled={!canvas} onClick={() => document.resetView()}>适应画布</button></div></div>
          <div className="canvas-space" aria-busy={busy || previewStatus === 'processing'}>
            <span className="coordinate top-left" aria-hidden="true">＋</span><span className="coordinate bottom-right" aria-hidden="true">＋</span>
            {canvas ? <CanvasPreview document={document} onStatusChange={setPreviewStatus} /> : <div className="import-guide">
              <div className="artwork" aria-hidden="true"><div /><div /><div /></div>
              <span className="eyebrow">YOUR NEXT EXPERIMENT</span>
              <h1>{state.needsImageReimport ? '编辑设置已恢复。' : '给图像一点新想法。'}</h1>
              <p>{state.needsImageReimport ? '原始图片未保存，请重新导入图片以继续编辑。' : '从本机导入图片，开启视觉实验。'}</p>
              <button className="import-button" disabled={busy} onClick={() => fileInput.current?.click()}>＋ 导入图片</button>
              <span className="formats">PNG · JPG · WebP</span>
              <p className="availability">也可以将图片拖入工作台</p>
            </div>}
          </div>
          {busy && <p className="import-message" role="status">正在本地读取并处理图片…</p>}
          {importErrors.length > 0 && <p className="import-message error" role="alert">{importErrors.join('\n')}</p>}
          {resizedImages.length > 0 && <p className="import-message" role="status">{resizedImages.map((image) => `${image.name} 的原图 ${image.originalWidth} × ${image.originalHeight} 超过最长边 4096px，已在本地缩小为 ${image.width} × ${image.height}。`).join('\n')}{images.length === 1 && canvas?.width === image.width && canvas.height === image.height && '导出将基于缩小后的图片。'}</p>}
          <div className="canvas-footer"><span className="image-name">{image ? `${image.name} · ${dimensions}` : dimensions ?? '尚未导入图片'}</span>{canvas && <button disabled={busy} onClick={() => fileInput.current?.click()}>＋ 导入图片</button>}<span>原图与处理均留在本机</span></div>
        </section>
        <EffectParameters document={document} />
      </main>
      <footer className="statusbar"><span role="status"><i /> {busy ? '正在本地读取并处理图片…' : previewStatus === 'processing' ? '正在本地处理效果链…' : previewStatus === 'error' ? '预览处理失败，请查看提示' : '实验室就绪'}</span><span>LOCAL IMAGE LAB <b>v0.2.0</b></span></footer>
    </div>
  )
}

function App() {
  const [editorDocument] = useState(() => {
    try { return createEditorDocument(window.localStorage) }
    catch { return createEditorDocument() }
  })
  const [webglAvailable] = useState(supportsWebGL2)
  const [narrow, setNarrow] = useState(() => window.matchMedia('(max-width: 1023px)').matches)
  useEffect(() => {
    const media = window.matchMedia('(max-width: 1023px)')
    const update = () => setNarrow(media.matches)
    media.addEventListener('change', update)
    update()
    return () => media.removeEventListener('change', update)
  }, [])

  if (narrow || !webglAvailable) {
    return <main className="compatibility"><span className="wordmark">theShadrr<span>®</span></span><div className="compatibility-card"><span className="eyebrow">LOCAL IMAGE LAB</span><h1>{narrow ? '请在桌面设备打开' : '浏览器不支持 WebGL 2'}</h1><p>{narrow ? '工作台需要至少 1024px 的窗口宽度。请使用桌面浏览器，或将窗口放大后继续。' : 'theShadrr 需要 WebGL 2 来处理图片。请使用支持 WebGL 2 的桌面浏览器，并检查硬件加速设置。'}</p></div></main>
  }
  return <Workspace document={editorDocument} />
}

export default App
