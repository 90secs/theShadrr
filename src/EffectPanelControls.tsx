import { useId, type ReactNode } from 'react'
import './DitherPanel.css'

export type ParameterOption<T extends string = string> = readonly [value: T, label: string]

export function ParameterSelect<T extends string>({ label, options, value, onChange }: {
  label: string; options: readonly ParameterOption<T>[]; value: T; onChange: (value: T) => void
}) {
  return <label className="dither-select">
    <span>{label}</span>
    <select value={value} onChange={(event) => onChange(event.currentTarget.value as T)}>
      {options.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
    </select>
  </label>
}

export function ParameterToggle({ label, checked, onChange, compact = false }: {
  label: string; checked: boolean; onChange: (checked: boolean) => void; compact?: boolean
}) {
  return <label className={`dither-toggle${compact ? ' dither-toggle-compact' : ''}`} title={compact ? label : undefined}>
    {!compact && <span>{label}</span>}
    <input type="checkbox" aria-label={label} checked={checked} onChange={(event) => onChange(event.currentTarget.checked)} />
  </label>
}

export function ParameterSection<T extends string>({ section, title, sections, onExpandedChange, summary, extra, disabled = false, children }: {
  section: T
  title: string
  sections: Readonly<Record<T, boolean>>
  onExpandedChange: (section: T, expanded: boolean) => void
  summary?: string
  extra?: ReactNode
  disabled?: boolean
  children: ReactNode
}) {
  const bodyId = useId()
  const expanded = !disabled && sections[section]
  return <section className="dither-group" aria-label={title} data-section={section} data-open={expanded}>
    <div className="dither-group-heading">
      <h4><button type="button" aria-label={title} aria-expanded={expanded} aria-controls={bodyId} disabled={disabled}
        onClick={() => onExpandedChange(section, !expanded)}>
        <span>{title}</span>
        {!expanded && summary && <span className="dither-summary" aria-hidden="true">{summary}</span>}
        <span className="dither-chevron" aria-hidden="true" />
      </button></h4>
      {extra}
    </div>
    <div id={bodyId} hidden={!expanded} className="dither-section-body">{expanded ? children : null}</div>
  </section>
}
