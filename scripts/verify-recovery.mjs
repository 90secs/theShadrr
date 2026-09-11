// Run against local Vite; optional argument: URL to Playwright's index.mjs.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
const { chromium } = await import(process.argv[2] || 'playwright')
const browser = await chromium.launch({ channel: 'msedge', headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
  const errors = []
  const uploads = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('request', (request) => { if (!['GET', 'HEAD'].includes(request.method())) uploads.push(request.url()) })
  await page.goto(process.env.PREVIEW_URL || 'http://127.0.0.1:5174')
  const key = 'theShadrr.editor.v1'
  const fixture = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 300; canvas.height = 150
    const context = canvas.getContext('2d')
    context.fillStyle = '#808080'; context.fillRect(0, 0, 300, 150)
    context.fillStyle = '#ff0000'; context.fillRect(0, 0, 30, 50)
    return canvas.toDataURL().split(',')[1]
  })
  const importImage = async () => {
    await page.locator('input[type=file]').setInputFiles({ name: 'private-recovery.png', mimeType: 'image/png', buffer: Buffer.from(fixture, 'base64') })
    await page.getByText('private-recovery.png · 300 × 150', { exact: true }).waitFor()
  }
  const pixels = async () => {
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    return page.locator('canvas.image-preview').evaluate((canvas) => canvas.toDataURL())
  }
  const add = async (name) => { await page.getByRole('button', { name: '＋ 添加效果', exact: true }).click(); await page.getByRole('button', { name, exact: true }).click() }
  await importImage()
  await add('噪点 NOISE')
  await page.getByRole('slider', { name: '强度', exact: true }).fill('0.8')
  await page.getByRole('slider', { name: '不透明度', exact: true }).fill('0.4')
  await page.getByLabel('混合模式', { exact: true }).selectOption('difference')
  await add('高斯模糊 GAUSSIAN BLUR')
  await page.getByRole('slider', { name: '模糊半径', exact: true }).fill('24')
  await page.getByRole('button', { name: '隐藏高斯模糊层 2', exact: true }).click()
  await page.locator('.layer-row').nth(1).dragTo(page.locator('.layer-row').nth(0))
  await page.locator('.layer-select').nth(1).click()
  const before = await pixels()
  const saved = await page.evaluate((key) => localStorage.getItem(key), key)
  assert.doesNotMatch(saved, /private-recovery|imagePixels|data:|blob:|originalWidth/)
  assert.deepEqual(Object.keys(JSON.parse(saved)).sort(), ['layers', 'needsImageReimport', 'selectedLayerId', 'version', 'view'])
  await page.reload()
  await page.getByText('原始图片未保存，请重新导入图片以继续编辑。', { exact: true }).waitFor()
  assert.equal(await page.locator('canvas.image-preview').count(), 0)
  assert.equal(await page.locator('.layer-row').count(), 2)
  assert.equal(await page.getByRole('button', { name: '显示高斯模糊层 1', exact: true }).count(), 1)
  assert.equal(await page.getByRole('slider', { name: '强度', exact: true }).inputValue(), '0.8')
  assert.equal(await page.getByRole('slider', { name: '不透明度', exact: true }).inputValue(), '0.4')
  assert.equal(await page.getByLabel('混合模式', { exact: true }).inputValue(), 'difference')
  assert.equal(await page.getByRole('button', { name: '↶ 撤销', exact: true }).isDisabled(), true)
  const screenshot = join(tmpdir(), 'theshadrr-recovery.png')
  await page.screenshot({ path: screenshot })
  await page.reload()
  await page.getByText('编辑设置已恢复。', { exact: true }).waitFor()
  await importImage()
  assert.equal(await pixels(), before)
  for (const bad of ['{broken', JSON.stringify({ ...JSON.parse(saved), version: 0 }), JSON.stringify({ ...JSON.parse(saved), layers: [{ type: 'unknown' }] })]) {
    await page.evaluate(({ key, bad }) => localStorage.setItem(key, bad), { key, bad })
    await page.reload()
    await page.getByText('给图像一点新想法。', { exact: true }).waitFor()
    assert.equal(await page.locator('.layer-row').count(), 0)
    await importImage()
    await add('噪点 NOISE')
    assert.equal(await page.locator('.layer-row').count(), 1)
  }
  assert.deepEqual(errors, [])
  assert.deepEqual(uploads, [])
  console.log(`PASS: actual reload, effect order/visibility/parameters/opacity/blend/selection, repeated reload, no stored image or upload, reimport renders identical pixels, corrupt/obsolete/invalid recovery. Screenshot: ${screenshot}`)
} finally { await browser.close() }
