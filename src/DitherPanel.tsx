import { useState } from 'react'
import { patternKinds, type Dither, type DitherSections, type Pattern, type PatternKind } from './dither'
import { blendModes, type BlendMode, type EditorDocument, type EffectLayer } from './editor-document'
import { ParameterSection, ParameterSelect, ParameterToggle, type ParameterOption } from './EffectPanelControls'
import { NumericControl, type NumericControlOptions, type NumericDragListener, type NumericGestureActions } from './NumericControl'
import { PaletteEditor } from './PaletteEditor'
import { randomizeDither } from './randomize-dither'

const patternLabels: Record<PatternKind, string> = {
  bayer: 'Bayer', checkerboard: 'Checkerboard', lines: 'Lines', crosshatch: 'Crosshatch',
  cross: 'Cross', dots: 'Dots', wave: 'Wave', 'blue-noise': 'Blue Noise',
}
const modeLabels: Record<Dither['mode'], string> = { color: 'RGB', monochrome: '黑白', palette: '色板' }
const channelNames = { red: '红', green: '绿', blue: '蓝' } as const
type Channel = keyof typeof channelNames
const channels: Channel[] = ['red', 'green', 'blue']

const patternChoices: ParameterOption<PatternKind>[] = patternKinds.map((kind) => [kind, patternLabels[kind]])
const modeChoices: ParameterOption<Dither['mode']>[] = [['color', modeLabels.color], ['monochrome', modeLabels.monochrome], ['palette', modeLabels.palette]]
const matrixChoices: ParameterOption[] = [2, 4, 8, 16].map((size) => [String(size), `${size} × ${size}`])
const profileChoices = [['linear', 'Linear'], ['smooth', 'Smooth'], ['sharp', 'Sharp']] as const
const arrangementChoices = [['grid', 'Grid'], ['staggered', 'Staggered']] as const
const waveformChoices = [['sine', 'Sine'], ['triangle', 'Triangle'], ['sawtooth', 'Sawtooth'], ['square', 'Square']] as const

const percent = { min: 0, max: 100, unit: '%', fineStep: 0.1 }
const degree = { min: 0, max: 360, unit: '°', fineStep: 0.1, scrubStep: 3 }
const spacing = { label: '线距', min: 2, max: 32, integer: true }
const frequency = { label: '频率', min: 0.1, max: 10, step: 0.1, fineStep: 0.01, curve: 'log' } as const
const offset = { min: -512, max: 512, unit: 'px', fineStep: 0.1, curve: 'center', scrubStep: 6 } as const

type PatternNumber = Exclude<{ [Key in keyof Pattern]: Pattern[Key] extends number ? Key : never }[keyof Pattern], 'matrix'>
type PatternField = NumericControlOptions & { field: PatternNumber }
const scaleField: PatternField = { field: 'scale', label: '图案尺寸', min: 1, max: 64, unit: 'px', step: 0.5, fineStep: 0.1, curve: 'log' }
const rotationField: PatternField = { field: 'rotation', label: '旋转', ...degree }
const aspectField: PatternField = { field: 'aspect', label: '长宽比', min: 0.1, max: 10, unit: '×', step: 0.1, fineStep: 0.01, curve: 'log' }
const offsetFields: PatternField[] = [{ field: 'offsetX', label: 'X 偏移', ...offset }, { field: 'offsetY', label: 'Y 偏移', ...offset }]

const patternNumbers: Record<PatternKind, PatternField[]> = {
  bayer: [],
  checkerboard: [{ field: 'blockSize', label: '方格大小', min: 1, max: 8, integer: true }, { field: 'spread', label: '扩散', ...percent }],
  lines: [{ field: 'spacing', ...spacing }],
  crosshatch: [{ field: 'hatchSpacing', ...spacing }, { field: 'angle', label: '夹角', ...degree, max: 180 }, { field: 'balance', label: '平衡', ...percent }],
  cross: [{ field: 'armLength', label: '臂长', ...percent }, { field: 'thickness', label: '粗细', ...percent }, { field: 'roundness', label: '圆角', ...percent }],
  dots: [{ field: 'dotRoundness', label: '圆度', ...percent }, { field: 'clusterSize', label: '簇大小', min: 2, max: 16, integer: true }],
  wave: [{ field: 'amplitude', label: '波幅', ...percent, max: 200 }, { field: 'frequency', ...frequency }, { field: 'waveSpacing', ...spacing, label: '行距' }, { field: 'phase', label: '相位', ...degree }, { field: 'phaseShift', label: '行间相位', ...degree }],
  'blue-noise': [],
}

const distortionFields = [
  { field: 'jitter', label: '位置抖动', ...percent },
  { field: 'noise', label: '阈值噪声', ...percent },
  { field: 'distortion', label: '扭曲强度', ...percent },
  { field: 'frequency', ...frequency },
  { field: 'complexity', label: '复杂度', min: 1, max: 6, integer: true },
] as const

function PatternControls({ slot, pattern, gestures, onChange }: { slot: 'A' | 'B'; pattern: Pattern; gestures: NumericGestureActions; onChange: (patch: Partial<Pattern>) => void }) {
  const number = ({ field, ...options }: PatternField) => <NumericControl key={field} {...options} value={pattern[field]} onChange={(value) => onChange({ [field]: value })} gestures={gestures} />
  return <>
    <div className="dither-pattern-picker">
      <span className="dither-pattern-sample" data-kind={pattern.kind} aria-hidden="true" />
      <ParameterSelect label={`图案 ${slot} 类型`} value={pattern.kind} options={patternChoices} onChange={(kind) => onChange({ kind })} />
    </div>
    <div className="dither-field-pair">{number(scaleField)}{number(rotationField)}</div>
    {pattern.kind === 'bayer' && <ParameterSelect label="矩阵大小" value={String(pattern.matrix)} options={matrixChoices} onChange={(matrix) => onChange({ matrix: Number(matrix) as Pattern['matrix'] })} />}
    {pattern.kind === 'lines' && <ParameterSelect label="线宽曲线" value={pattern.profile} options={profileChoices} onChange={(profile) => onChange({ profile })} />}
    {pattern.kind === 'dots' && <ParameterSelect label="排列" value={pattern.arrangement} options={arrangementChoices} onChange={(arrangement) => onChange({ arrangement })} />}
    {pattern.kind === 'wave' && <ParameterSelect label="波形" value={pattern.waveform} options={waveformChoices} onChange={(waveform) => onChange({ waveform })} />}
    {patternNumbers[pattern.kind].length > 0 && <div className="dither-field-pair">{patternNumbers[pattern.kind].map(number)}</div>}
    <div className="dither-pattern-transform">
      <div className="dither-field-pair dither-aspect-invert">{number(aspectField)}<ParameterToggle label="反转" checked={pattern.invert} onChange={(invert) => onChange({ invert })} /></div>
      <div className="dither-field-pair">{offsetFields.map(number)}</div>
    </div>
  </>
}

function Channels({ channel, onChange }: { channel: Channel; onChange: (channel: Channel) => void }) {
  return <div className="dither-channels" role="group" aria-label="RGB 通道">
    {channels.map((key) => <button key={key} type="button" data-channel={key} aria-pressed={channel === key} onClick={() => onChange(key)}>
      <span aria-hidden="true" />{channelNames[key]}
    </button>)}
  </div>
}

export function DitherPanel({ document, layer, sections, blendLabels, onPick, onPreviewDrag }: {
  document: EditorDocument; layer: EffectLayer; sections: DitherSections; blendLabels: Record<BlendMode, string>; onPick: (index: number) => void; onPreviewDrag?: NumericDragListener
}) {
  const value = layer.parameters as Dither
  const [channel, setChannel] = useState<Channel>('red')
  const independent = value.mode === 'color' && !value.linked
  const toneKey = value.mode === 'monochrome' ? 'mono' : independent ? channel : 'rgb'
  const tone = value[toneKey]
  const isPalette = value.mode === 'palette'
  const edit = (patch: Partial<Dither>) => document.updateParameters(layer.id, patch)
  const group = { sections, onExpandedChange: document.setDitherSectionExpanded }
  const gestures = { beginGesture: document.beginGesture, endGesture: document.endGesture, previewDrag: onPreviewDrag }
  const channelControls = <Channels channel={channel} onChange={setChannel} />

  return <div className="dither-panel">
    <div className="dither-actions">
      <button type="button" className="dither-random" title="Randomize All" onClick={() => edit(randomizeDither(value))}><span aria-hidden="true">⚄</span>随机全部</button>
      <button type="button" className="dither-reset" aria-label="重置本层参数" title="重置本层参数" onClick={() => document.resetLayerParameters(layer.id)}><span aria-hidden="true">↺</span></button>
    </div>
    <div className="dither-sections">
      <ParameterSection {...group} section="patternA" title="图案 A" summary={patternLabels[value.a.kind]}>
        <PatternControls slot="A" pattern={value.a} gestures={gestures} onChange={(patch) => edit({ a: { ...value.a, ...patch } })} />
      </ParameterSection>
      <ParameterSection {...group} section="patternB" title="图案 B" summary={value.dual ? patternLabels[value.b.kind] : undefined} disabled={!value.dual}
        extra={<ParameterToggle label="启用图案 B" checked={value.dual} onChange={(dual) => edit({ dual })} compact />}>
        <div className="dither-mix">
          <NumericControl label="混合比例" {...percent} value={value.mix} onChange={(mix) => edit({ mix })} gestures={gestures} />
          <div className="dither-mix-ends" aria-hidden="true"><span>A</span><span>B</span></div>
        </div>
        <PatternControls slot="B" pattern={value.b} gestures={gestures} onChange={(patch) => edit({ b: { ...value.b, ...patch } })} />
      </ParameterSection>
      <ParameterSection {...group} section="color" title="颜色" summary={modeLabels[value.mode]}>
        <ParameterSelect label="色彩模式" value={value.mode} options={modeChoices} onChange={(mode) => edit({ mode })} />
        {value.mode === 'color' && <ParameterToggle label="RGB 联动" checked={value.linked} onChange={(linked) => edit({ linked })} />}
        {independent && channelControls}
        {isPalette ? <PaletteEditor value={value} onChange={edit} onPick={onPick} /> : <NumericControl label="色阶数量" min={2} max={32} integer value={tone.levels} onChange={(levels) => edit({ [toneKey]: { ...tone, levels } })} gestures={gestures} />}
      </ParameterSection>
      <ParameterSection {...group} section="adjustments" title="调整" summary={independent ? `${channelNames[channel]}通道` : undefined}>
        {independent && channelControls}
        <NumericControl label="强度" {...percent} max={200} value={isPalette ? value.paletteStrength : tone.strength} onChange={(strength) => edit(isPalette ? { paletteStrength: strength } : { [toneKey]: { ...tone, strength } })} gestures={gestures} />
        <NumericControl label="Gamma" min={0.1} max={4} step={0.1} fineStep={0.01} curve="log" value={value.gamma} onChange={(gamma) => edit({ gamma })} gestures={gestures} />
        <NumericControl label="阈值偏移" {...percent} min={-100} curve="center" value={isPalette ? value.paletteBias : tone.bias} onChange={(bias) => edit(isPalette ? { paletteBias: bias } : { [toneKey]: { ...tone, bias } })} gestures={gestures} />
      </ParameterSection>
      <ParameterSection {...group} section="distortion" title="扰动" summary={value.jitter || value.noise || value.distortion ? '已启用' : undefined}>
        {distortionFields.map(({ field, ...options }) => <NumericControl key={field} {...options} value={value[field]} onChange={(next) => edit({ [field]: next })} gestures={gestures} />)}
        <div className="dither-seed">
          <NumericControl label="种子" min={0} max={999999} integer curve="low" scrubStep={100} value={value.seed} onChange={(seed) => edit({ seed })} gestures={gestures} />
          <button type="button" aria-label="更换种子" title="更换种子" onClick={() => edit({ seed: (value.seed + 1 + Math.floor(Math.random() * 999999)) % 1000000 })}>⚄</button>
        </div>
      </ParameterSection>
      <ParameterSection {...group} section="composition" title="合成" summary={`${blendLabels[layer.blendMode]} · ${Math.round(layer.opacity * 100)}%`}>
        <ParameterSelect label="混合模式" options={blendModes.map((mode) => [mode, blendLabels[mode]])} value={layer.blendMode} onChange={(mode) => document.setLayerBlendMode(layer.id, mode)} />
        <NumericControl label="不透明度" {...percent} value={layer.opacity * 100} onChange={(opacity) => document.setLayerOpacity(layer.id, opacity / 100)} gestures={gestures} />
      </ParameterSection>
    </div>
  </div>
}
