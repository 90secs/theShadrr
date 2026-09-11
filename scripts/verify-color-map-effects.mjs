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
    const gradient = context.createLinearGradient(0, 0, 360, 0)
    gradient.addColorStop(0, '#000000'); gradient.addColorStop(0.5, '#808080'); gradient.addColorStop(1, '#ffffff')
    context.fillStyle = gradient; context.fillRect(0, 0, 360, 240)
    return canvas.toDataURL().split(',')[1]
  })
  await page.locator('input[type=file]').setInputFiles({ name: 'color-map-fixture.png', mimeType: 'image/png', buffer: Buffer.from(fixture, 'base64') })
  await page.getByText('color-map-fixture.png · 400 × 240', { exact: true }).waitFor()
  const settle = () => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  const pixels = async () => { await settle(); return page.locator('canvas.image-preview').evaluate((canvas) => canvas.toDataURL()) }
  const add = async (name) => { await page.getByRole('button', { name: '＋ 添加效果', exact: true }).click(); await page.getByRole('button', { name, exact: true }).click() }
  const range = async (name, value) => { await page.getByRole('slider', { name, exact: true }).fill(String(value)); await settle() }
  const original = await pixels()
  await add('色彩映射 COLOR MAP')
  const defaults = await pixels()
  assert.notEqual(defaults, original)
  let previous = defaults
  for (const [name, value] of [['阴影色', '#ff0000'], ['中间色', '#00ff00'], ['高光色', '#0000ff']]) {
    await page.getByLabel(name, { exact: true }).fill(value)
    const updated = await pixels()
    assert.notEqual(updated, previous, `${name} changes output`)
    previous = updated
  }
  const sample = await page.locator('canvas.image-preview').evaluate((canvas) => {
    const ctx = canvas.getContext('2d')
    return [0, 180, 359, 380].map((x) => [...ctx.getImageData(canvas.width / 2 - 200 + x, canvas.height / 2, 1, 1).data])
  })
  assert.ok(sample[0][0] > 250 && sample[0][1] < 5, 'shadow maps to red')
  assert.ok(sample[1][1] > 250 && sample[1][0] < 5, 'midtone maps to green')
  assert.ok(sample[2][2] > 250 && sample[2][1] < 5, 'highlight maps to blue')
  assert.equal(sample[3][3], 0, 'alpha preserved')
  await range('映射强度', 0)
  assert.equal(await pixels(), original)
  await range('映射强度', 0.5)
  assert.notEqual(await pixels(), original)
  assert.notEqual(await pixels(), previous)
  await page.getByRole('button', { name: '重置本层参数' }).click()
  assert.equal(await pixels(), defaults)
  for (const [label, value] of [['阴影色', '#172554'], ['中间色', '#a3e635'], ['高光色', '#fff7ed']]) assert.equal(await page.getByLabel(label, { exact: true }).inputValue(), value)
  await page.getByRole('button', { name: '隐藏色彩映射层 1', exact: true }).click()
  assert.equal(await pixels(), original)
  await page.getByRole('button', { name: '显示色彩映射层 1', exact: true }).click()
  assert.equal(await pixels(), defaults)
  await range('不透明度', 0)
  assert.equal(await pixels(), original)
  await range('不透明度', 0.5)
  assert.notEqual(await pixels(), defaults)
  await range('不透明度', 1)
  const blends = []
  for (const mode of ['normal', 'multiply', 'screen', 'overlay', 'soft-light', 'hard-light', 'color-dodge', 'difference']) {
    await page.getByLabel('混合模式', { exact: true }).selectOption(mode)
    blends.push(await pixels())
  }
  assert.equal(new Set(blends).size, 8)
  await page.getByLabel('混合模式', { exact: true }).selectOption('normal')
  await add('噪点 NOISE')
  await range('强度', 0.8)
  await range('尺寸', 10)
  const ordered = await pixels()
  await page.locator('.layer-row').nth(1).dragTo(page.locator('.layer-row').nth(0))
  assert.notEqual(await pixels(), ordered)
  await page.locator('.layer-select').nth(1).click()
  assert.equal(await page.getByLabel('阴影色', { exact: true }).inputValue(), '#172554')
  await page.getByRole('button', { name: '删除噪点层 1', exact: true }).click()
  assert.equal(await pixels(), defaults)
  await page.setViewportSize({ width: 1024, height: 800 })
  await settle()
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  const screenshot = join(tmpdir(), 'theshadrr-color-map-effects.png')
  await page.screenshot({ path: screenshot })
  assert.deepEqual(errors, [])
  assert.equal(await page.getByRole('alert').count(), 0)
  console.log(`PASS: colors map shadows/midtones/highlights, intensity, reset, visibility, opacity, 8 blends, drag order, selection/removal, alpha, 1024px layout. Screenshot: ${screenshot}`)
} finally { await browser.close() }
