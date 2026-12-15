// Run against the production build. Optional first argument: Playwright module URL.
import assert from 'node:assert/strict'
import { launchBrowser } from './v03-browser.mjs'
import { openEditor, pixel } from './v05-browser.mjs'

const presets = [
  'Black & White', 'Black & Red', 'Cyanotype', 'Game Boy', 'Amber Monitor',
  'Green Phosphor', 'CGA', 'Grayscale', 'Commodore 64', 'PICO-8',
]
const redPalette = ['#000000', '#FF0000']
const cyanPalette = ['#003153', '#F5F2E8']
const rgb = (color) => [...Buffer.from(color.slice(1), 'hex'), 255]
const hex = (rgba) => '#' + Buffer.from(rgba.slice(0, 3)).toString('hex').toUpperCase()
const selectLayer = (row) => row.locator('button.layer-select').click()

async function enterHex(input, value) {
  await input.fill(value)
  await input.press('Enter')
  assert.equal(await input.inputValue(), value)
}

function paletteControls(root) {
  const picker = root.getByRole('combobox', { name: '色板 / Palette', exact: true })
  const list = root.getByRole('listbox')
  const options = list.getByRole('option')
  const swatches = root.getByRole('group', { name: '色块', exact: true }).getByRole('button')
  const input = root.getByRole('textbox', { name: '十六进制 / Hex', exact: true })
  const add = root.getByRole('button', { name: '添加颜色', exact: true })
  const remove = root.getByRole('button', { name: '删除颜色', exact: true })
  const pick = root.getByRole('button', { name: '从画布输入取色', exact: true })
  const choose = async (name) => {
    await picker.click()
    await list.getByRole('option', { name, exact: true }).click()
    assert.equal(await picker.getByText(name, { exact: true }).count(), 1)
  }
  const expectColors = async (colors) => {
    await swatches.first().waitFor()
    const labels = colors.map((color, index) => `色块 ${index + 1} ${color}`)
    assert.deepEqual(await swatches.evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label'))), labels)
  }
  const edit = async (index, color) => {
    await swatches.nth(index).click()
    await enterHex(input, color)
  }
  return { picker, options, swatches, input, add, remove, pick, choose, expectColors, edit }
}

async function verifyLayers(browser) {
  const editor = await openEditor(browser)
  const { button, page, rows, selected, state, section, option, characterMode, setNumber, undo, redo } = editor
  const width = 64, height = 48
  const poster = await editor.fixture('blend-poster.png', width, height, [['#4C82B4', 0, 0, width, height]])
  const logo = await editor.fixture('blend-logo.png', 12, 12, [['#F4DA28', 0, 0, 12, 12]])
  const posterColor = rgb('#4C82B4'), fillColor = rgb('#D37552'), logoColor = rgb('#F4DA28')
  const bright = rgb('#FFFFFF')
  const capture = () => editor.previewRaster(width, height)
  const pixelAt = async (x, y) => pixel(await capture(), x, y)
  const layerOrder = async () => (await state()).layers.map((layer) => layer.type ?? layer.image.name)
  const fillWith = async (color) => {
    await characterMode('repeat')
    await setNumber('Threshold', 100)
    await option('foreground', 'transparent')
    await enterHex(section('background').getByRole('textbox', { name: '十六进制 / Hex', exact: true }), color)
  }

  await editor.upload([poster, logo])
  await button(logo.name).waitFor()
  await button(logo.name).click()
  await setNumber('X 位置', 16)
  await setNumber('Y 位置', 16)
  await button(poster.name).click()
  await editor.addEffect()
  await fillWith('#D37552')
  const asciiId = (await selected()).id
  assert.deepEqual(await layerOrder(), [poster.name, 'ascii', logo.name])
  assert.deepEqual(await pixelAt(19, 19), logoColor, 'the opaque logo sits above the ASCII layer')

  // Reference channel results for blending #D37552 over #4C82B4 at full opacity.
  const references = {
    normal: [211, 117, 82], multiply: [63, 60, 58], screen: [224, 187, 204], overlay: [126, 120, 153],
    'soft-light': [117, 125, 161], 'hard-light': [193, 119, 116], 'color-dodge': [255, 240, 255], difference: [135, 13, 98],
  }
  for (const [mode, expected] of Object.entries(references)) {
    await option('composition', mode)
    const actual = await pixelAt(4, 5)
    assert.equal(actual[3], 255)
    assert.ok(expected.every((value, channel) => Math.abs(value - actual[channel]) <= 1), `${mode} rendered ${actual}, expected ${expected}`)
    assert.equal((await selected()).blendMode, mode)
  }
  await option('composition', 'normal')
  await setNumber('不透明度', 50)
  const halfway = await pixelAt(4, 5)
  assert.ok(posterColor.every((channel, i) => Math.abs((channel + fillColor[i]) / 2 - halfway[i]) <= 1))
  await button('隐藏字符画层 2').click()
  assert.deepEqual(await pixelAt(4, 5), posterColor)
  await button('显示字符画层 2').click()
  assert.deepEqual(await pixelAt(4, 5), halfway)
  await setNumber('不透明度', 100)

  await editor.addEffect('抖动 DITHER')
  await page.getByRole('combobox', { name: '色彩模式', exact: true }).selectOption('monochrome')
  await setNumber('色阶数量', 2)
  await setNumber('强度', 0)
  const asciiThenDither = await capture()
  assert.deepEqual(pixel(asciiThenDither, 4, 5), bright)
  assert.deepEqual(pixel(asciiThenDither, 19, 19), logoColor)
  await button('上移字符画层 3').click()
  assert.deepEqual(await layerOrder(), [poster.name, 'ordered-dither', 'ascii', logo.name])
  const ditherThenAscii = await capture()
  assert.deepEqual(pixel(ditherThenAscii, 4, 5), fillColor)
  assert.deepEqual(pixel(ditherThenAscii, 19, 19), logoColor)
  await undo()
  assert.deepEqual((await capture()).data, asciiThenDither.data)
  await redo()
  assert.deepEqual((await capture()).data, ditherThenAscii.data)
  await button('上移字符画层 2').click()
  assert.deepEqual(await layerOrder(), [poster.name, 'ordered-dither', logo.name, 'ascii'])
  assert.deepEqual(await pixelAt(19, 19), fillColor, 'an upper ASCII layer processes the logo')
  await rows.first().dragTo(rows.nth(1))
  assert.deepEqual(await layerOrder(), [poster.name, 'ordered-dither', 'ascii', logo.name])
  assert.deepEqual((await capture()).data, ditherThenAscii.data)

  await selectLayer(rows.nth(1))
  await editor.addEffect()
  assert.notEqual((await selected()).id, asciiId)
  assert.equal((await selected()).parameters.background.color, '#000000')
  await fillWith('#146C7E')
  assert.deepEqual(await pixelAt(4, 5), rgb('#146C7E'))
  assert.equal((await state()).layers.find(({ id }) => id === asciiId).parameters.background.color, '#D37552')
  await button('隐藏字符画层 2').click()
  assert.deepEqual((await capture()).data, ditherThenAscii.data)
  await editor.close()
  console.log('PASS: eight ASCII blend results, opacity, visibility, real multi-image effect scope, Dither reorder and history, and independent ASCII layers.')
}

async function verifyCustom(editor, palette, preset, original, index, changed) {
  const { undo, redo } = editor
  const edited = original.map((color, i) => i === index ? changed : color)
  await palette.expectColors(original)
  assert.equal(await palette.remove.isDisabled(), true)
  await palette.edit(index, changed)
  await palette.expectColors(edited)
  await palette.choose(preset)
  await palette.expectColors(original)
  await palette.choose('Custom')
  await palette.expectColors(edited)
  await palette.add.click()
  await palette.expectColors([...edited, '#FFFFFF'])
  await palette.remove.click()
  await palette.expectColors(edited)
  await undo()
  await palette.expectColors([...edited, '#FFFFFF'])
  await redo()
  await palette.expectColors(edited)

  const reversed = edited.slice().reverse()
  await palette.swatches.nth(0).dragTo(palette.swatches.nth(1))
  await palette.expectColors(reversed)
  await undo()
  await palette.expectColors(edited)
  await redo()
  await palette.expectColors(reversed)
  return reversed
}

async function verifyPalettesAndPicking(browser) {
  const editor = await openEditor(browser)
  const { page, button, rows, preview, option, section, state, characterMode, setNumber, undo, redo } = editor
  const width = 96, height = 48
  const poster = await editor.fixture('color-poster.png', width, height, [
    ['#29384C', 0, 0, width, height], ['#EEEEEE', 48, 0, 48, height],
  ])
  const logo = await editor.fixture('color-logo.png', 12, 12, [['#CC55FF', 0, 0, 12, 12]])
  const foreground = paletteControls(section('foreground'))
  const background = paletteControls(section('background'))
  await editor.upload([poster, logo])
  await button(logo.name).waitFor()
  await button(logo.name).click()
  await setNumber('X 位置', 66)
  await setNumber('Y 位置', 8)
  await button(poster.name).click()
  await editor.addEffect('抖动 DITHER')
  await page.getByRole('combobox', { name: '色彩模式', exact: true }).selectOption('palette')
  await paletteControls(page).choose('Cyanotype')
  await setNumber('强度', 0)
  await editor.addEffect()
  await characterMode('repeat')
  await option('characters', 'binary')
  await setNumber('Threshold', 0)

  const nativeColor = section('foreground').getByLabel('固定颜色 / Solid color', { exact: true })
  const solidColor = async () => (await editor.selected()).parameters.foreground.color
  for (const color of ['#423456', '#314050', '#2468A0']) {
    await nativeColor.evaluate((input, value) => {
      input.value = value
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }, color)
    assert.equal(await solidColor(), '#FFFFFF', 'moving the native picker does not add history entries')
  }
  await nativeColor.dispatchEvent('change')
  assert.equal(await solidColor(), '#2468A0')
  await undo()
  assert.equal(await nativeColor.inputValue(), '#ffffff')
  await redo()
  assert.equal(await solidColor(), '#2468A0')
  assert.equal(await nativeColor.inputValue(), '#2468a0')

  const configure = async (side, palette, preset, solid) => {
    await enterHex(palette.input, solid)
    for (const mode of ['original', 'transparent']) {
      await option(side, mode)
      assert.equal(await palette.input.count(), 0)
      assert.equal(await palette.picker.count(), 0)
    }
    await option(side, 'palette')
    await palette.picker.click()
    assert.deepEqual(await palette.options.allTextContents(), presets)
    await palette.picker.press('Escape')
    await palette.choose(preset)
    await option(side, 'solid')
    assert.equal(await palette.input.inputValue(), solid)
    assert.equal(await palette.picker.count(), 0)
    await option(side, 'palette')
    assert.equal(await palette.picker.getByText(preset, { exact: true }).count(), 1)
  }
  await configure('foreground', foreground, 'Black & Red', '#AAF051')
  await configure('background', background, 'Cyanotype', '#1B2849')
  const output = await editor.previewRaster(width, height)
  const rendered = new Set()
  for (let y = 26; y < 42; y++) {
    for (let x = 55; x < 80; x++) rendered.add(hex(pixel(output, x, y)))
  }
  assert.deepEqual([...rendered].sort(), ['#F5F2E8', '#FF0000'], 'both palette choices contribute flat, undithered colors in bright cells')

  const foregroundCustom = await verifyCustom(editor, foreground, 'Black & Red', redPalette, 1, '#C84178')
  await background.expectColors(cyanPalette)
  const backgroundCustom = await verifyCustom(editor, background, 'Cyanotype', cyanPalette, 0, '#556677')
  await foreground.expectColors(foregroundCustom)
  await selectLayer(rows.nth(2))
  await selectLayer(rows.nth(1))
  await foreground.expectColors(foregroundCustom)
  await background.expectColors(backgroundCustom)

  const original = await editor.download()
  const originalRaster = await editor.decode(original)
  const brightPoint = [70, 12], darkPoint = [22, 14]
  assert.deepEqual(pixel(originalRaster, ...brightPoint), rgb('#CC55FF'))
  await button('放大预览').click()
  await button('放大预览').click()
  const zoom = 1.25 ** 2
  const pan = [38, -19]
  const screenPoint = async ([x, y], offset = pan) => {
    const bounds = await preview.boundingBox()
    return [bounds.x + bounds.width / 2 + (x + 0.5 - width / 2) * zoom + offset[0],
      bounds.y + bounds.height / 2 + (y + 0.5 - height / 2) * zoom + offset[1]]
  }
  const onScreen = async (point) => preview.evaluate((canvas, [x, y]) => {
    const bounds = canvas.getBoundingClientRect()
    return Array.from(canvas.getContext('2d').getImageData(
      Math.floor((x - bounds.x) * canvas.width / bounds.width), Math.floor((y - bounds.y) * canvas.height / bounds.height), 1, 1,
    ).data)
  }, await screenPoint(point))
  const center = await screenPoint([48, 24], [0, 0])
  await preview.focus()
  await page.keyboard.down('Space')
  await page.mouse.move(...center)
  await page.mouse.down()
  await page.mouse.move(center[0] + pan[0], center[1] + pan[1], { steps: 4 })
  await page.mouse.up()
  await page.keyboard.up('Space')
  await editor.settle()
  assert.deepEqual(await onScreen(brightPoint), rgb('#CC55FF'))

  const frontStatus = page.getByText('点击可见像素，从字符画输入为前景取色', { exact: true })
  const backStatus = page.getByText('点击可见像素，从字符画输入为背景取色', { exact: true })
  const unchangedStack = (await state()).layers.map(({ id, visible }) => ({ id, visible }))
  const startPick = async (palette, index, status) => {
    await palette.swatches.nth(index).click()
    await palette.pick.click()
    await status.waitFor()
    await editor.settle()
    assert.deepEqual((await state()).layers.map(({ id, visible }) => ({ id, visible })), unchangedStack)
  }
  await foreground.edit(0, '#0C72EA')
  await undo()
  await startPick(foreground, 0, frontStatus)
  assert.deepEqual(await onScreen(brightPoint), rgb(cyanPalette[1]), 'eyedropper includes Dither below ASCII and excludes the upper logo')
  assert.deepEqual(await editor.download(), original, 'export stays on the full composition during picking')
  await page.keyboard.press('Escape')
  await frontStatus.waitFor({ state: 'hidden' })
  await foreground.expectColors(foregroundCustom)
  assert.equal(await button('↷ 重做').isEnabled(), true)
  await redo()
  await foreground.expectColors(['#0C72EA', foregroundCustom[1]])
  await undo()

  await startPick(foreground, 0, frontStatus)
  await page.mouse.click(...await screenPoint(brightPoint))
  await frontStatus.waitFor({ state: 'hidden' })
  const pickedForeground = [cyanPalette[1], foregroundCustom[1]]
  await foreground.expectColors(pickedForeground)
  await background.expectColors(backgroundCustom)
  await undo()
  await foreground.expectColors(foregroundCustom)
  await redo()
  await foreground.expectColors(pickedForeground)

  await startPick(background, 1, backStatus)
  assert.deepEqual(await onScreen(darkPoint), rgb(cyanPalette[0]))
  await page.getByRole('button', { name: /^取消/ }).click()
  await backStatus.waitFor({ state: 'hidden' })
  await background.expectColors(backgroundCustom)
  await startPick(background, 1, backStatus)
  await page.mouse.click(...await screenPoint(darkPoint))
  await backStatus.waitFor({ state: 'hidden' })
  const pickedBackground = [backgroundCustom[0], cyanPalette[0]]
  await background.expectColors(pickedBackground)
  await foreground.expectColors(pickedForeground)
  await undo()
  await background.expectColors(backgroundCustom)
  await redo()
  await background.expectColors(pickedBackground)
  await editor.settle()
  assert.deepEqual(await onScreen(brightPoint), rgb('#CC55FF'), 'the full preview returns after picking')

  const beforeRefresh = await state()
  const finalPng = await editor.download()
  await page.reload()
  await foreground.expectColors(pickedForeground)
  await background.expectColors(pickedBackground)
  assert.equal(await button('导出图像 ↗').isDisabled(), true)
  await editor.restore(logo)
  assert.equal(await button('导出图像 ↗').isDisabled(), true)
  await editor.restore(poster)
  assert.deepEqual(await state(), beforeRefresh)
  assert.deepEqual(await editor.download(), finalPng)
  await editor.close()
  console.log('PASS: both palette banks and all ten presets, per-side mode memory, native color picker history, Custom edits/add/remove/drag/history, independent zoomed picks and cancellation, and exact multi-image restoration.')
}

async function verifyLegacyDocument(browser) {
  const editor = await openEditor(browser)
  const { page, button, selected } = editor
  const width = 32, height = 16
  const legacy = await editor.fixture('v04-poster.png', width, height, [['#102030', 0, 0, 16, 16], ['#FFF8E8', 16, 0, 8, 16]])
  const transform = { x: 0, y: 0, scale: 1 }
  const tone = { levels: 4, strength: 100, bias: 0 }
  const pattern = {
    kind: 'bayer', scale: 2, rotation: 0, aspect: 1, offsetX: 0, offsetY: 0, invert: false,
    matrix: 4, blockSize: 2, spread: 0, spacing: 8, profile: 'linear', hatchSpacing: 8, angle: 90,
    balance: 50, armLength: 75, thickness: 30, roundness: 0, arrangement: 'grid', dotRoundness: 100,
    clusterSize: 4, waveform: 'sine', amplitude: 50, frequency: 1, waveSpacing: 8, phase: 0, phaseShift: 0,
  }
  const composition = { visible: true, opacity: 1, blendMode: 'normal' }
  const v04 = {
    version: 2, canvas: { width, height }, selectedLayerId: 'v04-dither',
    view: { zoom: 1, pan: { x: 0, y: 0 } }, exportSettings: { format: 'png', quality: 0.92 },
    layers: [
      { ...composition, kind: 'image', id: 'v04-image', transform, initialTransform: transform,
        image: { name: legacy.name, format: 'png', width, height, originalWidth: width, originalHeight: height } },
      { ...composition, kind: 'effect', id: 'v04-dither', type: 'ordered-dither', parameters: {
        a: pattern, b: pattern, dual: false, mix: 50, mode: 'palette', rgb: tone, mono: tone, linked: true,
        red: tone, green: tone, blue: tone, gamma: 1, palette: 'Custom', custom: ['#003153', '#F5F2E8'],
        paletteStrength: 0, paletteBias: 0, jitter: 0, noise: 0, distortion: 0, frequency: 1, complexity: 3, seed: 0,
      } },
    ],
  }
  await page.evaluate((saved) => localStorage.setItem('theShadrr.editor.v2', JSON.stringify(saved)), v04)
  await page.reload()
  assert.equal(await button('导出图像 ↗').isDisabled(), true)
  await editor.restore(legacy)
  const palette = paletteControls(page)
  await palette.expectColors(cyanPalette)
  assert.deepEqual((await selected()).parameters, v04.layers[1].parameters)
  const png = await editor.download()
  const raster = await editor.decode(png)
  assert.deepEqual([raster.width, raster.height], [width, height])
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      assert.deepEqual(pixel(raster, x, y), x < 16 ? rgb(cyanPalette[0]) : x < 24 ? rgb(cyanPalette[1]) : [0, 0, 0, 0])
    }
  }
  await editor.addEffect()
  await editor.undo()
  assert.deepEqual(await editor.download(), png, 'undoing the new ASCII layer returns the legacy output')
  await editor.close()
  console.log('PASS: a saved v0.4 Custom Dither document restores its source, parameters and expected RGBA, and accepts an undoable ASCII layer.')
}

const browser = await launchBrowser()
try {
  await verifyLayers(browser)
  await verifyPalettesAndPicking(browser)
  await verifyLegacyDocument(browser)
} finally {
  await browser.close()
}
