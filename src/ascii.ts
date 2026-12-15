import { asciiCharacterSets, type AsciiCharacterSet, type AsciiStyle } from './ascii-glyphs'
import { palettes } from './palettes'

export { asciiCharacterSetIds, type AsciiCharacterSet, type AsciiStyle } from './ascii-glyphs'

export type AsciiMode = 'density' | 'sequence' | 'random' | 'repeat'
export type AsciiSampling = 'center' | 'average' | 'min' | 'max'
export type AsciiColorMode = 'solid' | 'original' | 'palette' | 'transparent'

export type AsciiColor = {
  mode: AsciiColorMode
  color: string
  palette: string
  custom: string[]
}

export type Ascii = {
  characterSet: AsciiCharacterSet
  style: AsciiStyle
  mode: AsciiMode
  gamma: number
  levels: number
  seed: number
  threshold: number
  invert: boolean
  size: number
  aspect: number
  characterScale: number
  rotation: number
  characterRotation: number
  offsetX: number
  offsetY: number
  sampling: AsciiSampling
  foreground: AsciiColor
  background: AsciiColor
  preserveAlpha: boolean
}

export const asciiCharacterSetLength = (characterSet: AsciiCharacterSet) => asciiCharacterSets[characterSet].length

export const asciiDefaults: Ascii = {
  characterSet: 'classic',
  style: 'pixel',
  mode: 'density',
  gamma: 1,
  levels: asciiCharacterSetLength('classic'),
  seed: 0,
  threshold: 50,
  invert: false,
  size: 16,
  aspect: 0.6,
  characterScale: 100,
  rotation: 0,
  characterRotation: 0,
  offsetX: 0,
  offsetY: 0,
  sampling: 'average',
  foreground: { mode: 'solid', color: '#FFFFFF', palette: 'Black & White', custom: [] },
  background: { mode: 'solid', color: '#000000', palette: 'Black & White', custom: [] },
  preserveAlpha: true,
}

export const asciiSectionDefaults = {
  characters: true,
  grid: true,
  sampling: true,
  foreground: true,
  background: true,
  composition: true,
} as const

export type AsciiSection = keyof typeof asciiSectionDefaults
export type AsciiSections = Readonly<Record<AsciiSection, boolean>>

type Validator = (value: unknown) => boolean
type Schema<T> = { [Key in keyof T]: Validator }

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function matches<T>(value: unknown, schema: Schema<T>): value is T {
  const keys = Object.keys(schema) as (keyof T & string)[]
  return isObject(value) && Reflect.ownKeys(value).length === keys.length &&
    keys.every((key) => Object.hasOwn(value, key) && schema[key](value[key]))
}

const flag: Validator = (value) => typeof value === 'boolean'
const oneOf = (...values: readonly string[]): Validator => (value) => typeof value === 'string' && values.includes(value)
const numberInRange = (min: number, max: number, integer = false): Validator => (value) =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max &&
  (!integer || Number.isInteger(value))
const hexColor: Validator = (value) => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)

const isCharacterSet = (value: unknown): value is AsciiCharacterSet =>
  typeof value === 'string' && Object.hasOwn(asciiCharacterSets, value)

const colorSchema: Schema<AsciiColor> = {
  mode: oneOf('solid', 'original', 'palette', 'transparent'),
  color: hexColor,
  palette: (value) => typeof value === 'string' && (value === 'Custom' || Object.hasOwn(palettes, value)),
  custom: (value) => Array.isArray(value) && (value.length === 0 || value.length >= 2 && value.length <= 16) &&
    Array.from(value).every(hexColor),
}

const isColor: Validator = (value) => matches<AsciiColor>(value, colorSchema) &&
  (value.palette !== 'Custom' || value.custom.length >= 2)
const rotation = numberInRange(0, 360)
const offset = numberInRange(-512, 512)

const asciiSchema: Schema<Ascii> = {
  characterSet: isCharacterSet,
  style: oneOf('pixel', 'smooth'),
  mode: oneOf('density', 'sequence', 'random', 'repeat'),
  gamma: numberInRange(0.1, 4),
  levels: (value) => typeof value === 'number' && Number.isInteger(value) && value >= 2,
  seed: numberInRange(0, 999999, true),
  threshold: numberInRange(0, 100),
  invert: flag,
  size: numberInRange(4, 128),
  aspect: numberInRange(0.1, 4),
  characterScale: numberInRange(10, 200),
  rotation,
  characterRotation: rotation,
  offsetX: offset,
  offsetY: offset,
  sampling: oneOf('center', 'average', 'min', 'max'),
  foreground: isColor,
  background: isColor,
  preserveAlpha: flag,
}

export function restoreAscii(value: unknown): Ascii {
  if (!matches<Ascii>(value, asciiSchema) || value.levels > asciiCharacterSetLength(value.characterSet)) {
    throw new RangeError('无效的字符画参数。')
  }
  return value
}

export function updateAscii(current: Ascii, patch: unknown): Ascii {
  if (!isObject(patch)) throw new RangeError('无效的字符画参数。')
  const next = { ...current, ...patch }
  if (next.characterSet !== current.characterSet && isCharacterSet(next.characterSet)) {
    const levels = asciiCharacterSetLength(next.characterSet)
    if (Object.hasOwn(patch, 'levels') && !numberInRange(2, levels, true)(next.levels)) {
      throw new RangeError('无效的字符画参数。')
    }
    next.levels = levels
  }
  return structuredClone(restoreAscii(next))
}

export function restoreAsciiSections(value: unknown): AsciiSections {
  const keys = Object.keys(asciiSectionDefaults)
  if (isObject(value) && Object.keys(value).length === keys.length &&
      keys.every((key) => Object.hasOwn(value, key) && flag(value[key]))) {
    return value as AsciiSections
  }
  return asciiSectionDefaults
}
