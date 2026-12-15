import { palettes } from './palettes'

export type PatternKind = 'bayer' | 'checkerboard' | 'lines' | 'crosshatch' | 'cross' | 'dots' | 'wave' | 'blue-noise'

// Each slot stores all of its pattern settings so switching kinds preserves them.
export type Pattern = {
  kind: PatternKind
  scale: number
  rotation: number
  aspect: number
  offsetX: number
  offsetY: number
  invert: boolean
  matrix: 2 | 4 | 8 | 16
  blockSize: number
  spread: number
  spacing: number
  profile: 'linear' | 'smooth' | 'sharp'
  hatchSpacing: number
  angle: number
  balance: number
  armLength: number
  thickness: number
  roundness: number
  arrangement: 'grid' | 'staggered'
  dotRoundness: number
  clusterSize: number
  waveform: 'sine' | 'triangle' | 'sawtooth' | 'square'
  amplitude: number
  frequency: number
  waveSpacing: number
  phase: number
  phaseShift: number
}

export type Tone = {
  levels: number
  strength: number
  bias: number
}

export type Dither = {
  a: Pattern
  b: Pattern
  dual: boolean
  mix: number
  mode: 'color' | 'monochrome' | 'palette'
  rgb: Tone
  mono: Tone
  linked: boolean
  red: Tone
  green: Tone
  blue: Tone
  gamma: number
  palette: string
  custom: string[]
  paletteStrength: number
  paletteBias: number
  jitter: number
  noise: number
  distortion: number
  frequency: number
  complexity: number
  seed: number
}

export const patternKinds: PatternKind[] = ['bayer', 'checkerboard', 'lines', 'crosshatch', 'cross', 'dots', 'wave', 'blue-noise']

export const patternDefaults: Pattern = {
  kind: 'bayer',
  scale: 2,
  rotation: 0,
  aspect: 1,
  offsetX: 0,
  offsetY: 0,
  invert: false,
  matrix: 4,
  blockSize: 2,
  spread: 0,
  spacing: 8,
  profile: 'linear',
  hatchSpacing: 8,
  angle: 90,
  balance: 50,
  armLength: 75,
  thickness: 30,
  roundness: 0,
  arrangement: 'grid',
  dotRoundness: 100,
  clusterSize: 4,
  waveform: 'sine',
  amplitude: 50,
  frequency: 1,
  waveSpacing: 8,
  phase: 0,
  phaseShift: 0,
}

const toneDefaults: Tone = { levels: 4, strength: 100, bias: 0 }

export const ditherDefaults: Dither = {
  a: { ...patternDefaults },
  b: { ...patternDefaults },
  dual: false,
  mix: 50,
  mode: 'color',
  rgb: { ...toneDefaults },
  mono: { ...toneDefaults },
  linked: true,
  red: { ...toneDefaults },
  green: { ...toneDefaults },
  blue: { ...toneDefaults },
  gamma: 1,
  palette: 'Black & White',
  custom: [],
  paletteStrength: 100,
  paletteBias: 0,
  jitter: 0,
  noise: 0,
  distortion: 0,
  frequency: 1,
  complexity: 3,
  seed: 0,
}

export const ditherSectionDefaults = {
  patternA: true,
  patternB: true,
  color: true,
  adjustments: true,
  distortion: false,
  composition: true,
} as const

export type DitherSection = keyof typeof ditherSectionDefaults
export type DitherSections = Readonly<Record<DitherSection, boolean>>

type Validator = (value: unknown) => boolean
type Schema<T> = { [Key in keyof T]: Validator }

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function matches<T>(value: unknown, schema: Schema<T>): value is T {
  const keys = Object.keys(schema) as (keyof T & string)[]
  return isObject(value) && Reflect.ownKeys(value).length === keys.length &&
    keys.every((key) => Object.hasOwn(value, key) && schema[key](value[key]))
}

const flag = (value: unknown) => typeof value === 'boolean'
const oneOf = (...values: readonly unknown[]): Validator => (value) => values.includes(value)
const numberInRange = (min: number, max: number, integer = false): Validator => (value) =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max &&
  (!integer || Number.isInteger(value))
const percent = numberInRange(0, 100)
const strength = numberInRange(0, 200)
const bias = numberInRange(-100, 100)
const rotation = numberInRange(0, 360)
const frequency = numberInRange(0.1, 10)
const spacing = numberInRange(2, 32, true)

const patternSchema: Schema<Pattern> = {
  kind: oneOf(...patternKinds),
  scale: numberInRange(1, 64),
  rotation,
  aspect: numberInRange(0.1, 10),
  offsetX: numberInRange(-512, 512),
  offsetY: numberInRange(-512, 512),
  invert: flag,
  matrix: oneOf(2, 4, 8, 16),
  blockSize: numberInRange(1, 8, true),
  spread: percent,
  spacing,
  profile: oneOf('linear', 'smooth', 'sharp'),
  hatchSpacing: spacing,
  angle: numberInRange(0, 180),
  balance: percent,
  armLength: percent,
  thickness: percent,
  roundness: percent,
  arrangement: oneOf('grid', 'staggered'),
  dotRoundness: percent,
  clusterSize: numberInRange(2, 16, true),
  waveform: oneOf('sine', 'triangle', 'sawtooth', 'square'),
  amplitude: strength,
  frequency,
  waveSpacing: spacing,
  phase: rotation,
  phaseShift: rotation,
}

const toneSchema: Schema<Tone> = {
  levels: numberInRange(2, 32, true),
  strength,
  bias,
}

const isPattern: Validator = (value) => matches(value, patternSchema)
const isTone: Validator = (value) => matches(value, toneSchema)
const isPalette: Validator = (value) => typeof value === 'string' && (value === 'Custom' || Object.hasOwn(palettes, value))
const isCustom: Validator = (value) => Array.isArray(value) && (value.length === 0 || value.length >= 2 && value.length <= 16) &&
  Array.from(value).every((color) => typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color))

const ditherSchema: Schema<Dither> = {
  a: isPattern,
  b: isPattern,
  dual: flag,
  mix: percent,
  mode: oneOf('color', 'monochrome', 'palette'),
  rgb: isTone,
  mono: isTone,
  linked: flag,
  red: isTone,
  green: isTone,
  blue: isTone,
  gamma: numberInRange(0.1, 4),
  palette: isPalette,
  custom: isCustom,
  paletteStrength: strength,
  paletteBias: bias,
  jitter: percent,
  noise: percent,
  distortion: percent,
  frequency,
  complexity: numberInRange(1, 6, true),
  seed: numberInRange(0, 999999, true),
}

type LegacyDither = { mode: 'color' | 'monochrome'; levels: number; size: number }
const legacySchema: Schema<LegacyDither> = {
  mode: oneOf('color', 'monochrome'),
  levels: numberInRange(2, 16, true),
  size: numberInRange(1, 16, true),
}

function validateDither(value: unknown): Dither {
  if (!matches<Dither>(value, ditherSchema) || (value.palette === 'Custom' && value.custom.length < 2)) {
    throw new RangeError('无效的抖动参数。')
  }
  return value
}

export function restoreDither(value: unknown): Dither {
  if (!matches(value, legacySchema)) return validateDither(value)
  return updateDither(ditherDefaults, value)
}

export function updateDither(current: Dither, patch: unknown): Dither {
  if (!isObject(patch)) throw new RangeError('无效的抖动参数。')

  if (!Object.hasOwn(patch, 'levels') && !Object.hasOwn(patch, 'size')) {
    return structuredClone(validateDither({ ...current, ...patch }))
  }

  // Older callers edited the active tone and Pattern A with flat fields.
  const { mode = current.mode, size = current.a.scale } = patch
  const tone = mode === 'monochrome' ? 'mono' : 'rgb'
  const { levels = current[tone].levels } = patch
  if (!Reflect.ownKeys(patch).every((key) => key === 'mode' || key === 'levels' || key === 'size') ||
      !legacySchema.mode(mode) ||
      (Object.hasOwn(patch, 'levels') && !legacySchema.levels(patch.levels)) ||
      (Object.hasOwn(patch, 'size') && !legacySchema.size(patch.size))) {
    throw new RangeError('无效的抖动参数。')
  }
  return structuredClone(validateDither({ ...current, mode, a: { ...current.a, scale: size }, [tone]: { ...current[tone], levels } }))
}

export function restoreDitherSections(value: unknown): DitherSections {
  const keys = Object.keys(ditherSectionDefaults)
  if (isObject(value) && Object.keys(value).length === keys.length &&
      keys.every((key) => Object.hasOwn(value, key) && flag(value[key]))) {
    return value as DitherSections
  }
  return ditherSectionDefaults
}
