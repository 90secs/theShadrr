import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'

type Curve = 'linear' | 'log' | 'center' | 'low'
export type NumericDragListener = (phase: 'start' | 'move' | 'end') => void
export type NumericGestureActions = { beginGesture: () => void; endGesture: () => void; previewDrag?: NumericDragListener }

export type NumericControlOptions = {
  label: string
  min: number
  max: number
  unit?: string
  step?: number
  fineStep?: number
  integer?: boolean
  curve?: Curve
  scrubStep?: number
}

type PointerGesture = {
  id: number
  kind: 'slider' | 'field'
  startX: number
  lastX: number
  raw: number
  active: boolean
  moved: boolean
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
const keyboardKeys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End']
const precision = (value: number) => String(value).split('.')[1]?.length ?? 0

function toFraction(value: number, min: number, max: number, curve: Curve) {
  const normalized = (value - min) / (max - min)
  if (curve === 'log') return Math.log(value / min) / Math.log(max / min)
  if (curve === 'low') return Math.sqrt(normalized)
  if (curve === 'center') {
    const centered = normalized * 2 - 1
    return (1 + Math.sign(centered) * Math.sqrt(Math.abs(centered))) / 2
  }
  return normalized
}

function fromFraction(fraction: number, min: number, max: number, curve: Curve) {
  if (curve === 'log') return min * (max / min) ** fraction
  if (curve === 'low') return min + fraction ** 2 * (max - min)
  if (curve === 'center') {
    const centered = fraction * 2 - 1
    return min + (1 + centered * Math.abs(centered)) / 2 * (max - min)
  }
  return min + fraction * (max - min)
}

export function NumericControl({ label, min, max, value, unit = '', step = 1, fineStep = step, integer = false, curve = 'linear', scrubStep = step, onChange, gestures }: NumericControlOptions & { value: number; onChange: (value: number) => void; gestures: NumericGestureActions }) {
  const labelId = useId()
  const field = useRef<HTMLInputElement>(null)
  const pointer = useRef<PointerGesture | null>(null)
  const arrowHeld = useRef(false)
  const cancelDraft = useRef(false)
  const [draft, setDraft] = useState<string | null>(null)
  const { beginGesture, endGesture, previewDrag } = gestures
  useEffect(() => () => {
    if (pointer.current?.active || arrowHeld.current) endGesture()
    if (pointer.current) previewDrag?.('end')
  }, [endGesture, previewDrag])

  const shown = String(Number(value.toFixed(Math.max(3, precision(fineStep)))))
  const ratio = toFraction(value, min, max, curve)
  const bounded = (next: number) => clamp(Number(next.toFixed(Math.max(precision(fineStep), precision(step), precision(min)))), min, max)
  const publish = (next: number) => { if (next !== value) onChange(next) }
  const parse = (text: string) => {
    const next = Number(text)
    return text.trim() && Number.isFinite(next) && next >= min && next <= max && (!integer || Number.isInteger(next)) ? next : null
  }
  const finishKeyboard = () => {
    if (!arrowHeld.current) return
    arrowHeld.current = false
    endGesture()
  }
  const adjustKey = (event: KeyboardEvent<HTMLInputElement>, editing: boolean) => {
    if (!keyboardKeys.includes(event.key) || (editing && (event.key === 'ArrowLeft' || event.key === 'ArrowRight' || event.key === 'Home' || event.key === 'End'))) return
    event.preventDefault()
    if (!arrowHeld.current) {
      arrowHeld.current = true
      beginGesture()
    }
    const sign = event.key === 'ArrowDown' || event.key === 'ArrowLeft' ? -1 : 1
    const start = draft === null ? value : parse(draft) ?? value
    const next = event.key === 'Home' ? min : event.key === 'End' ? max : bounded(start + sign * (event.shiftKey ? fineStep : step))
    if (editing) setDraft(String(next))
    publish(next)
  }
  const releaseKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (keyboardKeys.includes(event.key)) finishKeyboard()
  }
  const updateSlider = (fraction: number, fine: boolean) => {
    const interval = fine ? fineStep : step
    const next = fromFraction(fraction, min, max, curve)
    publish(fraction === 1 ? max : bounded(min + Math.round((next - min) / interval) * interval))
  }
  const startSlider = (event: PointerEvent<HTMLInputElement>) => {
    if (!event.isPrimary || event.button !== 0) return
    event.preventDefault()
    finishKeyboard()
    event.currentTarget.focus({ preventScroll: true })
    event.currentTarget.setPointerCapture(event.pointerId)
    const rect = event.currentTarget.getBoundingClientRect()
    const fraction = event.shiftKey ? ratio : clamp((event.clientX - rect.left) / rect.width, 0, 1)
    pointer.current = { id: event.pointerId, kind: 'slider', startX: event.clientX, lastX: event.clientX, raw: fraction, active: true, moved: false }
    beginGesture()
    previewDrag?.('start')
    if (!event.shiftKey) updateSlider(fraction, false)
  }
  const startField = (event: PointerEvent<HTMLDivElement>) => {
    if (!event.isPrimary || event.button !== 0 || draft !== null) return
    event.preventDefault()
    finishKeyboard()
    const focused = event.currentTarget.ownerDocument.activeElement
    if (focused instanceof HTMLElement) focused.blur()
    event.currentTarget.setPointerCapture(event.pointerId)
    pointer.current = { id: event.pointerId, kind: 'field', startX: event.clientX, lastX: event.clientX, raw: value, active: false, moved: false }
  }
  const movePointer = (event: PointerEvent<HTMLElement>) => {
    const drag = pointer.current
    if (!drag || drag.id !== event.pointerId) return
    if (!drag.active) {
      if (Math.abs(event.clientX - drag.startX) < 4) return
      drag.active = true
      beginGesture()
    }
    const delta = event.clientX - drag.lastX
    drag.lastX = event.clientX
    if (delta === 0) return
    drag.moved ||= Math.abs(event.clientX - drag.startX) >= 4
    if (drag.moved) previewDrag?.('move')
    if (drag.kind === 'slider') {
      const width = event.currentTarget.getBoundingClientRect().width
      drag.raw = clamp(drag.raw + delta / width * (event.shiftKey ? 0.1 : 1), 0, 1)
      updateSlider(drag.raw, event.shiftKey)
    } else {
      drag.raw = clamp(drag.raw + delta / 3 * (event.shiftKey ? scrubStep / 10 : scrubStep), min, max)
      const interval = event.shiftKey ? fineStep : step
      publish(bounded(Math.round(drag.raw / interval) * interval))
    }
  }
  const finishPointer = (event: PointerEvent<HTMLElement>, allowEdit: boolean) => {
    const drag = pointer.current
    if (!drag || drag.id !== event.pointerId) return
    pointer.current = null
    if (drag.active) endGesture()
    if (drag.kind === 'slider' || drag.moved) previewDrag?.('end')
    else if (allowEdit) {
      field.current?.focus({ preventScroll: true })
      field.current?.select()
    }
  }

  return <div className="numeric-control">
    <span id={labelId} className="numeric-label">{label}</span>
    <div className="numeric-readout" title="横向拖动调节，按住 Shift 微调，或点击输入"
      onPointerDown={startField} onPointerMove={movePointer} onPointerUp={(event) => finishPointer(event, true)}
      onPointerCancel={(event) => finishPointer(event, false)} onLostPointerCapture={(event) => finishPointer(event, false)}>
      <input ref={field} type="number" aria-labelledby={labelId} aria-valuetext={unit ? `${shown} ${unit}` : undefined}
        min={min} max={max} step={integer ? 1 : 'any'} style={{ width: `${Math.max(2, (draft ?? shown).length) + 0.5}ch` }}
        value={draft ?? shown} onFocus={() => setDraft(shown)} onChange={(event) => setDraft(event.currentTarget.value)}
        onBlur={() => {
          finishKeyboard()
          const next = draft === null || draft === shown || cancelDraft.current ? null : parse(draft)
          cancelDraft.current = false
          setDraft(null)
          if (next !== null) publish(next)
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === 'Escape') {
            event.preventDefault()
            cancelDraft.current = event.key === 'Escape'
            event.currentTarget.blur()
          } else adjustKey(event, true)
        }} onKeyUp={releaseKey} />
      {unit && <span className="numeric-unit" aria-hidden="true">{unit}</span>}
    </div>
    <div className="numeric-slider" style={{ '--numeric-position': `${ratio * 100}%` } as CSSProperties}>
      <span className="numeric-track" aria-hidden="true" />
      <input type="range" aria-labelledby={labelId} aria-valuetext={unit ? `${shown} ${unit}` : undefined}
        min={min} max={max} step={integer ? 1 : 'any'} value={value}
        onChange={(event) => publish(event.currentTarget.valueAsNumber)} onBlur={finishKeyboard}
        onKeyDown={(event) => adjustKey(event, false)} onKeyUp={releaseKey}
        onPointerDown={startSlider} onPointerMove={movePointer} onPointerUp={(event) => finishPointer(event, false)}
        onPointerCancel={(event) => finishPointer(event, false)} onLostPointerCapture={(event) => finishPointer(event, false)} />
    </div>
  </div>
}
