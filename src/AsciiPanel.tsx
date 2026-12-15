import { useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState } from 'react'
import { asciiCharacterSetIds, asciiCharacterSetLength, type Ascii, type AsciiColor, type AsciiSections } from './ascii'
import { AsciiGlyphPreview } from './AsciiGlyphPreview'
import { blendModes, type BlendMode, type EditorDocument, type EffectLayer } from './editor-document'
import { ParameterSection, ParameterSelect, ParameterToggle, type ParameterOption } from './EffectPanelControls'
import { NumericControl, type NumericControlOptions, type NumericDragListener } from './NumericControl'
import { PaletteEditor } from './PaletteEditor'
import { normalizeHexColor } from './palettes'
import './AsciiPanel.css'

export type AsciiColorSide = 'foreground' | 'background'

const characterSetLabels = {
  classic: 'Classic', extended: 'Extended', binary: 'Binary', numeric: 'Numeric',
  symbols: 'Symbols', minimal: 'Minimal', blocks: 'Blocks',
} satisfies Record<Ascii['characterSet'], string>
const characterSetChoices: ParameterOption<Ascii['characterSet']>[] = asciiCharacterSetIds.map((id) => [id, characterSetLabels[id]])
const modeChoices = [['density', 'Density'], ['sequence', 'Sequence'], ['random', 'Random'], ['repeat', 'Repeat']] as const
const styleChoices = [['pixel', 'Pixel'], ['smooth', 'Smooth']] as const
const samplingChoices = [['center', 'Center'], ['average', 'Average'], ['min', 'Min'], ['max', 'Max']] as const
const colorModeChoices = [['solid', 'Solid'], ['original', 'Original'], ['palette', 'Palette'], ['transparent', 'Transparent']] as const

const percent = { min: 0, max: 100, unit: '%', fineStep: 0.1 }
const degree = { min: 0, max: 360, unit: '°', fineStep: 0.1, scrubStep: 3 }
const offset = { min: -512, max: 512, unit: 'px', fineStep: 0.1, curve: 'center', scrubStep: 6 } as const
const gridFields = {
  size: { label: '尺寸', min: 4, max: 128, unit: 'px', fineStep: 0.1, curve: 'log' },
  aspect: { label: '长宽比', min: 0.1, max: 4, unit: '×', step: 0.1, fineStep: 0.01, curve: 'log' },
  characterScale: { label: '字符缩放', ...percent, min: 10, max: 200 },
  rotation: { label: '网格旋转', ...degree },
  characterRotation: { label: '字符旋转', ...degree },
  offsetX: { label: 'X 偏移', ...offset },
  offsetY: { label: 'Y 偏移', ...offset },
} satisfies Record<string, NumericControlOptions>

function AsciiChoices<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: readonly ParameterOption<T>[]; onChange: (value: T) => void
}) {
  const name = useId()
  return <fieldset className="ascii-choices">
    <legend>{label}</legend>
    <div className="ascii-choice-row">
      {options.map(([option, text]) => <label key={option}>
        <input type="radio" name={name} value={option} checked={value === option} onChange={() => onChange(option)} />
        <span>{text}</span>
      </label>)}
    </div>
  </fieldset>
}

function SolidColor({ value, onChange }: { value: string; onChange: (color: string) => void }) {
  const swatch = useRef<HTMLInputElement>(null)
  const [draft, setDraft] = useState<{ color: string; text: string } | null>(null)
  const update = (text: string) => {
    setDraft(null)
    const next = normalizeHexColor(text)
    if (next !== null && next !== value) onChange(next)
  }
  const commitSwatch = useEffectEvent(update)
  useEffect(() => {
    const input = swatch.current
    if (!input) return
    // The native picker emits input as the color moves and change on commit.
    const commit = () => commitSwatch(input.value)
    input.addEventListener('change', commit)
    return () => input.removeEventListener('change', commit)
  }, [])
  useLayoutEffect(() => {
    if (swatch.current) swatch.current.value = value
  }, [value])

  return <div className="ascii-solid-color palette-edit-row">
    <input ref={swatch} className="ascii-color-swatch" type="color" aria-label="固定颜色 / Solid color" defaultValue={value} />
    <label className="palette-hex"><span>HEX</span>
      <input type="text" aria-label="十六进制 / Hex" value={draft?.color === value ? draft.text : value} maxLength={7} spellCheck={false} autoComplete="off"
        onChange={(event) => setDraft({ color: value, text: event.currentTarget.value })}
        onBlur={(event) => update(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur()
          if (event.key === 'Escape') setDraft(null)
        }} />
    </label>
  </div>
}

function ColorControls({ value, onChange, onPick }: {
  value: AsciiColor; onChange: (patch: Partial<AsciiColor>) => void; onPick: (index: number) => void
}) {
  return <>
    <ParameterSelect label="色彩模式" options={colorModeChoices} value={value.mode} onChange={(mode) => onChange({ mode })} />
    {value.mode === 'solid' && <SolidColor value={value.color} onChange={(color) => onChange({ color })} />}
    {value.mode === 'palette' && <PaletteEditor value={value} onChange={onChange} onPick={onPick} />}
  </>
}

export function AsciiPanel({ document, layer, sections, blendLabels, onPick, onPreviewDrag }: {
  document: EditorDocument
  layer: EffectLayer
  sections: AsciiSections
  blendLabels: Record<BlendMode, string>
  onPick: (side: AsciiColorSide, index: number) => void
  onPreviewDrag?: NumericDragListener
}) {
  const value = layer.parameters as Ascii
  const mapsBrightness = value.mode === 'density' || value.mode === 'sequence'
  const edit = (patch: Partial<Ascii>) => document.updateParameters(layer.id, patch)
  const color = (side: AsciiColorSide) => <ColorControls value={value[side]} onChange={(patch) => edit({ [side]: { ...value[side], ...patch } })}
    onPick={(index) => onPick(side, index)} />
  const group = { sections, onExpandedChange: document.setAsciiSectionExpanded }
  const gestures = { beginGesture: document.beginGesture, endGesture: document.endGesture, previewDrag: onPreviewDrag }
  const number = (field: keyof typeof gridFields) => <NumericControl {...gridFields[field]} value={value[field]} onChange={(next) => edit({ [field]: next })} gestures={gestures} />

  return <div className="ascii-panel">
    <div className="dither-actions">
      <button type="button" className="dither-reset" aria-label="重置本层参数" title="重置本层参数" onClick={() => document.resetLayerParameters(layer.id)}><span aria-hidden="true">↺</span></button>
    </div>
    <div className="dither-sections">
      <ParameterSection {...group} section="characters" title="字符 / Characters" summary={characterSetLabels[value.characterSet]}>
        <div className="ascii-character-set">
          <ParameterSelect label="字符集 / Set" value={value.characterSet} options={characterSetChoices} onChange={(characterSet) => edit({ characterSet })} />
          <AsciiGlyphPreview {...value} />
        </div>
        <AsciiChoices label="字符模式 / Mode" options={modeChoices} value={value.mode} onChange={(mode) => edit({ mode })} />
        <AsciiChoices label="字形 / Style" options={styleChoices} value={value.style} onChange={(style) => edit({ style })} />
        {mapsBrightness && value.characterSet !== 'binary' && <NumericControl label="Levels" min={2} max={asciiCharacterSetLength(value.characterSet)} integer
          value={value.levels} onChange={(levels) => edit({ levels })} gestures={gestures} />}
        {value.mode === 'random' && <div className="dither-seed">
          <NumericControl label="Seed" min={0} max={999999} integer curve="low" scrubStep={100} value={value.seed} onChange={(seed) => edit({ seed })} gestures={gestures} />
          <button type="button" aria-label="更换种子" title="更换种子" onClick={() => edit({ seed: (value.seed + 1 + Math.floor(Math.random() * 999999)) % 1000000 })}>⚄</button>
        </div>}
      </ParameterSection>
      <ParameterSection {...group} section="grid" title="网格 / Grid" summary={`${value.size} px`}>
        <div className="dither-field-pair">{number('size')}{number('aspect')}</div>
        {number('characterScale')}
        <div className="dither-field-pair">{number('rotation')}{number('characterRotation')}</div>
        <div className="dither-field-pair">{number('offsetX')}{number('offsetY')}</div>
      </ParameterSection>
      <ParameterSection {...group} section="sampling" title="取样 / Sampling">
        <ParameterSelect label="取样方式" options={samplingChoices} value={value.sampling} onChange={(sampling) => edit({ sampling })} />
        {mapsBrightness
          ? <NumericControl label="Gamma" min={0.1} max={4} step={0.1} fineStep={0.01} curve="log" value={value.gamma} onChange={(gamma) => edit({ gamma })} gestures={gestures} />
          : <NumericControl label="Threshold" {...percent} value={value.threshold} onChange={(threshold) => edit({ threshold })} gestures={gestures} />}
        <ParameterToggle label="反转 / Invert" checked={value.invert} onChange={(invert) => edit({ invert })} />
      </ParameterSection>
      <ParameterSection {...group} section="foreground" title="前景 / Foreground" summary={colorModeChoices.find(([mode]) => mode === value.foreground.mode)?.[1]}>
        {color('foreground')}
      </ParameterSection>
      <ParameterSection {...group} section="background" title="背景 / Background" summary={colorModeChoices.find(([mode]) => mode === value.background.mode)?.[1]}>
        {color('background')}
      </ParameterSection>
      <ParameterSection {...group} section="composition" title="合成 / Composition" summary={`${blendLabels[layer.blendMode]} · ${Math.round(layer.opacity * 100)}%`}>
        <ParameterToggle label="保留透明度 / Preserve Alpha" checked={value.preserveAlpha} onChange={(preserveAlpha) => edit({ preserveAlpha })} />
        <ParameterSelect label="混合模式" options={blendModes.map((mode) => [mode, blendLabels[mode]])} value={layer.blendMode} onChange={(mode) => document.setLayerBlendMode(layer.id, mode)} />
        <NumericControl label="不透明度" {...percent} value={layer.opacity * 100} onChange={(opacity) => document.setLayerOpacity(layer.id, opacity / 100)} gestures={gestures} />
      </ParameterSection>
    </div>
  </div>
}
