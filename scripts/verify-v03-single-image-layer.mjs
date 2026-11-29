// Run against Vite production preview. Optional first argument: Playwright module URL.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const { chromium } = await import(process.argv[2] || 'playwright')
const browser = await chromium.launch({
  headless: true,
  ...(process.env.BROWSER_EXECUTABLE_PATH && { executablePath: process.env.BROWSER_EXECUTABLE_PATH }),
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
})

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(process.env.PREVIEW_URL || 'http://127.0.0.1:5174')
  assert.equal(await page.evaluate(() => Boolean(document.createElement('canvas').getContext('webgl2'))), true)

  const fixture = Buffer.from(await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 96
    canvas.height = 64
    const context = canvas.getContext('2d')
    context.fillStyle = '#808080'
    context.fillRect(0, 0, 72, 64)
    context.fillStyle = '#c86428'
    context.fillRect(20, 12, 32, 35)
    context.fillStyle = '#fff'
    context.fillRect(32, 28, 3, 3)
    return canvas.toDataURL().split(',')[1]
  }), 'base64')
  const posterFile = { name: 'poster.png', mimeType: 'image/png', buffer: fixture }

  const button = (name) => page.getByRole('button', { name, exact: true })
  const rows = page.getByRole('list', { name: '图层从前到后' }).getByRole('listitem')
  const imageRow = rows.filter({ has: button('poster.png') })
  const undo = button('↶ 撤销')
  const redo = button('↷ 重做')
  const exportToggle = button('导出图像 ↗')
  const preview = page.locator('canvas.image-preview')
  const importPoster = async () => {
    await page.getByLabel('选择本地图片', { exact: true }).setInputFiles(posterFile)
    await page.getByText('poster.png · 96 × 64', { exact: true }).waitFor()
    assert.equal(await button('poster.png').getAttribute('aria-pressed'), 'true')
  }
  const waitForPreviewAlpha = (alpha) => page.waitForFunction((expected) => {
    const canvas = document.querySelector('canvas.image-preview')
    return canvas?.getContext('2d').getImageData(Math.floor(canvas.width / 2), Math.floor(canvas.height / 2), 1, 1).data[3] === expected
  }, alpha)
  const addEffect = async (name) => {
    await button('＋ 添加效果').click()
    await button(name).click()
  }
  const exportImage = async (format = 'png') => {
    await exportToggle.click()
    const formatPicker = page.getByLabel('导出格式', { exact: true })
    if (await formatPicker.inputValue() !== format) await formatPicker.selectOption(format)
    const downloaded = page.waitForEvent('download')
    await button('下载图片').click()
    const file = await downloaded
    assert.equal(await file.failure(), null)
    assert.equal(file.suggestedFilename(), `poster-theshadrr.${format}`)
    const bytes = await readFile(await file.path())
    if (format === 'png') assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
    if (format === 'jpg') assert.equal(bytes.subarray(0, 3).toString('hex'), 'ffd8ff')
    if (format === 'webp') assert.equal(bytes.subarray(8, 12).toString('ascii'), 'WEBP')
    const result = await page.evaluate(async ({ base64, mime }) => {
      const image = new Image()
      image.src = `data:${mime};base64,${base64}`
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = image.width
      canvas.height = image.height
      const context = canvas.getContext('2d')
      context.drawImage(image, 0, 0)
      return { width: image.width, height: image.height, pixels: Array.from(context.getImageData(0, 0, image.width, image.height).data) }
    }, { base64: bytes.toString('base64'), mime: format === 'jpg' ? 'image/jpeg' : `image/${format}` })
    assert.deepEqual([result.width, result.height], [96, 64])
    await exportToggle.click()
    return result.pixels
  }

  await importPoster()
  assert.equal(await rows.count(), 1)
  assert.deepEqual(await imageRow.locator('canvas').evaluate((canvas) => [...canvas.getContext('2d').getImageData(0, 24, 1, 1).data]), [128, 128, 128, 255])
  await waitForPreviewAlpha(255)
  const original = await exportImage()
  assert.deepEqual(original.slice(0, 4), [128, 128, 128, 255])
  assert.deepEqual(original.slice(-4), [0, 0, 0, 0])

  const effects = [
    ['噪点 NOISE', '噪点', '强度'],
    ['半调 HALFTONE', '半调', '点尺寸'],
    ['色彩映射 COLOR MAP', '色彩映射', '映射强度'],
    ['网格渐变 MESH GRADIENT', '网格渐变', '模糊度'],
    ['像素拉伸 PIXEL STRETCH', '像素拉伸', '距离'],
    ['高斯模糊 GAUSSIAN BLUR', '高斯模糊', '模糊半径'],
    ['有序抖动 ORDERED DITHER', '有序抖动', '色阶数量'],
    ['RGB 通道偏移 RGB CHANNEL OFFSET', 'RGB 通道偏移', '偏移距离'],
  ]
  for (const [label, name, slider] of effects) {
    await addEffect(label)
    assert.equal(await rows.count(), 2)
    assert.equal(await rows.first().getByRole('button', { name: `隐藏${name}层 1`, exact: true }).count(), 1)
    await page.getByRole('slider', { name: slider, exact: true }).waitFor()
    assert.notDeepEqual(await exportImage(), original, `${name} changes exported pixels`)
    await button(`删除${name}层 1`).click()
  }

  await addEffect('噪点 NOISE')
  const withNoise = await exportImage()
  await button('poster.png').click()
  assert.equal(await button('poster.png').getAttribute('aria-pressed'), 'true')
  await exportToggle.click()
  await button('隐藏poster.png').click()
  await waitForPreviewAlpha(0)
  assert.equal(await button('下载图片').isDisabled(), true)
  await exportToggle.click()
  assert.equal(await exportToggle.isDisabled(), true)
  await undo.click()
  await waitForPreviewAlpha(255)
  assert.deepEqual(await exportImage(), withNoise)
  await redo.click()
  await waitForPreviewAlpha(0)
  await button('显示poster.png').click()
  await waitForPreviewAlpha(255)
  await button('删除poster.png').click()
  await waitForPreviewAlpha(0)
  assert.equal(await preview.count(), 1)
  assert.equal(await rows.count(), 1)
  assert.equal(await button('删除噪点层 1').count(), 1)
  await page.getByText('96 × 64', { exact: true }).waitFor()
  await undo.click()
  assert.equal(await button('poster.png').getAttribute('aria-pressed'), 'true')
  assert.deepEqual(await exportImage(), withNoise)
  await redo.click()
  assert.equal(await imageRow.count(), 0)
  await undo.click()

  assert.deepEqual((await exportImage('jpg')).slice(-4), [255, 255, 255, 255])
  assert.deepEqual((await exportImage('webp')).slice(-4), [0, 0, 0, 0])

  // Reopen a document containing settings written by 0.2.
  await page.evaluate(() => {
    localStorage.removeItem('theShadrr.editor.v2')
    localStorage.setItem('theShadrr.editor.v1', JSON.stringify({
      version: 1,
      needsImageReimport: true,
      selectedLayerId: 'legacy-dither',
      view: { zoom: 1, pan: { x: 0, y: 0 } },
      layers: [
        { id: 'legacy-noise', type: 'noise', parameters: { intensity: 0.75, size: 3, colored: true, seed: 23 }, visible: false, opacity: 0.8, blendMode: 'screen' },
        { id: 'legacy-dither', type: 'ordered-dither', parameters: { mode: 'monochrome', levels: 5, size: 4 }, visible: true, opacity: 0.6, blendMode: 'normal' },
      ],
    }))
  })
  await page.reload()
  await page.getByRole('heading', { name: '编辑设置已恢复。', exact: true }).waitFor()
  assert.equal(await page.getByRole('slider', { name: '色阶数量', exact: true }).inputValue(), '5')
  const chooser = page.waitForEvent('filechooser')
  await rows.last().getByRole('button', { name: /重新导入原始图片/ }).click()
  await (await chooser).setFiles(posterFile)
  await page.getByText('poster.png · 96 × 64', { exact: true }).waitFor()
  assert.equal(await rows.count(), 3)
  assert.equal(await button('poster.png').getAttribute('aria-pressed'), 'false')
  assert.equal(await rows.first().getByRole('button', { name: /^有序抖动/, pressed: true }).count(), 1)
  assert.equal(await rows.first().getByRole('button', { name: '隐藏有序抖动层 1', exact: true }).count(), 1)
  assert.equal(await rows.nth(1).getByRole('button', { name: '显示噪点层 2', exact: true }).count(), 1)
  await rows.nth(1).locator('.layer-select').click()
  assert.equal(await page.getByRole('slider', { name: '强度', exact: true }).inputValue(), '0.75')
  assert.equal(await page.getByLabel('混合模式', { exact: true }).inputValue(), 'screen')
  // Reference pixels from the same poster and settings exported by the 0.2 build at 30b8784.
  const samples = [[1, 1], [25, 17], [33, 29], [85, 21]]
  const legacyColors = [[128, 128, 128, 255], [157, 116, 92, 255], [255, 255, 255, 255], [0, 0, 0, 0]]
  const migrated = await exportImage()
  assert.deepEqual(samples.map(([x, y]) => {
    const offset = (y * 96 + x) * 4
    return migrated.slice(offset, offset + 4)
  }), legacyColors, 'migrated PNG matches the 0.2 reference pixels')
  await waitForPreviewAlpha(255)
  assert.deepEqual(await preview.evaluate((canvas, samples) => {
    const context = canvas.getContext('2d')
    const left = Math.floor((canvas.width - 96) / 2)
    const top = Math.floor((canvas.height - 64) / 2)
    return samples.map(([x, y]) => [...context.getImageData(left + x, top + y, 1, 1).data])
  }, samples), legacyColors, 'migrated preview matches the 0.2 reference pixels')
  assert.equal(await page.getByRole('alert').count(), 0)
  assert.deepEqual(errors, [])
  console.log('PASS: image thumbnail and selection, all eight effects, fixed-size PNG/JPG/WebP, hide and delete with undo/redo, fixed canvas, and 0.2 settings recovery.')
} finally {
  await browser.close()
}
