// Run against Vite production preview. Optional first argument: Playwright module URL.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const { chromium } = await import(process.argv[2] || 'playwright')
const browser = await chromium.launch({
  headless: true,
  ...(process.env.BROWSER_EXECUTABLE_PATH
    ? { executablePath: process.env.BROWSER_EXECUTABLE_PATH }
    : { channel: process.env.BROWSER_CHANNEL || 'msedge' }),
})
const url = process.env.PREVIEW_URL || 'http://127.0.0.1:5174'

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = [], externalRequests = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('request', (request) => {
    if (new URL(request.url()).origin !== new URL(url).origin || request.method() !== 'GET') externalRequests.push(request.url())
  })
  const button = (name) => page.getByRole('button', { name, exact: true })
  const slider = (name) => page.getByRole('slider', { name, exact: true })
  const label = (name) => page.getByLabel(name, { exact: true })
  const settle = async () => {
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    await page.waitForFunction(() => document.querySelector('.canvas-space')?.getAttribute('aria-busy') === 'false')
    assert.equal(await page.getByRole('alert').count(), 0)
  }
  const add = async (name) => {
    await button('＋ 添加效果').click()
    await button(name).click()
    await settle()
  }
  await page.goto(url)
  assert.match(await page.locator('.statusbar').innerText(), /v0\.2\.0/)
  const fixture = Buffer.from(await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 320
    canvas.height = 192
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#000'
    ctx.fillRect(0, 0, 256, 160)
    ctx.fillStyle = '#808080'
    ctx.fillRect(0, 0, 32, 32)
    ctx.fillStyle = '#fff'
    ctx.fillRect(32, 80, 3, 3)
    ctx.fillStyle = 'rgb(200,30,50)'
    ctx.fillRect(0, 130, 2, 14)
    ctx.fillStyle = '#c86428'
    ctx.fillRect(64, 0, 32, 32)
    ctx.fillStyle = 'rgba(128,128,128,0.5)'
    ctx.fillRect(16, 176, 48, 16)
    return canvas.toDataURL().split(',')[1]
  }), 'base64')
  const importImage = async () => {
    await page.locator('input[type=file]').setInputFiles({ name: 'v02.png', mimeType: 'image/png', buffer: fixture })
    await page.getByText('v02.png · 320 × 192', { exact: true }).waitFor()
    await settle()
  }
  const download = async (format = 'png') => {
    await settle()
    await button('导出图像 ↗').click()
    await label('导出格式').selectOption(format)
    if (format !== 'png') await slider('导出质量').fill('1')
    const pending = page.waitForEvent('download')
    await button('下载图片').click()
    const file = await pending
    assert.equal(await file.failure(), null)
    assert.equal(file.suggestedFilename(), 'v02-theshadrr.' + format)
    const bytes = await readFile(await file.path())
    const result = await page.evaluate(async ({ base64, type }) => {
      const image = new Image()
      image.src = 'data:image/' + type + ';base64,' + base64
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = image.width
      canvas.height = image.height
      const ctx = canvas.getContext('2d')
      ctx.drawImage(image, 0, 0)
      return { width: image.width, height: image.height, pixels: Array.from(ctx.getImageData(0, 0, canvas.width, canvas.height).data) }
    }, { base64: bytes.toString('base64'), type: format === 'jpg' ? 'jpeg' : format })
    assert.deepEqual([result.width, result.height], [320, 192])
    await button('导出图像 ↗').click()
    return result.pixels
  }
  const pixel = (data, x, y) => data.slice((y * 320 + x) * 4, (y * 320 + x) * 4 + 4)

  await importImage()
  const original = await download()
  await add('有序抖动 ORDERED DITHER')
  assert.equal(await label('色彩模式').inputValue(), 'color')
  assert.equal(await slider('色阶数量').inputValue(), '4')
  assert.equal(await slider('图案尺寸').inputValue(), '2')
  const color = await download()
  assert.ok(pixel(color, 66, 10).slice(0, 3).every((channel) => [0, 85, 170, 255].includes(channel)))
  assert.ok(new Set(pixel(color, 66, 10).slice(0, 3)).size > 1)
  await label('色彩模式').selectOption('monochrome')
  await slider('色阶数量').fill('2')
  await slider('图案尺寸').fill('1')
  const mono = await download()
  for (const [x, y, value] of [[0, 0, 255], [1, 0, 0], [0, 1, 0], [1, 1, 255], [4, 0, 255], [0, 4, 255]]) {
    assert.deepEqual(pixel(mono, x, y), [value, value, value, 255])
  }
  assert.deepEqual(pixel(mono, 32, 80), [255, 255, 255, 255])
  assert.deepEqual(pixel(mono, 90, 80), [0, 0, 0, 255])
  assert.equal(pixel(mono, 20, 184)[3], 128)
  await button('隐藏有序抖动层 1').click()

  await add('RGB 通道偏移 RGB CHANNEL OFFSET')
  assert.equal(await slider('偏移方向').inputValue(), '0')
  assert.equal(await slider('偏移距离').inputValue(), '12')
  const shifted = await download()
  for (const [x, rgb] of [[44, [255, 0, 0]], [32, [0, 255, 0]], [20, [0, 0, 255]]]) {
    assert.deepEqual(pixel(shifted, x, 80), [...rgb, 255])
  }
  assert.deepEqual(pixel(shifted, 0, 136), [200, 30, 0, 255], 'out-of-bounds red samples clamp to the left edge')
  await slider('偏移方向').fill('90')
  const vertical = await download()
  assert.deepEqual(pixel(vertical, 32, 92), [255, 0, 0, 255])
  assert.deepEqual(pixel(vertical, 32, 68), [0, 0, 255, 255])
  await slider('偏移方向').fill('360')
  assert.deepEqual(await download(), shifted)
  await slider('偏移方向').fill('60')
  await slider('偏移距离').fill('1')
  const edge = pixel(await download(), 63, 184)
  assert.equal(edge[3], 128, 'the original pixel keeps its alpha')
  assert.ok(Math.abs(edge[2] - 128) <= 2, 'transparent neighbors cannot darken an interpolated channel')
  await slider('偏移距离').fill('0')
  assert.deepEqual(await download(), original)

  const legacy = {
    version: 1,
    needsImageReimport: true,
    selectedLayerId: 'old-blur',
    view: { zoom: 1, pan: { x: 0, y: 0 } },
    layers: [{
      id: 'old-blur', type: 'gaussian-blur', parameters: { radius: 2 },
      visible: true, opacity: 0.65, blendMode: 'normal',
    }],
  }
  await page.evaluate((data) => localStorage.setItem('theShadrr.editor.v1', JSON.stringify(data)), legacy)
  await page.reload()
  await page.getByRole('heading', { name: '编辑设置已恢复。' }).waitFor()
  assert.equal(await slider('模糊半径').inputValue(), '2')
  assert.equal(await slider('不透明度').inputValue(), '0.65')
  assert.equal(await page.locator('canvas').count(), 0)
  await importImage()
  for (const name of ['噪点 NOISE', '半调 HALFTONE', '色彩映射 COLOR MAP', '网格渐变 MESH GRADIENT', '像素拉伸 PIXEL STRETCH', '有序抖动 ORDERED DITHER', 'RGB 通道偏移 RGB CHANNEL OFFSET']) await add(name)
  await slider('偏移方向').fill('30')
  await slider('偏移距离').fill('4')
  await slider('不透明度').fill('0.5')
  await label('混合模式').selectOption('screen')
  assert.equal(await page.locator('.layer-row').count(), 8)
  const composed = await download()
  await button('上移RGB 通道偏移层 8').click()
  assert.notDeepEqual(await download(), composed)
  // Downloading the default PNG does not add a new document edit.
  await button('↶ 撤销').click()
  assert.deepEqual(await download(), composed)
  await page.reload()
  await page.getByRole('heading', { name: '编辑设置已恢复。' }).waitFor()
  assert.equal(await page.locator('.layer-row').count(), 8)
  await importImage()
  assert.deepEqual(await download(), composed)
  const previewDifference = await page.locator('canvas.image-preview').evaluate((canvas, rgba) => {
    const expected = document.createElement('canvas')
    expected.width = 320
    expected.height = 192
    expected.getContext('2d').putImageData(new ImageData(Uint8ClampedArray.from(rgba), 320, 192), 0, 0)
    const centered = document.createElement('canvas')
    centered.width = canvas.width
    centered.height = canvas.height
    const context = centered.getContext('2d')
    context.drawImage(expected, (canvas.width - 320) / 2, (canvas.height - 192) / 2)
    const a = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
    const b = context.getImageData(0, 0, canvas.width, canvas.height).data
    let maximum = 0
    for (let i = 0; i < a.length; i++) maximum = Math.max(maximum, Math.abs(a[i] - b[i]))
    return maximum
  }, composed)
  assert.ok(previewDifference <= 2, 'preview and PNG agree at the same scale')
  await button('放大预览').click()
  assert.deepEqual(await download(), composed)
  const jpg = await download('jpg')
  assert.ok(pixel(jpg, 300, 180).slice(0, 3).every((channel) => channel >= 245))
  const webp = await download('webp')
  assert.equal(pixel(webp, 300, 180)[3], 0)
  assert.equal(pixel(composed, 300, 180)[3], 0)

  await page.setViewportSize({ width: 1024, height: 768 })
  await button('＋ 添加效果').click()
  const entries = page.locator('#effect-menu button')
  assert.equal(await entries.count(), 8)
  for (const entry of await entries.all()) await entry.click({ trial: true })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  await page.setViewportSize({ width: 1023, height: 768 })
  await page.getByRole('heading', { name: '请在桌面设备打开' }).waitFor()
  const unsupported = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await unsupported.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (kind, ...args) { return kind === 'webgl2' ? null : original.call(this, kind, ...args) }
  })
  await unsupported.goto(url)
  await unsupported.getByRole('heading', { name: '浏览器不支持 WebGL 2' }).waitFor()
  assert.deepEqual(errors, [])
  assert.deepEqual(externalRequests, [])
  console.log('PASS: ordered dither, RGB channel direction, v0.1 compatibility, eight-effect editing and export')
} finally {
  await browser.close()
}
