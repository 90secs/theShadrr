export const oklabShader = `
vec3 oklab(vec3 srgb) {
  vec3 rgb = mix(
    pow((srgb + 0.055) / 1.055, vec3(2.4)),
    srgb / 12.92,
    lessThanEqual(srgb, vec3(0.04045))
  );
  vec3 lms = vec3(
    dot(rgb, vec3(0.4122214708, 0.5363325363, 0.0514459929)),
    dot(rgb, vec3(0.2119034982, 0.6806995451, 0.1073969566)),
    dot(rgb, vec3(0.0883024619, 0.2817188376, 0.6299787005))
  );
  lms = pow(lms, vec3(1.0 / 3.0));
  return vec3(
    dot(lms, vec3(0.2104542553, 0.7936177850, -0.0040720468)),
    dot(lms, vec3(1.9779984951, -2.4285922050, 0.4505937099)),
    dot(lms, vec3(0.0259040371, 0.7827717662, -0.8086757660))
  );
}
`

function paletteOklab(values: readonly number[]) {
  const [r, g, b] = values.map((v) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
  ]
}

type Rgb = [number, number, number]

function unpackRgb(value: number): Rgb {
  return [(value >> 16) / 255, (value >> 8 & 255) / 255, (value & 255) / 255]
}

export function hexRgb(color: string) {
  return unpackRgb(parseInt(color.slice(1), 16))
}

type PaletteDefinition = { key: string; count: number; rgb: Float32Array; lab: Float32Array }

const paletteCache = new WeakMap<readonly string[], PaletteDefinition>()

export function paletteDefinition(colors: readonly string[]): PaletteDefinition {
  const cached = paletteCache.get(colors)
  if (cached) return cached
  // Both effects keep the lowest RGB value when palette distances tie.
  const values = [...new Set(colors.map((color) => parseInt(color.slice(1), 16)))].sort((a, b) => a - b)
  const rgb = values.map(unpackRgb)
  const definition = {
    key: values.join(','),
    count: rgb.length,
    rgb: new Float32Array(rgb.flat()),
    lab: new Float32Array(rgb.flatMap(paletteOklab)),
  }
  paletteCache.set(colors, definition)
  return definition
}
