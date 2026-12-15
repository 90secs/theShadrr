import { patternKinds, type Dither, type Pattern, type Tone } from './dither'
import { palettes } from './palettes'

// Sampling runs once per click. History and saved projects keep the resulting values.
export function randomizeDither(value: Dither, random = Math.random): Dither {
  const integer = (min: number, max: number) => min + Math.floor(random() * (max - min + 1))
  const pick = <T,>(choices: readonly T[]) => choices[integer(0, choices.length - 1)]
  const chance = (probability: number) => random() < probability
  const angle = () => chance(0.5) ? integer(0, 7) * 45 : integer(0, 359)
  const scale = () => chance(0.9) ? integer(1, 16) : integer(17, 64)
  const offset = () => chance(0.5) ? 0 : chance(0.8) ? integer(-16, 16) : integer(-512, 512)
  const spacing = () => chance(0.85) ? integer(3, 12) : integer(2, 32)
  const strength = () => chance(0.85) ? integer(70, 140) : integer(0, 200)
  const bias = () => chance(0.92) ? integer(-15, 15) : integer(-100, 100)
  const amount = () => chance(0.5) ? 0 : Math.round(100 * random() ** 3)
  const tone = (): Tone => ({
    levels: chance(0.9) ? pick([2, 2, 3, 4, 5, 8]) : integer(2, 32),
    strength: strength(),
    bias: bias(),
  })

  function pattern(previous: Pattern): Pattern {
    const next = {
      ...previous,
      kind: pick(patternKinds),
      scale: scale(),
      rotation: angle(),
      aspect: chance(0.6) ? 1 : Math.round(100 * 10 ** (random() * 2 - 1)) / 100,
      offsetX: offset(),
      offsetY: offset(),
      invert: chance(0.5),
    }
    // Only change the selected type's settings. Other patterns keep their remembered values.
    switch (next.kind) {
      case 'bayer':
        next.matrix = pick([2, 4, 8, 16] as const)
        break
      case 'checkerboard':
        next.blockSize = integer(1, 8)
        next.spread = integer(0, 100)
        break
      case 'lines':
        next.spacing = spacing()
        next.profile = pick(['linear', 'smooth', 'sharp'] as const)
        break
      case 'crosshatch':
        next.hatchSpacing = spacing()
        next.angle = integer(0, 180)
        next.balance = integer(0, 100)
        break
      case 'cross':
        next.armLength = integer(0, 100)
        next.thickness = integer(0, 100)
        next.roundness = integer(0, 100)
        break
      case 'dots':
        next.arrangement = chance(0.5) ? 'grid' : 'staggered'
        next.dotRoundness = integer(0, 100)
        next.clusterSize = integer(2, 16)
        break
      case 'wave':
        next.waveform = pick(['sine', 'triangle', 'sawtooth', 'square'] as const)
        next.frequency = integer(1, 100) / 10
        next.amplitude = integer(0, 200)
        next.waveSpacing = spacing()
        next.phase = angle()
        next.phaseShift = angle()
        break
    }
    return next
  }

  return {
    ...value,
    a: pattern(value.a),
    b: pattern(value.b),
    dual: chance(0.45),
    mix: integer(0, 100),
    mode: pick(['monochrome', 'color', 'palette'] as const),
    palette: pick(Object.keys(palettes)),
    custom: [...value.custom],
    paletteStrength: strength(),
    paletteBias: bias(),
    linked: chance(0.7),
    rgb: tone(),
    mono: tone(),
    red: tone(),
    green: tone(),
    blue: tone(),
    gamma: chance(0.92) ? integer(75, 135) / 100 : integer(10, 400) / 100,
    jitter: amount(),
    noise: amount(),
    distortion: amount(),
    frequency: integer(1, 100) / 10,
    complexity: integer(1, 6),
    seed: integer(0, 999999),
  }
}
