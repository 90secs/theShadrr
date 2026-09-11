import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createEditorDocument, type EditorDocument } from './editor-document'
import { decodeLocalImage } from './local-image'
import { CanvasPreview } from './CanvasPreview'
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
  const importSequence = useRef(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => () => { importSequence.current += 1 }, [])
  const importFile = async (files: FileList | null) => {
    if (!files?.length) return
    const sequence = ++importSequence.current
    setError('')
    setBusy(false)
    if (files.length !== 1) {
      setError('请一次导入一张 PNG、JPG 或 WebP 图片。')
      return
    }
    const file = files[0]
    setBusy(true)
    try {
      const { bitmap, format } = await decodeLocalImage(file)
      try {
        if (sequence !== importSequence.current) return
        document.importImage({ name: file.name, format, width: bitmap.width, height: bitmap.height }, bitmap)
      } finally {
        bitmap.close()
      }
    } catch (cause) {
      if (sequence === importSequence.current) setError(cause instanceof Error ? cause.message : '图片导入失败，请重试。')
    } finally {
      if (sequence === importSequence.current) setBusy(false)
    }
  }
  const zoom = (factor: number) => document.setView({ ...state.view, zoom: Math.max(0.1, Math.min(8, state.view.zoom * factor)) })
  const resized = state.image && (state.image.width !== state.image.originalWidth || state.image.height !== state.image.originalHeight)
  return (
    <div className="workspace" onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = 'copy' }} onDrop={(event) => { event.preventDefault(); void importFile(event.dataTransfer.files) }}>
      <input ref={fileInput} type="file" hidden accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp" aria-label="选择本地图片" onChange={(event) => { void importFile(event.target.files); event.target.value = '' }} />
      <header className="topbar">
        <a className="wordmark" href="/">theShadrr<span>®</span></a>
        <span className="project-name">未命名实验 <span>/ 001</span></span>
        <span className="local-badge"><i />本地工作台</span>
        <button disabled>导出图像 ↗</button>
      </header>
      <main className="editor" aria-label="图像效果工作台">
        <aside className="panel effects" aria-labelledby="effects-title">
          <div className="panel-heading"><h2 id="effects-title">效果链</h2><span>{String(state.layers.length).padStart(2, '0')}</span></div>
          <button className="add-effect" disabled>＋ 添加效果</button>
          <div className="panel-empty"><span className="layer-symbol" aria-hidden="true">▱</span><h3>从一张图片开始</h3><p>导入图片后，在这里叠加效果，<br />探索属于你的视觉语言。</p></div>
          <div className="panel-foot">按顺序叠加 · 自由实验</div>
        </aside>
        <section className="canvas-panel" aria-labelledby="canvas-title">
          <div className="canvas-toolbar"><h2 id="canvas-title">画布 <span>/ PREVIEW</span></h2><div className="view-controls"><button disabled={!state.image} onClick={() => zoom(1 / 1.25)} aria-label="缩小预览">−</button><span>{Math.round(state.view.zoom * 100)}%</span><button disabled={!state.image} onClick={() => zoom(1.25)} aria-label="放大预览">＋</button><button disabled={!state.image} onClick={() => document.setView({ zoom: 1, pan: { x: 0, y: 0 } })}>适应画布</button></div></div>
          <div className="canvas-space" aria-busy={busy}>
            <span className="coordinate top-left" aria-hidden="true">＋</span><span className="coordinate bottom-right" aria-hidden="true">＋</span>
            {state.image ? <CanvasPreview document={document} /> : <div className="import-guide">
              <div className="artwork" aria-hidden="true"><div /><div /><div /></div>
              <span className="eyebrow">YOUR NEXT EXPERIMENT</span>
              <h1>给图像一点新想法。</h1>
              <p>从本机导入一张图片，开启视觉实验。</p>
              <button className="import-button" disabled={busy} onClick={() => fileInput.current?.click()}>＋ 导入图片</button>
              <span className="formats">PNG · JPG · WebP</span>
              <p className="availability">也可以将图片拖入工作台</p>
            </div>}
          </div>
          {busy && <p className="import-message" role="status">正在本地读取并处理图片…</p>}
          {error && <p className="import-message error" role="alert">{error}</p>}
          {resized && <p className="import-message" role="status">原图 {state.image!.originalWidth} × {state.image!.originalHeight} 超过最长边 4096px，已在本地缩小为 {state.image!.width} × {state.image!.height}。导出将基于缩小后的图片。</p>}
          <div className="canvas-footer"><span className="image-name">{state.image ? `${state.image.name} · ${state.image.width} × ${state.image.height}` : '尚未导入图片'}</span>{state.image && <button disabled={busy} onClick={() => fileInput.current?.click()}>替换图片</button>}<span>原图与处理均留在本机</span></div>
        </section>
        <aside className="panel parameters" aria-labelledby="parameters-title">
          <div className="panel-heading"><h2 id="parameters-title">参数</h2><span>↗</span></div>
          <div className="panel-empty"><span className="parameter-symbol" aria-hidden="true">☷</span><h3>每一层，都有可能</h3><p>添加并选择一个效果层，<br />在这里调节它的参数。</p></div>
          <div className="panel-foot">选择效果 · 调整参数</div>
        </aside>
      </main>
      <footer className="statusbar"><span><i /> 实验室就绪</span><span>LOCAL IMAGE LAB <b>v0.1</b></span></footer>
    </div>
  )
}

function App() {
  const [editorDocument] = useState(createEditorDocument)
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
