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
    canvas.width = 300; canvas.height = 150
    const context = canvas.getContext('2d')
    context.fillStyle = '#808080'; context.fillRect(0, 0, 250, 150)
    context.fillStyle = '#ff0000'; context.fillRect(0, 0, 20, 20)
    return canvas.toDataURL().split(',')[1]
  })
  await page.locator('input[type=file]').setInputFiles({ name: 'noise-fixture.png', mimeType: 'image/png', buffer: Buffer.from(fixture, 'base64') })
  await page.getByText('noise-fixture.png · 300 × 150', { exact: true }).waitFor()
  const settle = () => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  const pixels = async () => { await settle(); return page.locator('canvas.image-preview').evaluate((canvas) => canvas.toDataURL()) }
  const add = async () => { await page.getByRole('button', { name: '＋ 添加效果', exact: true }).click(); await page.getByRole('button', { name: '噪点 NOISE', exact: true }).click() }
  const range = async (name, value) => {
    await page.getByRole('slider', { name, exact: false }).fill(String(value))
    await settle()
  }
  const original = await pixels()
  await add()
  const defaultNoise = await pixels()
  assert.notEqual(defaultNoise, original, 'default noise must visibly change image')
  assert.equal(await page.getByRole('alert').count(), 0)
  await page.getByRole('button', { name: '隐藏噪点层 1', exact: true }).click()
  assert.equal(await pixels(), original, 'hidden noise restores original')
  await page.getByRole('button', { name: '显示噪点层 1', exact: true }).click()
  assert.equal(await pixels(), defaultNoise, 'seed is deterministic')
  await range('不透明度', 0)
  assert.equal(await pixels(), original, 'zero opacity restores original')
  await range('不透明度', 1)
  await range('强度', 0.9)
  await range('尺寸', 8)
  await page.getByLabel('彩色噪点', { exact: true }).check()
  await page.getByRole('spinbutton', { name: '随机种子' }).fill('42')
  const edited = await pixels()
  assert.notEqual(edited, defaultNoise)
  const modes = []
  for (const mode of ['normal', 'multiply', 'screen', 'overlay', 'soft-light', 'hard-light', 'color-dodge', 'difference']) {
    await page.getByLabel('混合模式', { exact: true }).selectOption(mode)
    modes.push(await pixels())
  }
  assert.equal(new Set(modes).size, 8, 'all eight blend modes yield distinct output')
  await page.getByLabel('混合模式', { exact: true }).selectOption('normal')
  await page.getByRole('button', { name: '重置本层参数' }).click()
  assert.equal(await pixels(), defaultNoise)
  await page.getByLabel('混合模式', { exact: true }).selectOption('multiply')
  await add()
  await range('强度', 0.7)
  await page.getByLabel('混合模式', { exact: true }).selectOption('screen')
  const ordered = await pixels()
  await page.locator('.layer-row').nth(1).dragTo(page.locator('.layer-row').nth(0))
  assert.notEqual(await pixels(), ordered, 'drag reorder changes composed output')
  assert.equal(await page.getByLabel('混合模式', { exact: true }).inputValue(), 'screen', 'selection follows stable layer identity')
  await page.locator('.layer-select').nth(1).click()
  assert.equal(await page.getByLabel('混合模式', { exact: true }).inputValue(), 'multiply')
  await page.getByRole('button', { name: '删除噪点层 2', exact: true }).click()
  assert.equal(await page.locator('.layer-row').count(), 1)
  // The transparent strip remains transparent after compositing; top-left red checks orientation.
  const alpha = await page.locator('canvas.image-preview').evaluate((canvas) => canvas.getContext('2d').getImageData(canvas.width / 2 + 130, canvas.height / 2, 1, 1).data[3])
  assert.equal(alpha, 0)
  await page.getByRole('button', { name: '删除噪点层 1', exact: true }).click()
  assert.equal(await pixels(), original)
  const corner = await page.locator('canvas.image-preview').evaluate((canvas) => [...canvas.getContext('2d').getImageData(canvas.width / 2 - 145, canvas.height / 2 - 70, 1, 1).data])
  assert.deepEqual(corner, [255, 0, 0, 255])
  await add()
  await page.setViewportSize({ width: 1024, height: 800 })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  await settle()
  const screenshot = join(tmpdir(), 'theshadrr-noise-effects.png')
  await page.screenshot({ path: screenshot })
  assert.deepEqual(errors, [])
  assert.equal(await page.getByRole('alert').count(), 0)
  console.log(`PASS: noise visible, deterministic seeds, parameters/reset, opacity, 8 blend modes, drag order, selection, removal, alpha/orientation, 1024px layout. Screenshot: ${screenshot}`)
} finally { await browser.close() }
