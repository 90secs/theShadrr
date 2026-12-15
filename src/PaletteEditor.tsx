import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { normalizeHexColor, paletteColors, palettes, replacePaletteColor, type PaletteSelection } from './palettes'
import './PaletteEditor.css'

const presetNames = Object.keys(palettes)

function PaletteStrip({ colors }: { colors: readonly string[] }) {
  return <span className="palette-strip" title={colors.join(' ')} aria-hidden="true">
    {colors.map((color, index) => <span key={index} style={{ backgroundColor: color }} />)}
  </span>
}

function PaletteSelect({ value, onChange }: { value: PaletteSelection; onChange: (patch: Partial<PaletteSelection>) => void }) {
  const [highlight, setHighlight] = useState<number | null>(null)
  const listId = useId()
  const labelId = useId()
  const paletteNames = value.custom.length >= 2 ? [...presetNames, 'Custom'] : presetNames
  const selection = paletteNames.indexOf(value.palette)
  const open = highlight !== null
  const optionId = `${listId}-option-${highlight}`

  useLayoutEffect(() => {
    if (highlight === null) return
    document.getElementById(optionId)?.scrollIntoView({ block: 'nearest' })
  }, [highlight, optionId])

  const choose = (index: number) => {
    if (index !== selection) onChange({ palette: paletteNames[index] })
    setHighlight(null)
  }

  return <div className="palette-selector">
    <span className="palette-label" id={labelId}>色板 / Palette</span>
    <button type="button" className="palette-picker" role="combobox" aria-labelledby={labelId} aria-controls={open ? listId : undefined} aria-expanded={open} aria-activedescendant={open ? optionId : undefined}
      onClick={() => setHighlight(open ? null : selection)}
      onBlur={() => setHighlight(null)}
      onKeyDown={(event) => {
        const position = highlight ?? selection
        switch (event.key) {
          case 'ArrowDown': setHighlight(Math.min(position + 1, paletteNames.length - 1)); break
          case 'ArrowUp': setHighlight(Math.max(position - 1, 0)); break
          case 'Home': setHighlight(0); break
          case 'End': setHighlight(paletteNames.length - 1); break
          case 'Enter':
          case ' ':
            if (!open) return
            choose(position)
            break
          case 'Escape':
            if (!open) return
            event.stopPropagation()
            setHighlight(null)
            break
          default: return
        }
        event.preventDefault()
      }}>
      <span className="palette-picker-name">{value.palette}</span>
      <PaletteStrip colors={paletteColors(value)} />
      <span className="palette-picker-arrow" aria-hidden="true">⌄</span>
    </button>
    {open && <div id={listId} className="palette-options" role="listbox" aria-labelledby={labelId}>
      {paletteNames.map((name, index) => <div key={name} id={`${listId}-option-${index}`} role="option" aria-selected={index === selection} data-highlight={highlight === index || undefined}
        onMouseDown={(event) => event.preventDefault()} onClick={() => choose(index)}>
        <span>{name}</span><PaletteStrip colors={name === 'Custom' ? value.custom : palettes[name]} />
      </div>)}
    </div>}
  </div>
}

interface PaletteEditorProps {
  value: PaletteSelection
  onChange: (patch: Partial<PaletteSelection>) => void
  onPick: (index: number) => void
}

export function PaletteEditor({ value, onChange, onPick }: PaletteEditorProps) {
  const colors = paletteColors(value)
  const [selected, setSelected] = useState(0)
  const active = Math.min(selected, colors.length - 1)
  const activeColor = colors[active]
  const [draft, setDraft] = useState<{ color: string; index: number; text: string } | null>(null)
  const [dragging, setDragging] = useState<number | null>(null)
  const [dropTarget, setDropTarget] = useState<number | null>(null)
  const dragged = useRef<number | null>(null)
  const swatches = useRef<(HTMLButtonElement | null)[]>([])
  const hexInput = useRef<HTMLInputElement>(null)
  const editOnSelect = useRef(false)
  const draftText = draft?.index === active && draft.color === activeColor ? draft.text : activeColor

  useLayoutEffect(() => {
    if (!editOnSelect.current) return
    editOnSelect.current = false
    hexInput.current?.focus()
    hexInput.current?.select()
  }, [active])

  const selectSwatch = (index: number) => {
    setSelected(index)
    setDraft(null)
    if (index !== active) editOnSelect.current = true
    else {
      hexInput.current?.focus()
      hexInput.current?.select()
    }
  }

  const updateColors = (custom: string[]) => onChange({ palette: 'Custom', custom })
  const moveSwatch = (from: number, to: number) => {
    if (from === to) return
    const reordered = colors.slice()
    const [color] = reordered.splice(from, 1)
    reordered.splice(to, 0, color)
    updateColors(reordered)
    setSelected(to)
    setDraft(null)
  }
  const endDrag = () => {
    dragged.current = null
    setDragging(null)
    setDropTarget(null)
  }

  const navigateSwatches = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let target: number
    switch (event.key) {
      case 'ArrowLeft': target = index - 1; break
      case 'ArrowRight': target = index + 1; break
      case 'ArrowUp': target = index - 8; break
      case 'ArrowDown': target = index + 8; break
      case 'Home': target = 0; break
      case 'End': target = colors.length - 1; break
      default: return
    }
    event.preventDefault()
    target = Math.max(0, Math.min(colors.length - 1, target))
    if (event.altKey) moveSwatch(index, target)
    else { setSelected(target); setDraft(null) }
    swatches.current[target]?.focus()
  }

  const commitHex = (text: string) => {
    setDraft(null)
    const color = normalizeHexColor(text)
    if (color === null) return
    const change = replacePaletteColor(value, active, color)
    if (change) onChange(change)
  }

  return <div className="palette-editor">
    <PaletteSelect value={value} onChange={onChange} />
    <div className="palette-swatches" role="group" aria-label="色块" aria-description="按住 Alt 并使用方向键排序" onDragLeave={(event) => {
      if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDropTarget(null)
    }}>
      {colors.map((color, index) => <button key={index} ref={(button) => { swatches.current[index] = button }} type="button" className="palette-swatch" style={{ backgroundColor: color }}
        aria-label={`色块 ${index + 1} ${color}`} aria-pressed={active === index} tabIndex={active === index ? 0 : -1}
        data-dragging={dragging === index || undefined} data-drop-target={dropTarget === index || undefined}
        draggable onClick={() => selectSwatch(index)} onKeyDown={(event) => navigateSwatches(event, index)}
        onDragStart={(event) => {
          dragged.current = index
          setDragging(index)
          event.dataTransfer.effectAllowed = 'move'
          event.dataTransfer.setData('text/plain', color)
        }}
        onDragOver={(event) => {
          if (dragged.current === null || dragged.current === index) return
          event.preventDefault()
          event.dataTransfer.dropEffect = 'move'
          setDropTarget(index)
        }}
        onDrop={(event) => {
          if (dragged.current === null) return
          event.preventDefault()
          moveSwatch(dragged.current, index)
          swatches.current[index]?.focus()
          endDrag()
        }} onDragEnd={endDrag} />)}
    </div>
    <div className="palette-edit-row">
      <label className="palette-hex">
        <span>HEX</span>
        <input ref={hexInput} type="text" aria-label="十六进制 / Hex" value={draftText} maxLength={7} spellCheck={false} autoComplete="off"
          onChange={(event) => setDraft({ color: activeColor, index: active, text: event.target.value })}
          onBlur={(event) => commitHex(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur()
            if (event.key === 'Escape') setDraft(null)
          }} />
      </label>
      <button type="button" className="palette-eyedropper" onClick={() => onPick(active)} aria-label="从画布输入取色" title="从画布输入取色">
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m7 4 5 5M9 5l2.5-2.5a1.4 1.4 0 0 1 2 2L11 7M7.5 5.5 3 10v2l-1 2 2-1h2l4.5-4.5" /></svg>
      </button>
    </div>
    <div className="palette-actions">
      <button type="button" disabled={colors.length >= 16} onClick={() => {
        const color = ['#FFFFFF', '#000000', '#808080'].find((candidate) => !colors.some((existing) => existing.toUpperCase() === candidate)) ?? activeColor
        updateColors([...colors, color])
        setSelected(colors.length)
        setDraft(null)
      }}><span aria-hidden="true">＋</span> 添加颜色</button>
      <button type="button" disabled={colors.length <= 2} onClick={() => {
        updateColors(colors.filter((_, index) => index !== active))
        setSelected(Math.min(active, colors.length - 2))
        setDraft(null)
      }}><span aria-hidden="true">−</span> 删除颜色</button>
    </div>
  </div>
}
