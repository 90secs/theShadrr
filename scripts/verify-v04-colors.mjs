// Run against Vite production preview. Optional first argument: Playwright module URL.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { launchBrowser, previewUrl } from './v03-browser.mjs'

// Reference values from the v0.4 specification in display order.
const palettes = {
  'Black & White': '000000 FFFFFF',
  'Black & Red': '000000 FF0000',
  Cyanotype: '003153 F5F2E8',
  'Game Boy': '0F380F 306230 8BAC0F 9BBC0F',
  'Amber Monitor': '190D00 754000 D98A00 FFC04A',
  'Green Phosphor': '001409 006B35 00BF62 9CFFAD',
  CGA: '000000 55FFFF FF55FF FFFFFF',
  Grayscale: '000000 242424 494949 6D6D6D 929292 B6B6B6 DBDBDB FFFFFF',
  'Commodore 64': '000000 FFFFFF 813338 75CEC8 8E3C97 56AC4D 2E2C9B EDF171 8E5029 553800 C46C71 4A4A4A 7B7B7B A9FF9F 706DEB B2B2B2',
  'PICO-8': '000000 1D2B53 7E2553 008751 AB5236 5F574F C2C3C7 FFF1E8 FF004D FFA300 FFEC27 00E436 29ADFF 83769C FF77A8 FFCCAA',
}
const swatches = (name) => palettes[name].split(' ').map((value) => `#${value}`)
const atlas = Object.keys(palettes).flatMap(swatches)
const hex = (color) => '#' + Buffer.from(color.slice(0, 3)).toString('hex').toUpperCase()
const pixel = ({ width, pixels }, x, y) => pixels.slice((y * width + x) * 4, (y * width + x) * 4 + 4)
const mapped = (raster, x, y) => hex(pixel(raster, x, y))
const patternedColumns = (raster) => Array.from({ length: raster.width }, (_, x) => x).filter((x) =>
  Array.from({ length: 8 }, (_, y) => mapped(raster, x, y)).some((value) => value !== mapped(raster, x, 0))).length

const browser = await launchBrowser()

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } })
  page.setDefaultTimeout(8000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(previewUrl)
  assert.equal(await page.evaluate(() => Boolean(document.createElement('canvas').getContext('webgl2'))), true)

  const fixtures = await page.evaluate(({ atlas }) => {
    const fixture = (name, width, height, paint) => {
      const canvas = Object.assign(document.createElement('canvas'), { width, height })
      paint(canvas.getContext('2d'))
      return { name, base64: canvas.toDataURL().split(',')[1] }
    }
    return [
      fixture('gradient.png', 256, 96, (context) => {
        for (let x = 0; x < 256; x++) {
          context.fillStyle = `rgb(${x} ${x} ${x})`
          context.fillRect(x, 0, 1, 32)
        }
        context.fillStyle = '#345678'
        context.fillRect(0, 32, 256, 32)
        atlas.forEach((value, index) => {
          context.fillStyle = value
          context.fillRect(index * 4, 32, 4, 32)
        })
        for (const [x, color] of [[0, '#00FF80'], [64, '#FF0080'], [128, '#FF000080']]) {
          context.fillStyle = color
          context.fillRect(x, 64, 64, 32)
        }
      }),
      fixture('input.png', 256, 144, (context) => {
        context.fillStyle = '#142040'
        context.fillRect(0, 0, 256, 144)
        context.fillStyle = '#ADC4DA'
        context.fillRect(48, 22, 16, 20)
      }),
      fixture('logo.png', 12, 12, (context) => {
        context.fillStyle = '#F4DA28'
        context.fillRect(0, 0, 12, 12)
      }),
    ]
  }, { atlas })
  const [gradient, inputImage, logo] = fixtures.map(({ name, base64 }) => ({ name, mimeType: 'image/png', buffer: Buffer.from(base64, 'base64') }))
  const button = (name) => page.getByRole('button', { name, exact: true })
  const number = (name, root = page) => root.getByRole('spinbutton', { name, exact: true })
  const region = (name) => page.getByRole('region', { name, exact: true })
  const color = region('颜色')
  const adjustments = region('调整')
  const mode = color.getByRole('combobox', { name: '色彩模式', exact: true })
  const link = color.getByRole('checkbox', { name: 'RGB 联动', exact: true })
  const palette = color.getByRole('combobox', { name: '色板 / Palette', exact: true })
  const option = (name) => color.getByRole('option', { name, exact: true })
  const swatchGroup = color.getByRole('group', { name: '色块', exact: true })
  const swatch = (index, value) => swatchGroup.getByRole('button', { name: `色块 ${index} ${value}`, exact: true })
  const colorInput = color.getByRole('textbox', { name: '十六进制 / Hex', exact: true })
  const channel = (name, root = color) => root.getByRole('button', { name, exact: true })
  const levels = number('色阶数量', color)
  const strength = number('强度', adjustments)
  const bias = number('阈值偏移', adjustments)
  const gamma = number('Gamma', adjustments)
  const undo = button('↶ 撤销')
  const redo = button('↷ 重做')
  const reset = button('重置本层参数')
  const addColor = button('添加颜色')
  const deleteColor = button('删除颜色')
  const eyedropper = button('从画布输入取色')
  const preview = page.locator('canvas.image-preview')
  const rows = page.getByRole('list', { name: '图层从前到后' }).getByRole('listitem')
  const chooseLayer = (row) => row.locator('button.layer-select').click()
  const upload = (files) => page.getByLabel('选择本地图片', { exact: true }).setInputFiles(files)
  const addDither = async () => {
    await button('＋ 添加效果').click()
    await button('抖动 DITHER').click()
    await mode.waitFor()
  }
  const setNumber = async (field, value) => {
    await field.fill(String(value))
    await field.press('Enter')
    assert.equal(Number(await field.inputValue()), value)
  }
  const selectPalette = async (name) => {
    await palette.click()
    await option(name).click()
    assert.equal(await palette.getByText(name, { exact: true }).count(), 1)
  }
  const expectSwatches = async (colors) => {
    assert.equal(await swatchGroup.getByRole('button').count(), colors.length)
    for (const [index, value] of colors.entries()) await swatch(index + 1, value).waitFor()
  }
  const editColor = async (index, previous, next) => {
    await swatch(index, previous).click()
    await colorInput.fill(next)
    await colorInput.press('Enter')
    await swatch(index, next).waitFor()
  }
  const settle = async () => {
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    await page.locator('.canvas-space[aria-busy="false"]').waitFor()
  }
  const download = async () => {
    await settle()
    const exportToggle = button('导出图像 ↗')
    await exportToggle.click()
    const [file] = await Promise.all([
      page.waitForEvent('download', { timeout: 30000 }),
      button('下载图片').click(),
    ])
    assert.equal(await file.failure(), null)
    const bytes = await readFile(await file.path())
    await exportToggle.click()
    return bytes
  }
  const rasterize = (png) => page.evaluate(async (base64) => {
    const image = new Image()
    image.src = `data:image/png;base64,${base64}`
    await image.decode()
    const { width, height } = image
    const canvas = Object.assign(document.createElement('canvas'), { width, height })
    const context = canvas.getContext('2d')
    context.drawImage(image, 0, 0)
    return { width, height, pixels: Array.from(context.getImageData(0, 0, width, height).data) }
  }, png.toString('base64'))
  const capture = async () => rasterize(await download())
  const capturePreview = async (width, height) => {
    await settle()
    const bounds = await preview.boundingBox()
    const viewport = page.viewportSize()
    // Align the centered image with whole canvas pixels for the color check.
    const extraWidth = Math.round(bounds.width - width) % 2
    const extraHeight = Math.round(bounds.height - height) % 2
    if (extraWidth || extraHeight) {
      await page.setViewportSize({ width: viewport.width + extraWidth, height: viewport.height + extraHeight })
      await settle()
    }
    return preview.evaluate((canvas, { width, height }) => {
      const x = Math.round((canvas.width - width) / 2)
      const y = Math.round((canvas.height - height) / 2)
      const context = canvas.getContext('2d')
      return { width, height, pixels: Array.from(context.getImageData(x, y, width, height).data) }
    }, { width, height })
  }
  const captureGradient = () => capturePreview(256, 96)
  const canvasPoint = async (x, y, width, height, zoom = 1, pan = [0, 0]) => {
    const bounds = await preview.boundingBox()
    assert.ok(bounds.width >= width + 48 && bounds.height >= height + 48, 'the verification images fit in the preview at 100%')
    return [bounds.x + bounds.width / 2 + (x + 0.5 - width / 2) * zoom + pan[0],
      bounds.y + bounds.height / 2 + (y + 0.5 - height / 2) * zoom + pan[1]]
  }
  const previewPixel = async (point) => preview.evaluate((canvas, [x, y]) => {
    const bounds = canvas.getBoundingClientRect()
    const context = canvas.getContext('2d')
    return Array.from(context.getImageData(Math.floor((x - bounds.x) * canvas.width / bounds.width),
      Math.floor((y - bounds.y) * canvas.height / bounds.height), 1, 1).data)
  }, point)

  await upload(gradient)
  await button('gradient.png').waitFor()
  await addDither()
  assert.equal(await mode.inputValue(), 'color')
  assert.equal(await link.isChecked(), true)
  assert.equal(Number(await levels.inputValue()), 4)
  assert.equal(Number(await strength.inputValue()), 100)
  assert.equal(Number(await gamma.inputValue()), 1)

  await mode.selectOption('monochrome')
  assert.equal(await link.isVisible(), false)
  await setNumber(levels, 32)
  await setNumber(levels, 2)
  await setNumber(strength, 0)
  const noDither = await captureGradient()
  assert.equal(patternedColumns(noDither), 0)
  assert.deepEqual([mapped(noDither, 127, 12), mapped(noDither, 128, 12)], ['#000000', '#FFFFFF'])
  assert.deepEqual([mapped(noDither, 16, 80), mapped(noDither, 80, 80)], ['#FFFFFF', '#000000'], 'monochrome uses the old luminance weights')
  await setNumber(gamma, 2)
  const gammaAdjusted = await captureGradient()
  assert.equal(patternedColumns(gammaAdjusted), 0)
  assert.deepEqual([mapped(gammaAdjusted, 60, 12), mapped(gammaAdjusted, 100, 12)], ['#000000', '#FFFFFF'], 'Gamma brightens the input before the two-level quantization decision')
  await setNumber(gamma, 4)
  await setNumber(gamma, 0.1)
  await setNumber(gamma, 1)
  await setNumber(strength, 100)
  const standard = await captureGradient()
  const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]
  for (const x of [31, 89, 156, 228]) {
    for (let y = 0; y < 8; y++) {
      const threshold = (bayer[(Math.floor(y / 2) % 4) * 4 + (Math.floor(x / 2) % 4)] + 0.5) / 16
      assert.equal(mapped(standard, x, y), x / 255 >= threshold ? '#FFFFFF' : '#000000')
    }
  }
  await setNumber(strength, 200)
  const doubled = await captureGradient()
  assert.ok(patternedColumns(standard) > 0 && patternedColumns(doubled) > patternedColumns(standard), '200% produces texture over more tones than 100%')
  await setNumber(bias, 100)
  const extremeMono = await captureGradient()
  assert.deepEqual([pixel(extremeMono, 0, 1), pixel(extremeMono, 255, 1)], [[0, 0, 0, 255], [255, 255, 255, 255]])

  await mode.selectOption('color')
  assert.equal(Number(await levels.inputValue()), 4, 'RGB and monochrome remember different levels')
  assert.equal(Number(await strength.inputValue()), 100)
  assert.equal(Number(await bias.inputValue()), 0)
  await setNumber(strength, 0)
  await link.uncheck()
  await channel('红').click()
  await setNumber(levels, 2)
  await setNumber(strength, 0)
  await setNumber(bias, 100)
  await channel('绿').click()
  await setNumber(levels, 4)
  await setNumber(strength, 0)
  await setNumber(bias, 0)
  await channel('蓝').click()
  await setNumber(levels, 8)
  await setNumber(strength, 0)
  const beforeBlueBias = await download()
  await setNumber(bias, -100)
  const splitPng = await download()
  const split = await rasterize(splitPng)
  const beforeBlue = await rasterize(beforeBlueBias)
  const blueControls = await Promise.all([levels.inputValue(), strength.inputValue(), bias.inputValue()])
  assert.deepEqual(blueControls.map(Number), [8, 0, -100])
  assert.deepEqual(pixel(split, 100, 12).slice(0, 2), [255, 85])
  for (let x = 0; x < split.width; x++) {
    assert.deepEqual(pixel(split, x, 12).slice(0, 2), pixel(beforeBlue, x, 12).slice(0, 2))
  }
  assert.notEqual(pixel(split, 100, 12)[2], pixel(beforeBlue, 100, 12)[2])
  await undo.click()
  assert.deepEqual(await download(), beforeBlueBias)
  await redo.click()
  assert.deepEqual(await download(), splitPng)
  await channel('红', adjustments).click()
  assert.equal(Number(await levels.inputValue()), 2, 'both sections expose the channel currently being edited')
  await setNumber(strength, 200)
  const extremeRgb = await captureGradient()
  assert.deepEqual(pixel(extremeRgb, 16, 80).slice(0, 2), [0, 255])
  assert.deepEqual(pixel(extremeRgb, 80, 80).slice(0, 2), [255, 0])
  assert.deepEqual([pixel(extremeRgb, 150, 80)[3], pixel(extremeRgb, 224, 80)[3]], [128, 0])
  await mode.selectOption('monochrome')
  assert.deepEqual([await levels.inputValue(), await strength.inputValue(), await bias.inputValue()].map(Number), [2, 200, 100])
  console.log('PASS: quantization ranges, Gamma order, Bayer strength, endpoints, luminance, RGB channels and history.')

  await mode.selectOption('palette')
  assert.equal(await link.isVisible(), false)
  assert.equal(await channel('红').isVisible(), false)
  assert.equal(await levels.isVisible(), false)
  await palette.click()
  for (const name of Object.keys(palettes)) {
    assert.equal(await option(name).getByTitle(swatches(name).join(' '), { exact: true }).count(), 1, `${name} has the specified preview strip`)
  }
  await palette.press('Escape')

  for (const name of Object.keys(palettes)) {
    const colors = swatches(name)
    await selectPalette(name)
    await expectSwatches(colors)
    const output = await captureGradient()
    const members = new Set()
    for (let y = 0; y < 64; y++) {
      for (let x = 0; x < output.width; x++) {
        const rgba = pixel(output, x, y)
        assert.equal(rgba[3], 255)
        members.add(hex(rgba))
      }
    }
    assert.deepEqual([...members].sort(), colors.slice().sort(), `${name} outputs only its specified colors and preserves exact hits`)
    for (const value of colors) assert.equal(mapped(output, atlas.indexOf(value) * 4 + 2, 44), value)
    assert.deepEqual([pixel(output, 150, 80)[3], pixel(output, 224, 80)[3]], [128, 0], `${name} preserves underlying alpha in isolation`)
  }
  assert.equal(await addColor.isDisabled(), true, 'a 16-color palette cannot grow')
  await selectPalette('Cyanotype')
  const cyanDither = await captureGradient()
  assert.ok(patternedColumns(cyanDither) > 0)
  await setNumber(strength, 0)
  const cyanSolid = await capture()
  assert.deepEqual([cyanSolid.width, cyanSolid.height], [256, 96])
  assert.equal(patternedColumns(cyanSolid), 0)
  // The OKLab nearest-color boundary for this grayscale ramp is between 136 and 137.
  assert.deepEqual([0, 136, 137, 255].map((x) => mapped(cyanSolid, x, 12)), ['#003153', '#003153', '#F5F2E8', '#F5F2E8'])
  await settle()
  for (const x of [18, 118, 150, 243]) {
    assert.deepEqual(await previewPixel(await canvasPoint(x, 12, 256, 96)), pixel(cyanSolid, x, 12), 'preview and PNG agree')
  }
  await mode.selectOption('color')
  assert.equal(await link.isChecked(), false)
  await channel('蓝').click()
  assert.deepEqual([await levels.inputValue(), await strength.inputValue(), await bias.inputValue()].map(Number), [8, 0, -100])
  await mode.selectOption('palette')
  await expectSwatches(swatches('Cyanotype'))
  assert.equal(Number(await strength.inputValue()), 0)
  console.log('PASS: all ten palette strips, exact colors, texture, alpha and preview/PNG parity. Nearest Cyanotype output changes from #003153 at gray 136 to #F5F2E8 at gray 137.')

  await editColor(2, '#F5F2E8', '#123456')
  assert.match(await palette.innerText(), /^Custom\b/)
  assert.equal(await deleteColor.isDisabled(), true, 'a 2-color palette cannot shrink')
  await selectPalette('Cyanotype')
  await expectSwatches(swatches('Cyanotype'))
  await selectPalette('Custom')
  await expectSwatches(['#003153', '#123456'])
  await addColor.click()
  assert.equal(await swatchGroup.getByRole('button').count(), 3)
  assert.equal(await deleteColor.isDisabled(), false)
  await deleteColor.click()
  await expectSwatches(['#003153', '#123456'])
  // These colors have the same squared float32 OKLab distance from black.
  const customOrder = ['#A14F92', '#0C7FA6']
  const reverseCustom = customOrder.slice().reverse()
  await editColor(1, '#003153', customOrder[0])
  await editColor(2, '#123456', customOrder[1])
  assert.equal(mapped(await captureGradient(), 0, 12), '#0C7FA6')
  await swatch(1, customOrder[0]).press('Alt+ArrowRight')
  await expectSwatches(reverseCustom)
  assert.equal(mapped(await captureGradient(), 0, 12), '#0C7FA6', 'the equidistant colors resolve to the same value after swapping their positions')
  await undo.click()
  await expectSwatches(customOrder)
  await setNumber(strength, 100)
  const orderedCustom = await captureGradient()
  await swatch(1, customOrder[0]).dragTo(swatch(2, customOrder[1]))
  await expectSwatches(reverseCustom)
  assert.deepEqual(await captureGradient(), orderedCustom, 'reordering swatches leaves thresholded output identical')
  await undo.click()
  await expectSwatches(customOrder)
  await redo.click()
  await expectSwatches(reverseCustom)

  await selectPalette('Game Boy')
  await editColor(1, '#0F380F', '#AA88CC')
  await expectSwatches(['#AA88CC', ...swatches('Game Boy').slice(1)])
  await undo.click()
  await expectSwatches(swatches('Game Boy'))
  await selectPalette('Custom')
  await expectSwatches(reverseCustom)

  await addDither()
  await mode.selectOption('palette')
  await selectPalette('PICO-8')
  await editColor(1, '#000000', '#654321')
  const upperCustom = ['#654321', ...swatches('PICO-8').slice(1)]
  await expectSwatches(upperCustom)
  assert.equal(await addColor.isDisabled(), true)
  await chooseLayer(rows.nth(1))
  await expectSwatches(reverseCustom)
  await reset.click()
  assert.equal(await mode.inputValue(), 'color')
  await undo.click()
  await expectSwatches(reverseCustom)
  const beforeReload = await download()
  await page.reload()
  await expectSwatches(reverseCustom)
  const chooser = page.waitForEvent('filechooser')
  const reimport = rows.last().getByRole('button', { name: /重新导入gradient\.png/ })
  await reimport.click()
  await (await chooser).setFiles(gradient)
  await reimport.waitFor({ state: 'detached' })
  assert.deepEqual(await download(), beforeReload, 're-import restores both custom palette layers and the exact PNG')
  await chooseLayer(rows.first())
  await expectSwatches(upperCustom)
  console.log('PASS: Custom addition, deletion, swatch drag, history, preset switching, layer isolation, reset and refresh recovery.')

  await button('新建画布').click()
  await upload([inputImage, logo])
  await button('logo.png').waitFor()
  await setNumber(number('X 位置'), 131)
  await setNumber(number('Y 位置'), 56)
  await button('input.png').click()
  await setNumber(number('X 位置'), 52)
  await setNumber(number('Y 位置'), 16)
  await setNumber(number('等比缩放'), 1.5)
  const rawInput = await capturePreview(256, 144)
  assert.equal(mapped(rawInput, 128, 60), '#ADC4DA', 'the transformed source patch appears at the test point')

  await addDither()
  await mode.selectOption('monochrome')
  await setNumber(levels, 2)
  await setNumber(strength, 0)
  await addDither()
  await mode.selectOption('palette')
  await selectPalette('Black & Red')
  await setNumber(strength, 0)
  assert.equal(await rows.count(), 4)
  assert.equal(await rows.first().getByRole('button', { name: 'logo.png', exact: true }).count(), 1)
  assert.equal(await rows.last().getByRole('button', { name: 'input.png', exact: true }).count(), 1)

  const target = [136, 62]
  const nearby = [128, 60]
  const normal = await download()
  const normalPixels = await rasterize(normal)
  assert.deepEqual([mapped(normalPixels, ...target), mapped(normalPixels, ...nearby)], ['#F4DA28', '#FF0000'])
  await button('放大预览').click()
  await button('放大预览').click()
  const zoom = 1.25 ** 2
  const pan = [44, -19]
  const center = await canvasPoint(...target, 256, 144, zoom)
  await preview.focus()
  await page.keyboard.down('Space')
  await page.mouse.move(...center)
  await page.mouse.down()
  await page.mouse.move(center[0] + pan[0], center[1] + pan[1], { steps: 4 })
  await page.mouse.up()
  await page.keyboard.up('Space')
  const viewPoint = (point) => canvasPoint(...point, 256, 144, zoom, pan)
  const samplePreview = async (point) => previewPixel(await viewPoint(point))
  const pickStatus = page.getByText('点击可见像素，从抖动输入取色', { exact: true })
  const visibleLayers = rows.getByRole('button', { name: /^隐藏/ })
  const layerVisibility = () => visibleLayers.evaluateAll((buttons) => buttons.map((element) => element.getAttribute('aria-label')))
  const visibilityBeforePick = await layerVisibility()
  assert.equal(visibilityBeforePick.length, 4)

  await editColor(2, '#FF0000', '#0C72EA')
  await settle()
  const redoSentinel = await samplePreview(nearby)
  assert.equal(hex(redoSentinel), '#0C72EA')
  await undo.click()
  assert.equal(await redo.isEnabled(), true)
  await swatch(2, '#FF0000').click()
  await settle()
  assert.deepEqual(await samplePreview(target), pixel(normalPixels, ...target))
  assert.deepEqual(await samplePreview(nearby), pixel(normalPixels, ...nearby))
  await eyedropper.click()
  await pickStatus.waitFor()
  await settle()
  assert.deepEqual(await samplePreview(target), [255, 255, 255, 255], 'input preview includes the lower effect and excludes the logo')
  assert.deepEqual(await samplePreview(nearby), [255, 255, 255, 255], 'input preview excludes the current palette')
  assert.deepEqual(await layerVisibility(), visibilityBeforePick, 'pick mode preserves layer order and visibility')
  assert.deepEqual(await download(), normal, 'exports use the full composition while sampling input')
  await page.keyboard.press('Escape')
  await pickStatus.waitFor({ state: 'hidden' })
  await settle()
  assert.deepEqual(await samplePreview(target), pixel(normalPixels, ...target))
  assert.deepEqual(await samplePreview(nearby), pixel(normalPixels, ...nearby))
  await expectSwatches(swatches('Black & Red'))
  assert.equal(await redo.isEnabled(), true, 'entering and cancelling pick mode preserves redo history')
  await redo.click()
  await settle()
  assert.deepEqual(await samplePreview(nearby), redoSentinel)
  await undo.click()
  await swatch(2, '#FF0000').click()
  await eyedropper.click()
  await pickStatus.waitFor()
  await settle()
  await page.mouse.click(...await viewPoint(target))
  await pickStatus.waitFor({ state: 'hidden' })
  await expectSwatches(['#000000', '#FFFFFF'])
  assert.match(await palette.innerText(), /^Custom\b/)
  const sampled = await capture()
  assert.deepEqual([mapped(sampled, ...target), mapped(sampled, ...nearby)], ['#F4DA28', '#FFFFFF'])
  assert.deepEqual(await samplePreview(target), pixel(sampled, ...target), 'the full preview returns when sampling completes')
  await undo.click()
  await expectSwatches(swatches('Black & Red'))
  assert.deepEqual(await download(), normal, 'one undo restores the original palette, preview and PNG')
  assert.deepEqual(await layerVisibility(), visibilityBeforePick)
  console.log('PASS: eyedropper input composition, transformed image, zoom and pan, unaffected export, Escape and single-step undo.')

  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
