// Run against the production build. Optional first argument: Playwright module URL.
import assert from 'node:assert/strict'
import { launchBrowser } from './v03-browser.mjs'
import { openEditor, pixel } from './v05-browser.mjs'

const clear = [0, 0, 0, 0]
const white = [255, 255, 255, 255]
const match = (actual, expected, tolerance = 1) => actual.every((channel, i) => Math.abs(channel - expected[i]) <= tolerance)
const alphaAt = ({ width, data }, x, y) => data[(y * width + x) * 4 + 3]

async function verifyGrid(browser) {
  const editor = await openEditor(browser)
  const { button, option, characterMode, fixture, upload, setNumber, previewRaster, section } = editor
  const width = 30, height = 30
  const bright = [240, 208, 100, 255]
  const dark = [32, 0, 48, 255]
  const file = await fixture('grid.png', width, height, [
    ['#200030', 0, 0, width, height], ['#F0D064', 6, 0, 6, height],
  ])
  await upload(file)
  await button(file.name).waitFor()
  await editor.addEffect()
  await characterMode('repeat')
  await option('characters', 'numeric')
  await setNumber('尺寸', 10)
  await setNumber('长宽比', 1)
  await setNumber('Threshold', 0)
  const capture = () => previewRaster(width, height)
  const original = await capture()
  await setNumber('X 偏移', 3)
  await setNumber('Y 偏移', 2)
  const translated = await capture()
  assert.notDeepEqual(translated.data, original.data)
  for (let y = 2; y < height; y++) {
    for (let x = 3; x < width; x++) assert.deepEqual(pixel(translated, x, y), pixel(original, x - 3, y - 2))
  }
  await setNumber('X 偏移', 0)
  await setNumber('Y 偏移', 0)
  await setNumber('网格旋转', 90)
  const rotated = await capture()
  assert.notDeepEqual(rotated.data, original.data)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) assert.deepEqual(pixel(rotated, x, y), pixel(original, y, height - 1 - x))
  }
  await setNumber('网格旋转', 0)
  await setNumber('字符旋转', 90)
  const turned = await capture()
  assert.notDeepEqual(turned.data, rotated.data, 'turning a character keeps the original grid centers')
  for (let y = 0; y < 10; y++) {
    for (let x = 0; x < 10; x++) assert.deepEqual(pixel(turned, x + 10, y), pixel(original, y + 10, 9 - x))
  }
  await setNumber('字符旋转', 0)
  await setNumber('字符缩放', 50)
  const smaller = await capture()
  const coverage = ({ data }) => data.filter((_, i) => i % 4 === 0).reduce((sum, channel) => sum + channel, 0)
  assert.ok(coverage(smaller) > 0 && coverage(smaller) < coverage(original))
  await setNumber('字符缩放', 100)
  await setNumber('尺寸', 4)
  await setNumber('长宽比', 0.1)
  const narrow = await capture()
  await setNumber('长宽比', 0.25)
  assert.deepEqual((await capture()).data, narrow.data, 'actual cell width is clamped to one pixel')

  await setNumber('尺寸', 10)
  await setNumber('长宽比', 0.6)
  await setNumber('字符缩放', 200)
  await option('characters', 'blocks')
  await option('sampling', 'center')
  await option('foreground', 'original')
  await option('background', 'transparent')
  await setNumber('Threshold', 50)
  const brightOnly = await capture()
  const invert = section('sampling').getByRole('checkbox', { name: /Invert/i })
  await invert.check()
  const darkOnly = await capture()
  await invert.uncheck()
  await setNumber('Threshold', 0)
  const combined = await capture()
  let intersections = 0
  let crossedBoundary = 0
  // Column 1 is bright. Column 2 is dark and follows it in Repeat order.
  for (let x = 12; x < 15; x++) {
    for (let y = 5; y < 25; y++) {
      if (alphaAt(brightOnly, x, y) === 0) continue
      assert.deepEqual(pixel(brightOnly, x, y), bright)
      crossedBoundary++
      if (alphaAt(darkOnly, x, y) === 0) continue
      intersections++
      assert.deepEqual(pixel(darkOnly, x, y), dark)
      assert.deepEqual(pixel(combined, x, y), bright, 'the bright glyph covers the later dark glyph at their overlap')
    }
  }
  assert.ok(crossedBoundary > 0 && intersections > 0, 'the sample exercises occupied glyph pixels across the cell border')
  await editor.close()
  console.log('PASS: grid offset and rotation, independent character rotation and scale, one-pixel grid width, and bright-over-dark overflow.')
}

async function verifyEqualLightOrder(browser) {
  const editor = await openEditor(browser)
  const { page, button, option, characterMode, fixture, upload, setNumber, previewRaster, section } = editor
  const width = 30, height = 10
  // Keeping only one source row makes the later overlapping glyph unambiguous.
  const file = await fixture('equal-light-grid.png', width, height, [
    ['#604090', 0, 0, width, height], ['#F0D064', 6, 0, 6, height],
  ])
  await upload(file)
  await button(file.name).waitFor()
  await editor.addEffect()
  await characterMode('repeat')
  await option('characters', 'blocks')
  await section('characters').getByRole('radio', { name: 'Smooth', exact: true }).check()
  await setNumber('尺寸', 10)
  await setNumber('字符缩放', 200)
  await option('sampling', 'center')
  await option('foreground', 'original')
  await option('background', 'transparent')
  const capture = () => previewRaster(width, height)
  const early = await capture()
  const invert = section('sampling').getByRole('checkbox', { name: /Invert/i })
  await invert.check()
  const late = await capture()
  await invert.uncheck()
  await setNumber('Threshold', 0)
  const equal = await fixture(file.name, width, height, [['#B0B0B0', 0, 0, width, height]])
  await page.reload()
  await editor.restore(equal)
  const tie = await capture()
  let unequalCoverages = 0
  for (let y = 0; y < height; y++) {
    for (let x = 12; x < 15; x++) {
      const alphaEarly = alphaAt(early, x, y)
      const latePixel = pixel(late, x, y)
      const alphaLate = latePixel[3]
      if (alphaEarly <= 32 || alphaLate <= 32 || !match(latePixel, [96, 64, 144, alphaLate], 8)) continue
      if (Math.abs(alphaEarly - alphaLate) <= 2) continue
      assert.equal(alphaAt(tie, x, y), alphaLate, 'equal-light glyphs use the fixed later grid order')
      unequalCoverages++
    }
  }
  assert.ok(unequalCoverages > 0, 'the tied brightness exercise contains different overlapping glyph coverages')
  await editor.close()
  console.log('PASS: equal-light overlapping glyphs use their fixed grid order.')
}

async function verifySampling(browser) {
  const editor = await openEditor(browser)
  const { button, option, characterMode, fixture, upload, setNumber, previewRaster, section } = editor
  const width = 12, height = 12
  const file = await fixture('samples.png', width, height, [
    ['#D00000', 0, 0, width, height], ['#0010F0', 5, 5, 2, 2], ['#00FF00', 1, 1, 1, 1], ['#100414', 2, 2, 1, 1],
  ])
  await upload(file)
  await button(file.name).waitFor()
  await editor.addEffect()
  await setNumber('尺寸', 12)
  await setNumber('长宽比', 1)
  await option('characters', 'binary')
  await characterMode('repeat')
  await setNumber('Threshold', 100)
  await option('foreground', 'transparent')
  await option('background', 'original')
  const capture = () => previewRaster(width, height)
  const average = [Math.round((208 * 138 + 16) / 144), Math.round((255 + 4 * 16 + 4) / 144), Math.round((240 * 4 + 20) / 144), 255]
  const samples = { center: [0, 16, 240, 255], average, min: [16, 4, 20, 255], max: [0, 255, 0, 255] }
  for (const [kind, expected] of Object.entries(samples)) {
    await option('sampling', kind)
    const output = await capture()
    for (let x = 0; x < width; x++) {
      for (let y = 0; y < height; y++) assert.ok(match(pixel(output, x, y), expected), `${kind} uses one known background color per cell`)
    }
  }
  await option('background', 'palette')
  const palette = section('background').getByRole('combobox', { name: '色板 / Palette', exact: true })
  await palette.click()
  await section('background').getByRole('option', { name: 'Black & Red', exact: true }).click()
  await option('sampling', 'average')
  const quantized = await capture()
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) assert.deepEqual(pixel(quantized, x, y), [255, 0, 0, 255], 'the same nearest color covers every pixel without dithering')
  }
  await option('background', 'transparent')
  await option('foreground', 'original')
  await setNumber('Threshold', 0)
  await option('sampling', 'max')
  const foreground = await capture()
  const present = []
  for (let i = 0; i < foreground.data.length; i += 4) {
    const rgba = [...foreground.data.subarray(i, i + 4)]
    if (rgba[3] === 0) assert.deepEqual(rgba, clear)
    else { present.push(rgba); assert.deepEqual(rgba, samples.max) }
  }
  assert.ok(present.length > 0 && present.length < width * height)
  await option('sampling', 'average')
  await option('background', 'original')
  await characterMode('sequence')
  for (const gamma of [0.1, 4]) {
    await setNumber('Gamma', gamma)
    const output = await capture()
    assert.ok(match(pixel(output, 6, 6), average), 'Gamma influences glyph selection without altering the raw sample color')
  }
  await editor.close()
  console.log('PASS: Center, Average, Min and Max match known input colors; Original is flat per cell and Palette quantizes without dithering.')
}

async function verifyColorCombinations(browser) {
  const editor = await openEditor(browser)
  const { button, section, option, characterMode, fixture, upload, setNumber, previewRaster } = editor
  const width = 12, height = 12
  const file = await fixture('color-combinations.png', width, height, [['#E6E6E6', 0, 0, width, height]])
  await upload(file)
  await button(file.name).waitFor()
  await editor.addEffect()
  await option('characters', 'binary')
  await characterMode('repeat')
  await setNumber('Threshold', 0)
  await setNumber('尺寸', 12)
  await setNumber('长宽比', 1)
  await option('background', 'transparent')
  const glyph = await previewRaster(width, height)
  for (const [side, palette] of [['foreground', 'Black & Red'], ['background', 'Cyanotype']]) {
    await option(side, 'palette')
    await section(side).getByRole('combobox', { name: '色板 / Palette', exact: true }).click()
    await section(side).getByRole('option', { name: palette, exact: true }).click()
  }
  const original = [230, 230, 230, 255]
  const foregroundColors = { solid: white, original, palette: [255, 0, 0, 255], transparent: clear }
  const backgroundColors = { solid: [0, 0, 0, 255], original, palette: [245, 242, 232, 255], transparent: clear }
  for (const [foreground, foregroundColor] of Object.entries(foregroundColors)) {
    await option('foreground', foreground)
    for (const [background, backgroundColor] of Object.entries(backgroundColors)) {
      await option('background', background)
      const output = await previewRaster(width, height)
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          assert.deepEqual(pixel(output, x, y), alphaAt(glyph, x, y) ? foregroundColor : backgroundColor, `${foreground} foreground and ${background} background`)
        }
      }
    }
  }
  await editor.close()
  console.log('PASS: all 16 foreground/background mode combinations use independent, known pixel colors and alpha.')
}

async function verifyAlphaAndDownloads(browser) {
  const editor = await openEditor(browser)
  const { button, option, characterMode, fixture, upload, setNumber, previewRaster, download, decode, page, preview } = editor
  const width = 96, height = 48
  const file = await fixture('alpha.png', width, height, [
    ['#AAAACC80', 32, 0, 16, height], ['#D3CCD1', 48, 0, 48, height],
  ])
  await upload(file)
  await button(file.name).waitFor()
  await editor.addEffect()
  await setNumber('尺寸', 16)
  await setNumber('长宽比', 1)
  await option('characters', 'binary')
  await characterMode('repeat')
  await setNumber('Threshold', 0)
  await option('foreground', 'transparent')
  const preserve = page.getByRole('checkbox', { name: /Preserve Alpha/i })
  assert.equal(await preserve.isChecked(), true)
  const holes = await previewRaster(width, height)
  const png = await download()
  assert.equal(png.subarray(1, 4).toString(), 'PNG')
  assert.deepEqual(await decode(png), holes, 'PNG matches the full-resolution preview')
  const alphaCount = { clear: 0, half: 0, opaque: 0 }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const alpha = alphaAt(holes, x, y)
      if (x < 32) assert.equal(alpha, 0)
      else if (x < 48) {
        assert.ok(alpha === 0 || alpha === 128)
        if (alpha === 128) alphaCount.half++
      } else {
        assert.ok(alpha === 0 || alpha === 255)
        if (alpha === 0) alphaCount.clear++
        else alphaCount.opaque++
      }
    }
  }
  assert.ok(Object.values(alphaCount).every((count) => count > 0), 'each source alpha band generated expected pixels and the foreground cut actual holes')

  await option('foreground', 'solid')
  await option('background', 'transparent')
  const transparentBackground = await previewRaster(width, height)
  for (let x = 48; x < width; x++) {
    for (let y = 0; y < height; y++) {
      assert.deepEqual(pixel(transparentBackground, x, y), alphaAt(holes, x, y) > 0 ? clear : white)
    }
  }
  await option('foreground', 'transparent')
  const entirelyTransparent = await previewRaster(width, height)
  assert.ok(entirelyTransparent.data.every((channel) => channel === 0), 'both sides can be transparent together')
  await option('background', 'solid')
  await preserve.uncheck()
  const expanded = await previewRaster(width, height)
  assert.ok(Array.from({ length: 32 }, (_, x) => alphaAt(expanded, x, 0)).some((value) => value === 255))
  assert.equal(alphaAt(expanded, 32, 0), 255, 'an originally semi-transparent pixel becomes fully opaque')
  await preserve.check()
  assert.deepEqual((await previewRaster(width, height)).data, holes.data)

  const nonPng = await download('jpg')
  assert.deepEqual([...nonPng.subarray(0, 2)], [255, 216])
  const jpeg = await decode(nonPng, 'jpg')
  const webpBytes = await download('webp')
  assert.equal(webpBytes.subarray(8, 12).toString(), 'WEBP')
  const webp = await decode(webpBytes, 'webp')
  for (const result of [jpeg, webp]) assert.deepEqual([result.width, result.height], [width, height])
  let residual = 0
  for (let i = 0; i < holes.data.length; i += 4) {
    assert.equal(webp.data[i + 3], holes.data[i + 3], 'WebP retained the PNG layout and alpha')
    assert.equal(jpeg.data[i + 3], 255)
    residual += Math.abs(jpeg.data[i] - (255 - holes.data[i + 3]))
  }
  assert.ok(residual / (width * height) < 5, 'JPG uses the same drawing composited onto white')
  assert.ok(match(pixel(jpeg, 8, 6), white, 4))
  await button('放大预览').click()
  const bounds = await preview.boundingBox()
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)
  await preview.focus()
  await page.keyboard.down('Space')
  await page.mouse.down()
  await page.mouse.move(bounds.x + bounds.width / 2 + 25, bounds.y + bounds.height / 2 + 13, { steps: 4 })
  await page.mouse.up()
  await page.keyboard.up('Space')
  assert.notEqual((await editor.state()).view.zoom, 1)
  assert.notDeepEqual((await editor.state()).view.pan, { x: 0, y: 0 })
  assert.deepEqual(await download(), png, 'zoom and pan leave fixed output dimensions and pixels intact')
  await editor.close()
  console.log('PASS: transparent input, semi-transparent input, character-shaped cutouts, Preserve Alpha, exact PNG/preview parity, JPG white matte, WebP alpha, and pan/zoom-independent downloads.')
}

const browser = await launchBrowser()
try {
  await verifyGrid(browser)
  await verifyEqualLightOrder(browser)
  await verifySampling(browser)
  await verifyColorCombinations(browser)
  await verifyAlphaAndDownloads(browser)
} finally {
  await browser.close()
}
