export type PaletteSelection = { palette: string; custom: string[] }

export const palettes: Record<string, string[]> = {
  'Black & White': ['#000000', '#FFFFFF'],
  'Black & Red': ['#000000', '#FF0000'],
  Cyanotype: ['#003153', '#F5F2E8'],
  'Game Boy': ['#0F380F', '#306230', '#8BAC0F', '#9BBC0F'],
  'Amber Monitor': ['#190D00', '#754000', '#D98A00', '#FFC04A'],
  'Green Phosphor': ['#001409', '#006B35', '#00BF62', '#9CFFAD'],
  CGA: ['#000000', '#55FFFF', '#FF55FF', '#FFFFFF'],
  Grayscale: ['#000000', '#242424', '#494949', '#6D6D6D', '#929292', '#B6B6B6', '#DBDBDB', '#FFFFFF'],
  'Commodore 64': [
    '#000000', '#FFFFFF', '#813338', '#75CEC8', '#8E3C97', '#56AC4D', '#2E2C9B', '#EDF171',
    '#8E5029', '#553800', '#C46C71', '#4A4A4A', '#7B7B7B', '#A9FF9F', '#706DEB', '#B2B2B2',
  ],
  'PICO-8': [
    '#000000', '#1D2B53', '#7E2553', '#008751', '#AB5236', '#5F574F', '#C2C3C7', '#FFF1E8',
    '#FF004D', '#FFA300', '#FFEC27', '#00E436', '#29ADFF', '#83769C', '#FF77A8', '#FFCCAA',
  ],
}

export function paletteColors(value: PaletteSelection) {
  return value.palette === 'Custom' ? value.custom : palettes[value.palette]
}

export function normalizeHexColor(text: string) {
  const entered = text.trim()
  return /^#?[0-9A-Fa-f]{6}$/.test(entered) ? `#${entered.replace(/^#/, '').toUpperCase()}` : null
}

export function replacePaletteColor(value: PaletteSelection, index: number, color: string): PaletteSelection | null {
  const colors = paletteColors(value)
  if (colors[index] === undefined || colors[index].toUpperCase() === color.toUpperCase()) return null
  return { palette: 'Custom', custom: colors.map((current, i) => i === index ? color.toUpperCase() : current) }
}
