// Production preview acceptance. Optional first argument: Playwright index.mjs URL.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
const { chromium } = await import(process.argv[2] || 'playwright')
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const url = process.env.PREVIEW_URL || 'http://127.0.0.1:5174'
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = [], externalRequests = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('request', (request) => {
    if (!request.url().startsWith(new URL(url).origin) || request.method() !== 'GET') externalRequests.push(request.url())
  })
  await page.goto(url)
  await page.getByRole('heading', { name: '给图像一点新想法。' }).waitFor()
  await page.screenshot({ path: join(tmpdir(), 'theshadrr-release-empty.png') })
  const fixture = await page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = 360; canvas.height = 240
    const ctx = canvas.getContext('2d')
    const gradient = ctx.createLinearGradient(0, 0, 300, 200)
    gradient.addColorStop(0, '#e73680'); gradient.addColorStop(0.5, '#d5f58b'); gradient.addColorStop(1, '#172b51')
    ctx.fillStyle = gradient; ctx.fillRect(0, 0, 300, 240)
    ctx.fillStyle = '#172b51'; ctx.fillRect(30, 40, 80, 160)
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(200, 120, 60, 0, Math.PI * 2); ctx.fill()
    return canvas.toDataURL().split(',')[1]
  })
  const importImage = async () => {
    await page.locator('input[type=file]').setInputFiles({ name: 'experiment.png', mimeType: 'image/png', buffer: Buffer.from(fixture, 'base64') })
    await page.getByText('experiment.png · 360 × 240', { exact: true }).waitFor()
  }
  await importImage()
  for (const name of ['噪点 NOISE', '半调 HALFTONE', '色彩映射 COLOR MAP', '网格渐变 MESH GRADIENT', '像素拉伸 PIXEL STRETCH', '高斯模糊 GAUSSIAN BLUR']) {
    await page.getByRole('button', { name: '＋ 添加效果', exact: true }).click()
    await page.getByRole('button', { name, exact: true }).click()
  }
  await page.getByRole('slider', { name: '模糊半径', exact: true }).fill('18')
  await page.getByRole('button', { name: '↶ 撤销', exact: true }).click()
  assert.equal(await page.getByRole('slider', { name: '模糊半径', exact: true }).inputValue(), '8')
  await page.getByRole('button', { name: '↷ 重做', exact: true }).click()
  assert.equal(await page.getByRole('slider', { name: '模糊半径', exact: true }).inputValue(), '18')
  await page.getByRole('button', { name: '隐藏高斯模糊层 6', exact: true }).click()
  await page.getByRole('button', { name: '显示高斯模糊层 6', exact: true }).click()
  await page.locator('.layer-row').last().dragTo(page.locator('.layer-row').first())
  assert.match(await page.locator('.layer-select').first().innerText(), /高斯模糊/)
  await page.getByRole('slider', { name: '不透明度', exact: true }).fill('0.6')
  await page.getByLabel('混合模式', { exact: true }).selectOption('screen')
  await page.reload()
  await page.getByRole('heading', { name: '编辑设置已恢复。' }).waitFor()
  assert.equal(await page.locator('.layer-row').count(), 6)
  assert.equal(await page.locator('canvas').count(), 0)
  assert.equal(await page.getByRole('button', { name: '导出图像 ↗', exact: true }).isDisabled(), true)
  assert.equal(await page.getByRole('slider', { name: '模糊半径', exact: true }).inputValue(), '18')
  assert.equal(await page.getByRole('slider', { name: '不透明度', exact: true }).inputValue(), '0.6')
  assert.equal(await page.getByLabel('混合模式', { exact: true }).inputValue(), 'screen')
  await importImage()
  await page.getByRole('button', { name: '导出图像 ↗', exact: true }).click()
  for (const format of ['png', 'jpg', 'webp']) {
    await page.getByLabel('导出格式', { exact: true }).selectOption(format)
    if (format !== 'png') await page.getByRole('slider', { name: '导出质量', exact: true }).fill('0.85')
    const pending = page.waitForEvent('download')
    await page.getByRole('button', { name: '下载图片', exact: true }).click()
    const download = await pending
    assert.equal(await download.failure(), null)
    assert.equal(download.suggestedFilename(), `experiment-theshadrr.${format}`)
    assert.ok((await readFile(await download.path())).length > 100)
  }
  await page.screenshot({ path: join(tmpdir(), 'theshadrr-release-export.png') })
  await page.getByRole('button', { name: '导出图像 ↗', exact: true }).click()
  for (const viewport of [{ width: 1024, height: 768 }, { width: 1440, height: 900 }]) {
    await page.setViewportSize(viewport)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight), true)
    await page.locator('.layer-select').last().click()
    await page.getByRole('button', { name: '重置本层参数', exact: true }).click()
    await page.getByLabel('混合模式', { exact: true }).selectOption('normal')
    await page.screenshot({ path: join(tmpdir(), `theshadrr-release-${viewport.width}.png`) })
  }
  await page.setViewportSize({ width: 1023, height: 768 })
  await page.getByRole('heading', { name: '请在桌面设备打开' }).waitFor()
  assert.equal(await page.getByRole('main', { name: '图像效果工作台' }).count(), 0)
  const unsupported = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await unsupported.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (kind, ...args) { return kind === 'webgl2' ? null : original.call(this, kind, ...args) }
  })
  await unsupported.goto(url)
  await unsupported.getByRole('heading', { name: '浏览器不支持 WebGL 2' }).waitFor()
  assert.deepEqual(errors, [])
  assert.deepEqual(externalRequests, [])
  assert.equal(await page.getByRole('alert').count(), 0)
  console.log('PASS: production import → six effects → parameters/blend/opacity → hide/show/reorder → undo/redo → reload/reimport → PNG/JPG/WebP downloads; desktop layouts, narrow/WebGL explanations, no external requests or page errors. Screenshots: ' + tmpdir())
} finally { await browser.close() }
