import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { AsciiPanel, type AsciiColorSide } from './AsciiPanel'
import { DitherPanel } from './DitherPanel'
import type { NumericDragListener } from './NumericControl'
import { blendModes, type BlendMode, type EditorDocument, type EffectLayer, type EffectType, type ImageLayer, type ImageTransform, type Layer, type MeshPoint } from './editor-document'

const blendLabels: Record<BlendMode, string> = { normal: '正常', multiply: '正片叠底', screen: '滤色', overlay: '叠加', 'soft-light': '柔光', 'hard-light': '强光', 'color-dodge': '颜色减淡', difference: '差值' }
const effectLabels: Record<EffectType, string> = {
  noise: '噪点', halftone: '半调', 'color-map': '色彩映射', 'mesh-gradient': '网格渐变', 'pixel-stretch': '像素拉伸',
  'gaussian-blur': '高斯模糊', 'ordered-dither': '抖动', ascii: '字符画', 'rgb-channel-offset': 'RGB 通道偏移',
}
const effectSubtitle = (type: string) => type === 'ordered-dither' ? 'DITHER' : type.replaceAll('-', ' ').toUpperCase()
const imageLabel = (layer: ImageLayer) => layer.image?.name ?? '原始图片'
export type PalettePickSlot = 'dither' | AsciiColorSide

function MeshControls({ document, layer }: { document: EditorDocument; layer: EffectLayer }) {
  const [selected, setSelected] = useState(0)
  const points = layer.parameters.points as readonly MeshPoint[]
  const index = Math.min(selected, points.length - 1)
  const point = points[index]
  const update = (patch: Partial<MeshPoint>) => document.updateParameters(layer.id, { points: points.map((value, i) => i === index ? { ...value, ...patch } : value) })
  return <>
    <p>拖动画布编号点调整位置。坐标以图片左上角为原点。</p>
    <label>颜色点<select aria-label="颜色点" value={index} onChange={(event) => setSelected(Number(event.target.value))}>{points.map((_, i) => <option key={i} value={i}>颜色点 {i + 1}</option>)}</select></label>
    <div className="mesh-actions"><button disabled={points.length === 5} onClick={() => { document.updateParameters(layer.id, { points: [...points, { color: '#ffffff', x: 0.5, y: 0.5 }] }); setSelected(points.length) }}>添加颜色点</button><button disabled={points.length === 2} onClick={() => { document.updateParameters(layer.id, { points: points.filter((_, i) => i !== index) }); setSelected(Math.max(0, index - 1)) }}>删除颜色点</button></div>
    <label>点颜色 <span className="parameter-value">{point.color.toUpperCase()}</span><input aria-label="点颜色" type="color" value={point.color} onChange={(event) => update({ color: event.target.value })} /></label>
    {(['x', 'y'] as const).map((axis) => <label key={axis}>{axis.toUpperCase()} 位置 <span className="parameter-value">{Math.round(point[axis] * 100)}%</span><input aria-label={`${axis.toUpperCase()} 位置`} type="range" min="0" max="1" step="0.01" value={point[axis]} onChange={(event) => update({ [axis]: Number(event.target.value) })} /></label>)}
    <label>模糊度 <span className="parameter-value">{Math.round(Number(layer.parameters.blur) * 100)}%</span><input aria-label="模糊度" type="range" min="0" max="1" step="0.01" value={Number(layer.parameters.blur)} onChange={(event) => document.updateParameters(layer.id, { blur: Number(event.target.value) })} /></label>
  </>
}

function ImageThumbnail({ pixels }: Pick<ImageLayer, 'pixels'>) {
  const thumbnail = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = thumbnail.current
    const context = canvas?.getContext('2d')
    if (!canvas || !context) return
    context.clearRect(0, 0, canvas.width, canvas.height)
    if (!pixels) return
    const scale = Math.min(canvas.width / pixels.width, canvas.height / pixels.height)
    const width = pixels.width * scale, height = pixels.height * scale
    context.drawImage(pixels, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height)
  }, [pixels])
  return <canvas ref={thumbnail} className="layer-thumbnail" width={48} height={48} aria-hidden="true" />
}

export function LayerStack({ document, importing, onReimport }: { document: EditorDocument; importing: boolean; onReimport: (id: string) => void }) {
  const state = useSyncExternalStore(document.subscribe, document.getSnapshot)
  const [menuOpen, setMenuOpen] = useState(false)
  const [dragged, setDragged] = useState<string | null>(null)
  const layers = state.layers.slice().reverse()
  return <aside className="panel effects" aria-labelledby="effects-title">
    <div className="panel-heading"><h2 id="effects-title">图层</h2><span>{String(layers.length).padStart(2, '0')}</span></div>
    <button className="add-effect" disabled={!state.canvas} aria-expanded={menuOpen} aria-controls="effect-menu" onClick={() => setMenuOpen(!menuOpen)}>＋ 添加效果</button>
    {menuOpen && state.canvas && <div id="effect-menu" className="effect-menu">{(['noise', 'halftone', 'color-map', 'mesh-gradient', 'pixel-stretch', 'gaussian-blur', 'ordered-dither', 'ascii', 'rgb-channel-offset'] as const).map((type) => <button key={type} onClick={() => { document.addEffect(type); setMenuOpen(false) }}>{effectLabels[type]} <span>{effectSubtitle(type)}</span></button>)}</div>}
    {layers.length ? <ol className="layer-list" aria-label="图层从前到后">
      {layers.map((layer, index) => {
        const name = layer.kind === 'image' ? imageLabel(layer) : effectLabels[layer.type]
        const actionName = layer.kind === 'image' ? name : `${name}层 ${index + 1}`
        const stackIndex = layers.length - 1 - index
        return <li key={layer.id} className={`layer-row ${state.selectedLayerId === layer.id ? 'selected' : ''} ${!layer.visible ? 'hidden-layer' : ''}`}
          draggable onDragStart={(event) => { setDragged(layer.id); event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', layer.id) }}
          onDragEnd={() => setDragged(null)} onDragOver={(event) => { if (dragged) { event.preventDefault(); event.dataTransfer.dropEffect = document.canMoveLayer(dragged, stackIndex) ? 'move' : 'none' } }}
          onDrop={(event) => { if (dragged) { event.preventDefault(); event.stopPropagation(); if (document.canMoveLayer(dragged, stackIndex)) document.moveLayer(dragged, stackIndex); setDragged(null) } }}>
          <button className="layer-select" aria-pressed={state.selectedLayerId === layer.id} title={name} onClick={() => document.selectLayer(layer.id)}>
            {layer.kind === 'image' ? <ImageThumbnail pixels={layer.pixels} /> : <span aria-hidden="true">⠿</span>}
            <span className="layer-name">{name}{layer.kind === 'effect' && <small>{String(index + 1).padStart(2, '0')}</small>}</span>
          </button>
          <div className="layer-actions">
            <button aria-label={`${layer.visible ? '隐藏' : '显示'}${actionName}`} aria-pressed={layer.visible} onClick={() => document.setLayerVisible(layer.id, !layer.visible)}>{layer.visible ? '◉' : '○'}</button>
            <button aria-label={`上移${actionName}`} disabled={!document.canMoveLayer(layer.id, stackIndex + 1)} onClick={() => document.moveLayer(layer.id, stackIndex + 1)}>↑</button>
            <button aria-label={`下移${actionName}`} disabled={!document.canMoveLayer(layer.id, stackIndex - 1)} onClick={() => document.moveLayer(layer.id, stackIndex - 1)}>↓</button>
            <button aria-label={`删除${actionName}`} onClick={() => document.removeLayer(layer.id)}>×</button>
          </div>
          {layer.kind === 'image' && !layer.pixels && <div className="layer-recovery">
            <span>缺失素材</span>
            <button disabled={importing} aria-label={`重新导入${name}（图层 ${index + 1}）`} onClick={() => onReimport(layer.id)}>重新导入</button>
          </div>}
        </li>
      })}
    </ol> : <div className="panel-empty"><span className="layer-symbol" aria-hidden="true">▱</span><h3>{state.canvas ? '添加图层' : '从一张图片开始'}</h3><p>添加效果，探索新的纹理与配色。</p></div>}
    <div className="panel-foot">从底到顶合成 · 拖动调整顺序</div>
  </aside>
}

function CompositionControls({ document, layer }: { document: EditorDocument; layer: Layer }) {
  return <div className="composition-controls">
    <label>不透明度 <span className="parameter-value">{Math.round(layer.opacity * 100)}%</span><input aria-label="不透明度" type="range" min="0" max="1" step="0.01" value={layer.opacity} onChange={(event) => document.setLayerOpacity(layer.id, Number(event.target.value))} /></label>
    <label>混合模式<select aria-label="混合模式" value={layer.blendMode} onChange={(event) => document.setLayerBlendMode(layer.id, event.target.value as BlendMode)}>{blendModes.map((mode) => <option key={mode} value={mode}>{blendLabels[mode]}</option>)}</select></label>
  </div>
}

function ImageTransformControls({ document, layer }: { document: EditorDocument; layer: ImageLayer }) {
  const [draft, setDraft] = useState<{ field: keyof ImageTransform; value: string } | null>(null)
  const commit = (field: keyof ImageTransform, value: number) => {
    setDraft(null)
    if (Number.isFinite(value) && (field !== 'scale' || value > 0)) {
      document.updateImageTransform(layer.id, { [field]: value })
    }
  }
  return <div className="image-transform">
    {([['x', 'X 位置', 'px'], ['y', 'Y 位置', 'px'], ['scale', '等比缩放', '×']] as const).map(([field, label, unit]) =>
      <label key={field}>{label}<span className="parameter-value" aria-hidden="true">{unit}</span>
        <input aria-label={label} type="number" step="any" value={draft?.field === field ? draft.value : layer.transform[field]}
          onChange={(event) => setDraft({ field, value: event.target.value })}
          onBlur={(event) => commit(field, event.currentTarget.valueAsNumber)}
          onKeyDown={(event) => { if (event.key === 'Enter') commit(field, event.currentTarget.valueAsNumber) }} />
      </label>
    )}
  </div>
}

export function LayerParameters({ document, onPalettePick, onParameterPreviewDrag }: {
  document: EditorDocument; onPalettePick?: (layerId: string, slot: PalettePickSlot, index: number) => void; onParameterPreviewDrag?: NumericDragListener
}) {
  const state = useSyncExternalStore(document.subscribe, document.getSnapshot)
  const layer = state.layers.find((candidate) => candidate.id === state.selectedLayerId)
  return <aside className="panel parameters" aria-labelledby="parameters-title">
    <div className="panel-heading"><h2 id="parameters-title">参数</h2><span>{layer?.kind === 'image' ? 'IMAGE' : layer ? effectSubtitle(layer.type) : '↗'}</span></div>
    {layer?.kind === 'effect' && layer.type === 'ordered-dither' ? <DitherPanel key={layer.id}
      document={document} layer={layer} sections={state.ditherSections} blendLabels={blendLabels} onPreviewDrag={onParameterPreviewDrag}
      onPick={(index) => onPalettePick?.(layer.id, 'dither', index)} /> : layer?.kind === 'effect' && layer.type === 'ascii' ? <AsciiPanel key={layer.id}
      document={document} layer={layer} sections={state.asciiSections} blendLabels={blendLabels} onPreviewDrag={onParameterPreviewDrag}
      onPick={(side, index) => onPalettePick?.(layer.id, side, index)} /> : layer ? <div className="parameter-controls" key={layer.id}>
      <div className="parameter-heading">
        <h3 className={layer.kind === 'image' ? 'image-name' : undefined}>{layer.kind === 'image' ? imageLabel(layer) : effectLabels[layer.type]}</h3>
        <button className="reset-parameters" aria-label="重置本层参数" title="重置本层参数" onClick={() => document.resetLayerParameters(layer.id)}><span aria-hidden="true">↺</span></button>
      </div>
      {layer.kind === 'image' ? <>
        {layer.image && <p>{layer.image.width} × {layer.image.height} px</p>}
        <ImageTransformControls document={document} layer={layer} />
      </> : layer.type === 'gaussian-blur' ? <>
        <p>柔化图片和前序效果。半径以原图像素计，0 表示不模糊。</p>
        <label>模糊半径 <span className="parameter-value">{Number(layer.parameters.radius)} px</span><input aria-label="模糊半径" type="range" min="0" max="64" step="0.5" value={Number(layer.parameters.radius)} onChange={(event) => document.updateParameters(layer.id, { radius: Number(event.target.value) })} /></label>
      </> : layer.type === 'rgb-channel-offset' ? <>
        <p>红通道沿指定方向移动，蓝通道反向，绿通道保持原位。0° 向右，90° 向下，距离以图像像素计。</p>
        <label>偏移方向 <span className="parameter-value">{Number(layer.parameters.direction)}°</span><input aria-label="偏移方向" type="range" min="0" max="360" step="1" value={Number(layer.parameters.direction)} onChange={(event) => document.updateParameters(layer.id, { direction: Number(event.target.value) })} /></label>
        <label>偏移距离 <span className="parameter-value">{Number(layer.parameters.distance)} px</span><input aria-label="偏移距离" type="range" min="0" max="128" step="1" value={Number(layer.parameters.distance)} onChange={(event) => document.updateParameters(layer.id, { distance: Number(event.target.value) })} /></label>
      </> : layer.type === 'pixel-stretch' ? <>
        <p>将随机条带中的像素延展，制造数字位移感。</p>
        <label>方向<select aria-label="方向" value={String(layer.parameters.direction)} onChange={(event) => document.updateParameters(layer.id, { direction: event.target.value })}><option value="horizontal">水平</option><option value="vertical">垂直</option></select></label>
        <label>距离 <span className="parameter-value">{Number(layer.parameters.distance)} px</span><input aria-label="距离" type="range" min="0" max="4096" step="1" value={Number(layer.parameters.distance)} onChange={(event) => document.updateParameters(layer.id, { distance: Number(event.target.value) })} /></label>
        <label>密度 <span className="parameter-value">{Math.round(Number(layer.parameters.density) * 100)}%</span><input aria-label="密度" type="range" min="0" max="1" step="0.01" value={Number(layer.parameters.density)} onChange={(event) => document.updateParameters(layer.id, { density: Number(event.target.value) })} /></label>
        <label>随机种子<input type="number" min="0" max="999999" step="1" value={Number(layer.parameters.seed)} onChange={(event) => { if (event.target.value !== '' && event.target.validity.valid) document.updateParameters(layer.id, { seed: Number(event.target.value) }) }} /></label>
      </> : layer.type === 'mesh-gradient' ? <MeshControls document={document} layer={layer} /> : layer.type === 'color-map' ? <>
        <p>以阴影、中间调与高光重新定义配色。</p>
        {([['shadows', '阴影色'], ['midtones', '中间色'], ['highlights', '高光色']] as const).map(([key, label]) => <label key={key}>{label}<span className="parameter-value">{String(layer.parameters[key]).toUpperCase()}</span><input aria-label={label} type="color" value={String(layer.parameters[key])} onChange={(event) => document.updateParameters(layer.id, { [key]: event.target.value })} /></label>)}
        <label>映射强度 <span className="parameter-value">{Math.round(Number(layer.parameters.intensity) * 100)}%</span><input aria-label="映射强度" type="range" min="0" max="1" step="0.01" value={Number(layer.parameters.intensity)} onChange={(event) => document.updateParameters(layer.id, { intensity: Number(event.target.value) })} /></label>
      </> : layer.type === 'halftone' ? <>
        <p>以明暗控制网点，创建印刷质感。</p>
        <label>点尺寸 <span className="parameter-value">{Number(layer.parameters.size)} px</span><input aria-label="点尺寸" type="range" min="2" max="64" step="1" value={Number(layer.parameters.size)} onChange={(event) => document.updateParameters(layer.id, { size: Number(event.target.value) })} /></label>
        <label>形状<select aria-label="形状" value={String(layer.parameters.shape)} onChange={(event) => document.updateParameters(layer.id, { shape: event.target.value })}><option value="circle">圆形</option><option value="square">方形</option><option value="diamond">菱形</option></select></label>
        <label>角度 <span className="parameter-value">{Number(layer.parameters.angle)}°</span><input aria-label="角度" type="range" min="0" max="180" step="1" value={Number(layer.parameters.angle)} onChange={(event) => document.updateParameters(layer.id, { angle: Number(event.target.value) })} /></label>
        <label>对比度 <span className="parameter-value">{Number(layer.parameters.contrast).toFixed(2)}</span><input aria-label="对比度" type="range" min="0" max="3" step="0.01" value={Number(layer.parameters.contrast)} onChange={(event) => document.updateParameters(layer.id, { contrast: Number(event.target.value) })} /></label>
      </> : <>
      <p>为图像叠加可重复的颗粒纹理。</p>
      <label>强度 <span className="parameter-value">{Math.round(Number(layer.parameters.intensity) * 100)}%</span><input aria-label="强度" type="range" min="0" max="1" step="0.01" value={Number(layer.parameters.intensity)} onChange={(event) => document.updateParameters(layer.id, { intensity: Number(event.target.value) })} /></label>
      <label>尺寸 <span className="parameter-value">{Number(layer.parameters.size)} px</span><input aria-label="尺寸" type="range" min="1" max="32" step="1" value={Number(layer.parameters.size)} onChange={(event) => document.updateParameters(layer.id, { size: Number(event.target.value) })} /></label>
      <label className="checkbox-control"><input type="checkbox" checked={Boolean(layer.parameters.colored)} onChange={(event) => document.updateParameters(layer.id, { colored: event.target.checked })} />彩色噪点</label>
      <label>随机种子<input type="number" min="0" max="999999" step="1" value={Number(layer.parameters.seed)} onChange={(event) => { if (event.target.value !== '' && event.target.validity.valid) document.updateParameters(layer.id, { seed: Number(event.target.value) }) }} /></label>
      </>}
      <CompositionControls document={document} layer={layer} />
    </div> : <div className="panel-empty"><span className="parameter-symbol" aria-hidden="true">☷</span><h3>每一层，都有可能</h3><p>选择一个图层，在这里调节它的参数。</p></div>}
    <div className="panel-foot">选择图层 · 调整参数</div>
  </aside>
}
