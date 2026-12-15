import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { version } from '../package.json'
import type { Ascii } from './ascii'
import type { AsciiColorSide } from './AsciiPanel'
import { createEditorDocument, imageExportAvailability, isImageLayer, maxImageDimension, type EditorDocument, type EditorDocumentState } from './editor-document'
import { loadLocalImage } from './local-image'
import { CanvasPreview, type PreviewStatus } from './CanvasPreview'
import { LayerStack, LayerParameters, type PalettePickSlot } from './EffectPanels'
import { ExportControls } from './ExportControls'
import type { RenderedFrameLookup } from './effect-renderer'
import type { NumericDragListener } from './NumericControl'
import { paletteColors, replacePaletteColor } from './palettes'
import type { Dither } from './dither'
import './App.css'

const localImageAccept = 'image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp'
const importErrorMessage = (cause: unknown) => cause instanceof Error ? cause.message : '图片导入失败，请重试。'

type PalettePick = { layerId: string; index: number } & (
  { slot: 'dither'; parameters: Dither } | { slot: AsciiColorSide; parameters: Ascii }
)

function selectedEffect(state: EditorDocumentState) {
  const selected = state.layers.find(({ id }) => id === state.selectedLayerId)
  return selected?.kind === 'effect' ? selected : undefined
}

function isCurrentPick(state: EditorDocumentState, pick: PalettePick) {
  const layer = selectedEffect(state)
  return state.canvas !== null && layer?.id === pick.layerId && layer.parameters === pick.parameters
}

function pickPalette(pick: PalettePick) {
  return pick.slot === 'dither' ? pick.parameters : pick.parameters[pick.slot]
}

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
  const restoreInput = useRef<HTMLInputElement>(null)
  const restoreTarget = useRef<string | null>(null)
  const renderedFrame = useRef<RenderedFrameLookup | null>(null)
  const onFrameLookupChange = useCallback((lookup: RenderedFrameLookup | null) => { renderedFrame.current = lookup }, [])
  const findRenderedFrame: RenderedFrameLookup = (snapshot) => renderedFrame.current?.(snapshot) ?? null
  const previewDrag = useRef<NumericDragListener | null>(null)
  const onPreviewDragChange = useCallback((listener: NumericDragListener | null) => { previewDrag.current = listener }, [])
  const onParameterPreviewDrag = useCallback<NumericDragListener>((phase) => previewDrag.current?.(phase), [])
  const importQueue = useRef<Promise<void> | null>(null)
  const importSession = useRef(0)
  const [busy, setBusy] = useState(false)
  const [previewStatus, setPreviewStatus] = useState<PreviewStatus>('ready')
  const [importErrors, setImportErrors] = useState<string[]>([])
  const [palettePick, setPalettePick] = useState<PalettePick | null>(null)
  useEffect(() => () => { importSession.current += 1 }, [])
  useEffect(() => {
    if (!palettePick) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        event.preventDefault()
        setPalettePick(null)
      }
    }
    const unsubscribe = document.subscribe(() => {
      if (!isCurrentPick(document.getSnapshot(), palettePick)) setPalettePick(null)
    })
    window.addEventListener('keydown', onKeyDown)
    return () => { unsubscribe(); window.removeEventListener('keydown', onKeyDown) }
  }, [document, palettePick])
  const activePick = palettePick && isCurrentPick(state, palettePick) ? palettePick : null
  const startPalettePick = (layerId: string, slot: PalettePickSlot, index: number) => {
    const snapshot = document.getSnapshot()
    const layer = selectedEffect(snapshot)
    if (busy || !snapshot.canvas || layer?.id !== layerId) return
    let pick: PalettePick
    if (slot === 'dither' && layer.type === 'ordered-dither') {
      pick = { layerId, index, slot, parameters: layer.parameters as Dither }
    } else if (slot !== 'dither' && layer.type === 'ascii') {
      pick = { layerId, index, slot, parameters: layer.parameters as Ascii }
    } else return
    const selection = pickPalette(pick)
    if (selection.mode === 'palette' && paletteColors(selection)[index] !== undefined) setPalettePick(pick)
  }
  const finishPalettePick = (color: string) => {
    if (!activePick || !isCurrentPick(document.getSnapshot(), activePick)) return
    setPalettePick(null)
    const palette = pickPalette(activePick)
    const change = replacePaletteColor(palette, activePick.index, color)
    if (!change) return
    const { layerId, slot } = activePick
    document.updateParameters(layerId, slot === 'dither' ? change : { [slot]: { ...activePick.parameters[slot], ...change } })
  }
  const enqueueImport = (load: (active: () => boolean) => Promise<string[]>) => {
    const session = importSession.current
    const active = () => session === importSession.current
    if (!importQueue.current) setImportErrors([])
    setPalettePick(null)
    setBusy(true)
    const pending = (importQueue.current ?? Promise.resolve()).then(async () => {
      if (!active()) return
      const failures = await load(active)
      if (active() && failures.length) setImportErrors((previous) => [...previous, ...failures])
    }).catch((cause: unknown) => {
      if (active()) setImportErrors((previous) => [...previous, importErrorMessage(cause)])
    })
    importQueue.current = pending
    void pending.then(() => {
      if (!active() || importQueue.current !== pending) return
      importQueue.current = null
      setBusy(false)
    })
  }
  const importFiles = (files: FileList | null) => {
    // File inputs clear their FileList and drops only expose it during the event.
    const batch = Array.from(files ?? [])
    if (batch.length === 0) return
    enqueueImport(async (active) => {
      const images: Awaited<ReturnType<typeof loadLocalImage>>[] = []
      const failures: string[] = []
      for (const file of batch) {
        try {
          images.push(await loadLocalImage(file))
        } catch (cause) {
          failures.push(`${file.name}：${importErrorMessage(cause)}`)
        }
        if (!active()) return []
      }
      document.importImages(images)
      return failures
    })
  }
  const restoreFile = (id: string, file: File) => {
    enqueueImport(async (active) => {
      try {
        const image = await loadLocalImage(file)
        if (active() && !document.reimportImage(id, image)) {
          return [`${file.name}：目标图层已删除或无需补图。`]
        }
        return []
      } catch (cause) {
        return [`${file.name}：${importErrorMessage(cause)}`]
      }
    })
  }
  const zoom = (factor: number) => document.setView({ ...state.view, zoom: Math.max(0.1, Math.min(8, state.view.zoom * factor)) })
  const { canvas } = state
  const images = state.layers.filter(isImageLayer)
  const image = images.find((layer) => layer.image)?.image
  const resizedImages = images.flatMap(({ image, pixels }) =>
    image && pixels && (image.width !== image.originalWidth || image.height !== image.originalHeight) ? [image] : [])
  const dimensions = canvas && `${canvas.width} × ${canvas.height}`
  const legacyOriginal = !canvas && images.length > 0
  const availability = imageExportAvailability(state)
  const exportNoticeId = availability.missingImages ? 'missing-image-export' : undefined
  return (
    <div className="workspace"
      onDragOver={(event) => { if (event.dataTransfer.types.includes('Files')) { event.preventDefault(); event.dataTransfer.dropEffect = 'copy' } }}
      onDrop={(event) => { if (event.dataTransfer.files.length) { event.preventDefault(); importFiles(event.dataTransfer.files) } }}>
      <input ref={fileInput} type="file" hidden multiple accept={localImageAccept} aria-label="选择本地图片" onChange={(event) => { importFiles(event.target.files); event.target.value = '' }} />
      {images.some((layer) => !layer.pixels) && <input ref={restoreInput} type="file" hidden accept={localImageAccept} aria-label="选择补回的本地图片" onChange={(event) => {
        const id = restoreTarget.current
        const file = event.currentTarget.files?.[0]
        restoreTarget.current = null
        event.currentTarget.value = ''
        if (id && file) restoreFile(id, file)
      }} />}
      <header className="topbar">
        <a className="wordmark" href={import.meta.env.BASE_URL}>theShadrr<span>®</span></a>
        <span className="project-name">未命名实验 <span>/ 001</span></span>
        <span className="local-badge"><i />本地工作台</span>
        <button disabled={busy || (!canvas && !state.layers.length)}
          onClick={() => { document.newCanvas(); setImportErrors([]) }}>新建画布</button>
        <div className="history-controls" role="group" aria-label="编辑历史">
          <button disabled={!state.canUndo || busy} onClick={() => document.undo()}>↶ 撤销</button>
          <button disabled={!state.canRedo || busy} onClick={() => document.redo()}>↷ 重做</button>
        </div>
        <ExportControls key={canvas ? 'canvas' : 'empty'} document={document} findRenderedFrame={findRenderedFrame} importing={busy} canExport={availability.source !== null} noticeId={exportNoticeId} />
      </header>
      <main className="editor" aria-label="图像效果工作台">
        <LayerStack key={canvas ? 'canvas' : 'empty'} document={document} importing={busy} onReimport={(id) => {
          restoreTarget.current = id
          restoreInput.current?.click()
        }} />
        <section className="canvas-panel" aria-labelledby="canvas-title">
          <div className="canvas-toolbar"><h2 id="canvas-title">画布 <span>/ PREVIEW</span></h2><div className="view-controls"><button disabled={!canvas} onClick={() => zoom(1 / 1.25)} aria-label="缩小预览">−</button><span>{Math.round(state.view.zoom * 100)}%</span><button disabled={!canvas} onClick={() => zoom(1.25)} aria-label="放大预览">＋</button><button disabled={!canvas} onClick={() => document.resetView()}>适应画布</button></div></div>
          <div className="canvas-space" aria-busy={busy || previewStatus === 'processing'}>
            <span className="coordinate top-left" aria-hidden="true">＋</span><span className="coordinate bottom-right" aria-hidden="true">＋</span>
            {canvas ? <CanvasPreview document={document} onFrameLookupChange={onFrameLookupChange} onPreviewDragChange={onPreviewDragChange} importing={busy} onStatusChange={setPreviewStatus} pickLayerId={activePick?.layerId} pickEffectLabel={activePick?.slot === 'dither' ? '抖动' : '字符画'} onPickColor={finishPalettePick} /> : <div className="import-guide">
              <div className="artwork" aria-hidden="true"><div /><div /><div /></div>
              <span className="eyebrow">YOUR NEXT EXPERIMENT</span>
              <h1>{legacyOriginal ? '编辑设置已恢复。' : '给图像一点新想法。'}</h1>
              <p>{legacyOriginal ? '请在原始图片图层重新导入本地图片。' : '从本机导入图片，开启视觉实验。'}</p>
              <button className="import-button" disabled={busy} onClick={() => fileInput.current?.click()}>＋ 导入图片</button>
              <span className="formats">PNG · JPG · WebP</span>
              <p className="availability">也可以将图片拖入工作台</p>
            </div>}
          </div>
          {activePick && <div className="import-message palette-pick-note"><span role="status">{activePick.slot === 'dither' ? '点击可见像素，从抖动输入取色' : `点击可见像素，从字符画输入为${activePick.slot === 'foreground' ? '前景' : '背景'}取色`}</span><button type="button" onClick={() => setPalettePick(null)}>取消 <kbd>Esc</kbd></button></div>}
          {busy && <p className="import-message" role="status">正在本地读取并处理图片…</p>}
          {importErrors.length > 0 && <p className="import-message error scrollable" role="alert" tabIndex={0}>{importErrors.join('\n')}</p>}
          {availability.missingImages && <p className="import-message" id={exportNoticeId} role="status">{availability.reason}</p>}
          {resizedImages.length > 0 && <p className="import-message scrollable" role="status" tabIndex={0}>{resizedImages.map((image) => `${image.name} 的原图 ${image.originalWidth} × ${image.originalHeight} 超过最长边 ${maxImageDimension}px，已在本地缩小为 ${image.width} × ${image.height}。`).join('\n')}{images.length === 1 && image && canvas?.width === image.width && canvas.height === image.height && '导出将基于缩小后的图片。'}</p>}
          <div className="canvas-footer"><span className="image-name">{image ? `${image.name} · ${dimensions}` : dimensions ?? '尚未导入图片'}</span>{canvas && <button disabled={busy} onClick={() => fileInput.current?.click()}>＋ 导入图片</button>}<span>原图与处理均留在本机</span></div>
        </section>
        <LayerParameters document={document} onPalettePick={startPalettePick} onParameterPreviewDrag={onParameterPreviewDrag} />
      </main>
      <footer className="statusbar"><span role="status"><i /> {busy ? '正在本地读取并处理图片…' : previewStatus === 'processing' ? '正在本地处理效果链…' : previewStatus === 'fast' ? '快速预览' : previewStatus === 'error' ? '预览处理失败，请查看提示' : '实验室就绪'}</span><span>LOCAL IMAGE LAB <b>v{version}</b></span></footer>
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
