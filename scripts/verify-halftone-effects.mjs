// Run against local Vite. Optional argument: URL to Playwright's index.mjs.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
const { chromium } = await import(process.argv[2] || 'playwright')
const browser = await chromium.launch({ channel: 'msedge', headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(process.env.PREVIEW_URL || 'http://127.0.0.1:5174')
  const fixture = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 400; canvas.height = 240
    const context = canvas.getContext('2d')
    const gradient = context.createLinearGradient(0, 0, 360, 200)
    gradient.addColorStop(0, '#202040'); gradient.addColorStop(0.5, '#b08060'); gradient.addColorStop(1, '#eeeeff')
    context.fillStyle = gradient; context.fillRect(0, 0, 360, 240)
    return canvas.toDataURL().split(',')[1]
  })
  await page.locator('input[type=file]').setInputFiles({ name: 'halftone-fixture.png', mimeType: 'image/png', buffer: Buffer.from(fixture, 'base64') })
  await page.getByText('halftone-fixture.png · 400 × 240', { exact: true }).waitFor()
  const settle = () => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  const pixels = async () => { await settle(); return page.locator('canvas.image-preview').evaluate((canvas) => canvas.toDataURL()) }
  const add = async (name) => { await page.getByRole('button', { name: '＋ 添加效果', exact: true }).click(); await page.getByRole('button', { name, exact: true }).click() }
  const range = async (name, value) => { await page.getByRole('slider', { name, exact: true }).fill(String(value)); await settle() }
  const original = await pixels()
  await add('半调 HALFTONE')
  const defaults = await pixels()
  assert.notEqual(defaults, original)
  await page.getByRole('button', { name: '隐藏半调层 1', exact: true }).click()
  assert.equal(await pixels(), original)
  await page.getByRole('button', { name: '显示半调层 1', exact: true }).click()
  assert.equal(await pixels(), defaults)
  await range('不透明度', 0)
  assert.equal(await pixels(), original)
  await range('不透明度', 0.5)
  assert.notEqual(await pixels(), defaults)
  await range('不透明度', 1)
  let previous = defaults
  for (const [name, value] of [['点尺寸', 20], ['角度', 15], ['对比度', 1.8]]) {
    await range(name, value)
    const updated = await pixels()
    assert.notEqual(updated, previous, `${name} visibly updates output`)
    previous = updated
  }
  const shapes = [previous]
  for (const shape of ['square', 'diamond']) {
    await page.getByLabel('形状', { exact: true }).selectOption(shape)
    shapes.push(await pixels())
  }
  assert.equal(new Set(shapes).size, 3)
  for (const mode of ['normal', 'multiply', 'screen', 'overlay', 'soft-light', 'hard-light', 'color-dodge', 'difference']) {
    await page.getByLabel('混合模式', { exact: true }).selectOption(mode)
    assert.notEqual(await pixels(), original, `${mode} applies halftone`)
  }
  await page.getByLabel('混合模式', { exact: true }).selectOption('normal')
  await page.getByRole('button', { name: '重置本层参数' }).click()
  assert.equal(await pixels(), defaults)
  assert.equal(await page.getByLabel('形状', { exact: true }).inputValue(), 'circle')
  await add('噪点 NOISE')
  await range('强度', 0.8)
  await range('尺寸', 10)
  const ordered = await pixels()
  await page.locator('.layer-row').nth(1).dragTo(page.locator('.layer-row').nth(0))
  assert.notEqual(await pixels(), ordered, 'mixed effect order changes output')
  await page.locator('.layer-select').nth(1).click()
  assert.equal(await page.getByRole('slider', { name: '点尺寸', exact: true }).inputValue(), '8')
  const alpha = await page.locator('canvas.image-preview').evaluate((canvas) => canvas.getContext('2d').getImageData(canvas.width / 2 + 180, canvas.height / 2, 1, 1).data[3])
  assert.equal(alpha, 0)
  await page.getByRole('button', { name: '删除噪点层 1', exact: true }).click()
  assert.equal(await pixels(), defaults)
  await page.setViewportSize({ width: 1024, height: 800 })
  await settle()
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  const screenshot = join(tmpdir(), 'theshadrr-halftone-effects.png')
  await page.screenshot({ path: screenshot })
  assert.deepEqual(errors, [])
  assert.equal(await page.getByRole('alert').count(), 0)
  console.log(`PASS: halftone visible, all parameters and shapes, reset, opacity, 8 blend modes, mixed drag order, selection/removal, alpha, 1024px layout. Screenshot: ${screenshot}`)
} finally { await browser.close() }
