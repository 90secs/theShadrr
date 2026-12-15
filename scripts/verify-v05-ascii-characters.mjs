// Run against the production build. Optional first argument: Playwright module URL.
import assert from 'node:assert/strict'
import { launchBrowser } from './v03-browser.mjs'
import { openEditor, pixel } from './v05-browser.mjs'

const characterSets = {
  classic: ' .:-=+*#%@',
  extended: " .'`^\",:;Il!i><~+_-?][}{1)(|\\/tfjrxnuvczXYUJCLQ0OZmwqpdbkhao*#MW&8%B@$",
  binary: '01',
  numeric: '0123456789',
  symbols: '!@#$%^&*()_+-=[]{}<>?/',
  minimal: ' .+X#',
  blocks: ' ░▒▓█',
}
const white = [255, 255, 255, 255]
const black = [0, 0, 0, 255]
const readGlyphs = (glyphs) => glyphs.evaluateAll((nodes) => nodes.map((canvas) => {
  const { width, height } = canvas
  const pixels = canvas.getContext('2d').getImageData(0, 0, width, height).data
  return { character: canvas.dataset.character, width, height, mask: Array.from(pixels).filter((_, i) => i % 4 === 3) }
}))
const mask = (raster, x, y, width, height) => Array.from({ length: width * height }, (_, i) => pixel(raster, x + (i % width), y + Math.floor(i / width))[0])
const browser = await launchBrowser()

try {
  const editor = await openEditor(browser, { width: 1024, height: 880 })
  const { page, button, section, number, slider, fixture, upload, selected, setNumber, undo, redo, option, characterMode: mode } = editor
  const characters = section('characters')
  const glyphs = characters.locator('canvas[data-character]')
  const outline = () => readGlyphs(glyphs)
  const guideOrder = async () => (await outline()).map(({ character }) => character).join('')
  const invert = section('sampling').getByRole('checkbox', { name: /Invert/i })

  const gray = [0, 20, 60, 127, 128, 200, 238, 255, 0, 20, 127, 255]
  const base = await fixture('character-mapping.png', 72, 60,
    gray.map((value, column) => [`rgb(${value} ${value} ${value})`, column * 6, 0, 6, 60]))
  await upload(base)
  await button(base.name).waitFor()
  await button('＋ 添加效果').click()
  const menu = await page.locator('#effect-menu button').allTextContents()
  const ditherIndex = menu.findIndex((name) => name.trim() === '抖动 DITHER')
  assert.ok(ditherIndex >= 0)
  assert.equal(menu[ditherIndex + 1].trim(), '字符画 ASCII')
  await button('字符画 ASCII').click()
  const defaultLayer = await selected()
  assert.equal(defaultLayer.type, 'ascii')
  assert.deepEqual(defaultLayer.parameters, {
    characterSet: 'classic', style: 'pixel', mode: 'density', gamma: 1, levels: 10,
    seed: 0, threshold: 50, invert: false, size: 16, aspect: 0.6, characterScale: 100,
    rotation: 0, characterRotation: 0, offsetX: 0, offsetY: 0, sampling: 'average',
    foreground: { mode: 'solid', color: '#FFFFFF', palette: 'Black & White', custom: [] },
    background: { mode: 'solid', color: '#000000', palette: 'Black & White', custom: [] },
    preserveAlpha: true,
  })
  for (const name of ['characters', 'grid', 'sampling', 'foreground', 'background', 'composition']) {
    assert.equal(await section(name).locator('[aria-expanded]').first().getAttribute('aria-expanded'), 'true')
  }
  assert.equal(await button('重置本层参数').isVisible(), true)
  assert.equal(await page.evaluate(() => document.body.scrollWidth <= innerWidth), true)
  assert.equal(await number('Gamma').isVisible(), true)
  assert.equal(await number('Levels').isVisible(), true)
  assert.equal(await number('Seed').isVisible(), false)
  assert.equal(await number('Threshold').isVisible(), false)
  const defaultPixels = await editor.previewRaster(72, 60)
  const defaultColors = new Set()
  for (let i = 0; i < defaultPixels.data.length; i += 4) defaultColors.add(defaultPixels.data.subarray(i, i + 4).join(','))
  assert.deepEqual(defaultColors, new Set([black.join(','), white.join(',')]), 'default preview draws white pixel glyphs over black')

  await mode('sequence')
  const set = (value) => option('characters', value)
  const style = (value) => characters.getByRole('radio', { name: new RegExp(value, 'i') }).check()
  const capture = () => editor.previewRaster(72, 60)
  for (const font of ['pixel', 'smooth']) {
    await style(font)
    for (const setName of ['classic', 'extended', 'binary', 'numeric', 'symbols', 'minimal', 'blocks']) {
      await set(setName)
      const guide = await outline()
      const order = guide.map(({ character }) => character).join('')
      if (setName === 'extended') {
        assert.equal(order.charAt(0), ' ')
        assert.ok(65 <= order.length && order.length <= 75)
        assert.equal(new Set(order).size, order.length)
        assert.ok(await glyphs.evaluateAll((items) => new Set(items.map((item) => item.getBoundingClientRect().top)).size > 1), 'Extended guide wraps in the desktop panel')
      }
      assert.equal(order, characterSets[setName])
      const [width, height] = font === 'pixel' ? [6, 10] : [24, 40]
      assert.ok(guide.every((glyph) => glyph.width === width && glyph.height === height), `${font} ${setName} is monospaced`)
      for (const { character, mask } of guide) {
        assert.equal(mask.some((value) => value > 0), character !== ' ', `${font} ${setName}: ${JSON.stringify(character)} has the expected coverage`)
        if (font === 'pixel') assert.ok(mask.every((value) => value === 0 || value === 255))
      }
      if (font === 'smooth') assert.ok(guide.some(({ mask }) => mask.some((value) => value > 0 && value < 255)), `${setName} has antialiased glyphs`)
    }
  }
  assert.equal(await guideOrder(), characterSets.blocks)
  await set('classic')
  await setNumber('Levels', 4)
  assert.equal(await guideOrder(), ' -*@', 'Levels preserves both ends and samples equal index steps')
  await invert.check()
  assert.equal(await guideOrder(), '@*- ')
  await invert.uncheck()
  await mode('density')
  await set('minimal')
  await set('classic')
  for (const font of ['pixel', 'smooth']) {
    await style(font)
    const coverage = (await outline()).map(({ mask }) => mask.reduce((sum, alpha) => sum + alpha, 0))
    assert.deepEqual(coverage, coverage.slice().sort((a, b) => a - b), `${font} density follows actual glyph coverage`)
  }
  await style('pixel')
  await mode('sequence')
  await setNumber('尺寸', 10)
  await setNumber('Levels', 2)
  const sequence = await capture()
  const darkMask = mask(sequence, 18, 0, 6, 10)
  const brightMask = mask(sequence, 24, 0, 6, 10)
  assert.ok(darkMask.every((value) => value === 0))
  assert.deepEqual(brightMask, (await outline())[1].mask, 'gray 128 selects the high glyph while gray 127 selects the low glyph')
  await setNumber('Gamma', 2)
  assert.deepEqual(mask(await capture(), 18, 0, 6, 10), brightMask, 'Gamma brightens the selection for the same gray input')
  await invert.check()
  assert.deepEqual(mask(await capture(), 18, 0, 6, 10), darkMask)
  await invert.uncheck()
  await set('binary')
  assert.equal(await number('Levels').isVisible(), false)
  assert.equal((await selected()).parameters.levels, 2)
  await mode('random')
  assert.equal(await number('Gamma').isVisible(), false)
  assert.equal(await number('Seed').isVisible(), true)
  assert.equal(await number('Threshold').isVisible(), true)
  await setNumber('Seed', 1729)
  await setNumber('Threshold', 0)
  const allRandom = await capture()
  await setNumber('Threshold', 50)
  const brightRandom = await capture()
  await invert.check()
  const darkRandom = await capture()
  for (let row = 0; row < 6; row++) {
    for (let col = 0; col < gray.length; col++) {
      const expected = mask(allRandom, 6 * col, 10 * row, 6, 10)
      assert.ok(expected.some((value) => value > 0))
      const visible = gray[col] >= 128 ? brightRandom : darkRandom
      const hidden = gray[col] >= 128 ? darkRandom : brightRandom
      assert.deepEqual(mask(visible, 6 * col, 10 * row, 6, 10), expected, 'threshold and invert preserve the assigned glyph')
      assert.deepEqual(mask(hidden, 6 * col, 10 * row, 6, 10), darkMask)
    }
  }
  await invert.uncheck()
  await setNumber('Threshold', 100)
  const whiteOnly = await capture()
  for (let col = 0; col < gray.length; col++) {
    assert.deepEqual(mask(whiteOnly, col * 6, 0, 6, 10), gray[col] === 255 ? mask(allRandom, col * 6, 0, 6, 10) : darkMask)
  }
  await setNumber('Threshold', 0)
  assert.deepEqual((await capture()).data, allRandom.data)
  await button(/骰子|更换种子/).click()
  const randomWithNewSeed = await capture()
  assert.notEqual((await selected()).parameters.seed, 1729)
  assert.notDeepEqual(randomWithNewSeed.data, allRandom.data)
  await undo()
  assert.equal((await selected()).parameters.seed, 1729)
  assert.deepEqual((await capture()).data, allRandom.data)
  await redo()
  assert.deepEqual((await capture()).data, randomWithNewSeed.data)
  console.log('PASS: default ASCII, seven monospaced character sets, Pixel/Smooth guide, Density/Sequence, Gamma, Levels, invert, Random thresholds and seed history.')

  await setNumber('尺寸', 128)
  await setNumber('尺寸', 129, 128)
  await setNumber('尺寸', 4)
  await setNumber('长宽比', 0.1)
  await setNumber('长宽比', 0.09, 0.1)
  await setNumber('长宽比', 4)
  await setNumber('字符缩放', 10)
  await setNumber('字符缩放', 200)
  await setNumber('网格旋转', 360)
  await setNumber('字符旋转', 360)
  await setNumber('X 偏移', -512)
  await setNumber('Y 偏移', 512)
  const originalSize = (await selected()).parameters.size
  await slider('尺寸').press('ArrowRight')
  assert.ok((await selected()).parameters.size > originalSize)
  await undo()
  assert.equal((await selected()).parameters.size, originalSize)
  const field = number('尺寸')
  await field.scrollIntoViewIfNeeded()
  const box = await field.boundingBox()
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 38, y, { steps: 6 })
  await page.mouse.up()
  const dragged = (await selected()).parameters
  assert.notEqual(dragged.size, originalSize)
  await undo()
  assert.equal((await selected()).parameters.size, originalSize)
  await redo()
  assert.deepEqual((await selected()).parameters, dragged)
  await button('重置本层参数').click()
  assert.deepEqual(await selected(), defaultLayer)
  await undo()
  assert.deepEqual((await selected()).parameters, dragged)

  const gridToggle = section('grid').locator('button[aria-expanded]').first()
  await gridToggle.click()
  await editor.addEffect('抖动 DITHER')
  assert.equal(await button('图案 A').getAttribute('aria-expanded'), 'true')
  await editor.addEffect()
  assert.equal(await gridToggle.getAttribute('aria-expanded'), 'false')
  assert.deepEqual((await selected()).parameters, defaultLayer.parameters, 'new ASCII parameters are independent')
  await page.reload()
  assert.equal(await gridToggle.getAttribute('aria-expanded'), 'false')
  await editor.restore(base)
  assert.equal(await page.evaluate(() => document.body.scrollWidth <= innerWidth), true)
  await editor.close()
  console.log('PASS: 1024px panel, grid ranges, numeric keyboard and drag, reset history, separate Dither sections, and cross-layer ASCII collapse memory.')

  const repeatEditor = await openEditor(browser)
  const repeating = await repeatEditor.fixture('repeat.png', 18, 20, [
    ['#FFFFFF', 0, 0, 18, 20], ['#202020', 6, 0, 6, 10],
  ])
  await repeatEditor.upload(repeating)
  await repeatEditor.button(repeating.name).waitFor()
  await repeatEditor.addEffect()
  const repeatCharacters = repeatEditor.section('characters')
  await repeatEditor.option('characters', 'binary')
  await repeatEditor.characterMode('repeat')
  await repeatEditor.setNumber('尺寸', 10)
  assert.equal(await repeatEditor.number('Seed').isVisible(), false)
  assert.equal(await repeatEditor.number('Gamma').isVisible(), false)
  const repeatGuide = await readGlyphs(repeatCharacters.locator('canvas[data-character]'))
  const repeatOutput = await repeatEditor.previewRaster(18, 20)
  for (let index = 0; index < 6; index++) {
    const expected = index === 1 ? darkMask : repeatGuide[index % 2].mask
    assert.deepEqual(mask(repeatOutput, (index % 3) * 6, Math.floor(index / 3) * 10, 6, 10), expected, `Repeat cell ${index} retains its place in the sequence`)
  }
  await repeatEditor.close()
  console.log('PASS: Repeat advances through hidden cells and continues across an odd-width row.')

  const smooth = await openEditor(browser)
  const smoothFile = await smooth.fixture('smooth-guide.png', 48, 40, [['#FFFFFF', 0, 0, 48, 40]])
  await smooth.upload(smoothFile)
  await smooth.button(smoothFile.name).waitFor()
  await smooth.addEffect()
  await smooth.option('characters', 'binary')
  await smooth.characterMode('repeat')
  await smooth.setNumber('尺寸', 40)
  const smoothCharacters = smooth.section('characters')
  await smoothCharacters.getByRole('radio', { name: 'Smooth' }).check()
  const smoothGuide = await readGlyphs(smoothCharacters.locator('canvas[data-character]'))
  const smoothRaster = await smooth.previewRaster(48, 40)
  for (let i = 0; i < smoothGuide.length; i++) {
    const actual = mask(smoothRaster, i * 24, 0, 24, 40)
    const expected = smoothGuide[i].mask
    assert.ok(actual.every((value, index) => Math.abs(value - expected[index]) <= 1), 'Smooth uses the same antialiased mask in the guide and rendered preview')
  }
  await smooth.close()
  console.log('PASS: Smooth guide masks match rendered antialiasing at the atlas size.')
} finally {
  await browser.close()
}
