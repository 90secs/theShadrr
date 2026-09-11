// Run against local Vite. Optional argument: URL to Playwright's index.mjs.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
const { chromium } = await import(process.argv[2] || 'playwright')
const browser = await chromium.launch({ channel: 'msedge', headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(process.env.PREVIEW_URL || 'http://127.0.0.1:5174')
  assert.equal(await page.getByRole('button', { name: '导出图像 ↗', exact: true }).isDisabled(), true)
  const fixture = await page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = 300; canvas.height = 150
    const context = canvas.getContext('2d')
    for (let x = 0; x < 200; x++) {
      context.fillStyle = `rgb(${x},${255-x},${x % 30 * 8})`; context.fillRect(x, 0, 1, 150)
    }
    context.fillStyle = '#ff0000'; context.fillRect(0, 0, 30, 30)
    return canvas.toDataURL().split(',')[1]
  })
  await page.locator('input[type=file]').setInputFiles({ name: 'export.png', mimeType: 'image/png', buffer: Buffer.from(fixture, 'base64') })
  await page.getByText('export.png · 300 × 150', { exact: true }).waitFor()
  await page.getByRole('button', { name: '导出图像 ↗', exact: true }).click()
  await page.evaluate(() => {
    window.exportStatusObserved = false
    new MutationObserver(() => {
      const panel = document.querySelector('.export-panel')
      if (panel?.getAttribute('aria-busy') === 'true' && panel.textContent.includes('正在本地渲染完整效果链并编码图片…') && [...panel.querySelectorAll('button')].some((button) => button.disabled && button.textContent === '正在导出…')) window.exportStatusObserved = true
    }).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true })
  })
  const download = async (format, quality) => {
    await page.getByLabel('导出格式', { exact: true }).selectOption(format)
    if (quality !== undefined) await page.getByRole('slider', { name: '导出质量', exact: true }).fill(String(quality))
    const pending = page.waitForEvent('download')
    await page.getByRole('button', { name: '下载图片', exact: true }).click()
    const result = await pending
    assert.equal(result.suggestedFilename(), `export-theshadrr.${format}`)
    assert.equal(await result.failure(), null)
    const bytes = await readFile(await result.path())
    await page.getByText(`已生成 export-theshadrr.${format}，下载已开始。`, { exact: true }).waitFor()
    const decoded = await page.evaluate(async ({ data, format }) => {
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
      const bitmap = await createImageBitmap(new Blob([bytes], { type: format === 'jpg' ? 'image/jpeg' : `image/${format}` }))
      const canvas = document.createElement('canvas'); canvas.width = bitmap.width; canvas.height = bitmap.height
      const context = canvas.getContext('2d'); context.drawImage(bitmap, 0, 0); bitmap.close()
      return { width: canvas.width, height: canvas.height, right: [...context.getImageData(290, 75, 1, 1).data], top: [...context.getImageData(10, 10, 1, 1).data], pixels: canvas.toDataURL() }
    }, { data: bytes.toString('base64'), format })
    assert.equal(decoded.width, 300); assert.equal(decoded.height, 150)
    if (format === 'jpg') { assert.equal(bytes[0], 255); assert.equal(bytes[1], 216); assert.deepEqual(decoded.right, [255, 255, 255, 255]) }
    else { assert.equal(decoded.right[3], 0); if (format === 'png') assert.equal(bytes[0], 137); else assert.equal(bytes.toString('ascii', 8, 12), 'WEBP') }
    return { ...decoded, bytes }
  }
  const original = await download('png')
  assert.deepEqual(original.top, [255, 0, 0, 255])
  await page.getByRole('button', { name: '导出图像 ↗', exact: true }).click()
  for (const name of ['噪点 NOISE', '半调 HALFTONE', '色彩映射 COLOR MAP', '网格渐变 MESH GRADIENT', '像素拉伸 PIXEL STRETCH', '高斯模糊 GAUSSIAN BLUR']) {
    await page.getByRole('button', { name: '＋ 添加效果', exact: true }).click()
    await page.getByRole('button', { name, exact: true }).click()
  }
  await page.getByRole('button', { name: '放大预览', exact: true }).click()
  await page.getByRole('button', { name: '导出图像 ↗', exact: true }).click()
  const full = await download('png')
  assert.notEqual(full.pixels, original.pixels)
  const jpgLow = await download('jpg', 0.1), jpgHigh = await download('jpg', 1)
  assert.notDeepEqual(jpgLow.bytes, jpgHigh.bytes)
  const webpLow = await download('webp', 0.1), webpHigh = await download('webp', 1)
  assert.notDeepEqual(webpLow.bytes, webpHigh.bytes)
  await page.getByRole('button', { name: '导出图像 ↗', exact: true }).click()
  await page.locator('.layer-row').last().dragTo(page.locator('.layer-row').first())
  await page.getByRole('button', { name: '导出图像 ↗', exact: true }).click()
  assert.notEqual((await download('png')).pixels, full.pixels)
  await page.setViewportSize({ width: 1024, height: 800 })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  assert.deepEqual(errors, [])
  assert.equal(await page.getByRole('alert').count(), 0)
  assert.equal(await page.evaluate(() => window.exportStatusObserved), true)
  console.log('PASS: actual PNG/JPG/WebP downloads, signatures, full input dimensions despite zoom, PNG/WebP alpha, JPG white background, orientation, six-effect chain, reordered output, JPG/WebP quality changes, processing and success states, 1024px layout, no page errors.')
} finally { await browser.close() }
