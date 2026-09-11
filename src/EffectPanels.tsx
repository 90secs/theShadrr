import { useState, useSyncExternalStore } from 'react'
import { blendModes, type BlendMode, type EditorDocument } from './editor-document'

const blendLabels: Record<BlendMode, string> = { normal: '正常', multiply: '正片叠底', screen: '滤色', overlay: '叠加', 'soft-light': '柔光', 'hard-light': '强光', 'color-dodge': '颜色减淡', difference: '差值' }

export function EffectChain({ document }: { document: EditorDocument }) {
  const state = useSyncExternalStore(document.subscribe, document.getSnapshot)
  const [menuOpen, setMenuOpen] = useState(false)
  const [dragged, setDragged] = useState<string | null>(null)
  return <aside className="panel effects" aria-labelledby="effects-title">
    <div className="panel-heading"><h2 id="effects-title">效果链</h2><span>{String(state.layers.length).padStart(2, '0')}</span></div>
    <button className="add-effect" disabled={!state.image} aria-expanded={menuOpen} aria-controls="effect-menu" onClick={() => setMenuOpen(!menuOpen)}>＋ 添加效果</button>
    {menuOpen && <div id="effect-menu" className="effect-menu"><button onClick={() => { document.addEffect('noise'); setMenuOpen(false) }}>噪点 <span>NOISE</span></button></div>}
    {state.layers.length ? <ol className="layer-list" aria-label="效果按从上到下顺序处理">
      {state.layers.map((layer, index) => <li key={layer.id} className={`layer-row ${state.selectedLayerId === layer.id ? 'selected' : ''} ${!layer.visible ? 'hidden-layer' : ''}`}
        draggable onDragStart={(event) => { setDragged(layer.id); event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', layer.id) }}
        onDragEnd={() => setDragged(null)} onDragOver={(event) => { if (dragged) { event.preventDefault(); event.stopPropagation(); event.dataTransfer.dropEffect = 'move' } }}
        onDrop={(event) => { if (dragged) { event.preventDefault(); event.stopPropagation(); document.moveLayer(dragged, index); setDragged(null) } }}>
        <button className="layer-select" aria-pressed={state.selectedLayerId === layer.id} onClick={() => document.selectLayer(layer.id)}><span aria-hidden="true">⠿</span><span>噪点 <small>{String(index + 1).padStart(2, '0')}</small></span></button>
        <div className="layer-actions">
          <button aria-label={`${layer.visible ? '隐藏' : '显示'}噪点层 ${index + 1}`} aria-pressed={layer.visible} onClick={() => document.setLayerVisible(layer.id, !layer.visible)}>{layer.visible ? '◉' : '○'}</button>
          <button aria-label={`上移噪点层 ${index + 1}`} disabled={index === 0} onClick={() => document.moveLayer(layer.id, index - 1)}>↑</button>
          <button aria-label={`下移噪点层 ${index + 1}`} disabled={index === state.layers.length - 1} onClick={() => document.moveLayer(layer.id, index + 1)}>↓</button>
          <button aria-label={`删除噪点层 ${index + 1}`} onClick={() => document.removeLayer(layer.id)}>×</button>
        </div>
      </li>)}
    </ol> : <div className="panel-empty"><span className="layer-symbol" aria-hidden="true">▱</span><h3>{state.image ? '为图片添加第一层效果' : '从一张图片开始'}</h3><p>添加噪点，探索新的纹理。<br />每一层都可以独立调节。</p></div>}
    <div className="panel-foot">从上到下处理 · 拖动调整顺序</div>
  </aside>
}

export function EffectParameters({ document }: { document: EditorDocument }) {
  const state = useSyncExternalStore(document.subscribe, document.getSnapshot)
  const layer = state.layers.find((candidate) => candidate.id === state.selectedLayerId)
  return <aside className="panel parameters" aria-labelledby="parameters-title">
    <div className="panel-heading"><h2 id="parameters-title">参数</h2><span>{layer ? 'NOISE' : '↗'}</span></div>
    {layer ? <div className="parameter-controls" key={layer.id}>
      <h3>噪点</h3><p>为图像叠加可重复的颗粒纹理。</p>
      <label>强度 <span className="parameter-value">{Math.round(Number(layer.parameters.intensity) * 100)}%</span><input aria-label="强度" type="range" min="0" max="1" step="0.01" value={Number(layer.parameters.intensity)} onChange={(event) => document.updateParameters(layer.id, { intensity: Number(event.target.value) })} /></label>
      <label>尺寸 <span className="parameter-value">{Number(layer.parameters.size)} px</span><input aria-label="尺寸" type="range" min="1" max="32" step="1" value={Number(layer.parameters.size)} onChange={(event) => document.updateParameters(layer.id, { size: Number(event.target.value) })} /></label>
      <label className="checkbox-control"><input type="checkbox" checked={Boolean(layer.parameters.colored)} onChange={(event) => document.updateParameters(layer.id, { colored: event.target.checked })} />彩色噪点</label>
      <label>随机种子<input type="number" min="0" max="999999" step="1" value={Number(layer.parameters.seed)} onChange={(event) => { if (event.target.value !== '' && event.target.validity.valid) document.updateParameters(layer.id, { seed: Number(event.target.value) }) }} /></label>
      <button onClick={() => document.resetLayerParameters(layer.id)}>重置本层参数</button>
      <div className="composition-controls">
        <label>不透明度 <span className="parameter-value">{Math.round(layer.opacity * 100)}%</span><input aria-label="不透明度" type="range" min="0" max="1" step="0.01" value={layer.opacity} onChange={(event) => document.setLayerOpacity(layer.id, Number(event.target.value))} /></label>
        <label>混合模式<select aria-label="混合模式" value={layer.blendMode} onChange={(event) => document.setLayerBlendMode(layer.id, event.target.value as BlendMode)}>{blendModes.map((mode) => <option key={mode} value={mode}>{blendLabels[mode]}</option>)}</select></label>
      </div>
    </div> : <div className="panel-empty"><span className="parameter-symbol" aria-hidden="true">☷</span><h3>每一层，都有可能</h3><p>添加并选择一个效果层，<br />在这里调节它的参数。</p></div>}
    <div className="panel-foot">选择效果 · 调整参数</div>
  </aside>
}
