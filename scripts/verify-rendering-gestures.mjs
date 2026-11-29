// Production-browser acceptance. Optional argument: Playwright index.mjs URL.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
const { chromium } = await import(process.argv[2] || 'playwright')
const browser = await chromium.launch({
  headless: true,
  ...(process.env.BROWSER_EXECUTABLE_PATH
    ? { executablePath: process.env.BROWSER_EXECUTABLE_PATH, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }
    : { channel: 'msedge' }),
})
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  // Observe real GPU submissions, without replacing rendering or document APIs.
  await page.addInitScript(() => {
    window.renderObservations = []
    const draw = WebGL2RenderingContext.prototype.drawArrays
    WebGL2RenderingContext.prototype.drawArrays = function (...args) {
      window.renderObservations.push({ status: document.querySelector('.statusbar [role=status]')?.textContent, busy: document.querySelector('.canvas-space')?.getAttribute('aria-busy') })
      return draw.apply(this, args)
    }
  })
  await page.goto(process.env.PREVIEW_URL || 'http://127.0.0.1:5174')
  const fixture = await page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = 1024; canvas.height = 768
    const context = canvas.getContext('2d')
    const gradient = context.createLinearGradient(0, 0, 1024, 768)
    gradient.addColorStop(0, '#172554'); gradient.addColorStop(1, '#a3e635')
    context.fillStyle = gradient; context.fillRect(0, 0, 1024, 768)
    return canvas.toDataURL().split(',')[1]
  })
  await page.getByLabel('选择本地图片', { exact: true }).setInputFiles({ name: 'gestures.png', mimeType: 'image/png', buffer: Buffer.from(fixture, 'base64') })
  await page.getByText('gestures.png · 1024 × 768', { exact: true }).waitFor()
  const settle = async () => {
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve)))))
    await page.waitForFunction(() => document.querySelector('.canvas-space')?.getAttribute('aria-busy') === 'false')
  }
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('theShadrr.editor.v2')))
  const meshPoints = async () => (await saved()).layers.find((layer) => layer.type === 'mesh-gradient').parameters.points
  const undo = page.getByRole('button', { name: '↶ 撤销', exact: true })
  const redo = page.getByRole('button', { name: '↷ 重做', exact: true })
  const canvas = page.locator('canvas.image-preview')
  await settle()
  const bounds = await canvas.boundingBox()
  const panStart = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 }
  await page.keyboard.down('Space')
  await page.mouse.move(panStart.x, panStart.y); await page.mouse.down()
  await page.mouse.move(panStart.x + 90, panStart.y + 30, { steps: 80 }); await page.mouse.up()
  await page.keyboard.up('Space')
  assert.deepEqual((await saved()).view.pan, { x: 90, y: 30 })
  await undo.click()
  assert.deepEqual((await saved()).view.pan, { x: 0, y: 0 })
  await redo.click()
  assert.deepEqual((await saved()).view.pan, { x: 90, y: 30 })
  await undo.click()
  // A canceled pointer still keeps its visible edits as one gesture.
  await page.keyboard.down('Space')
  await page.mouse.move(panStart.x, panStart.y); await page.mouse.down()
  await page.mouse.move(panStart.x + 20, panStart.y, { steps: 10 })
  await canvas.dispatchEvent('pointercancel', { pointerId: 1 })
  await page.mouse.up()
  await page.keyboard.up('Space')
  await page.getByRole('button', { name: '放大预览', exact: true }).click()
  await undo.click()
  assert.equal((await saved()).view.zoom, 1)
  assert.equal((await saved()).view.pan.x, 20)
  await undo.click()
  assert.deepEqual((await saved()).view.pan, { x: 0, y: 0 })
  const add = async (name) => {
    await page.getByRole('button', { name: '＋ 添加效果', exact: true }).click()
    await page.getByRole('button', { name, exact: true }).click()
    await settle()
  }
  await add('网格渐变 MESH GRADIENT')
  const before = await meshPoints()
  const fit = Math.min((bounds.width - 48) / 1024, (bounds.height - 48) / 768, 1)
  const start = { x: bounds.x + (bounds.width - 1024 * fit) / 2 + before[0].x * 1024 * fit, y: bounds.y + (bounds.height - 768 * fit) / 2 + before[0].y * 768 * fit }
  await page.mouse.move(start.x, start.y); await page.mouse.down()
  await page.mouse.move(start.x + 90, start.y + 30, { steps: 65 }); await page.mouse.up()
  const after = await meshPoints()
  assert.notDeepEqual(after, before)
  await undo.click()
  assert.deepEqual(await meshPoints(), before)
  await redo.click()
  assert.deepEqual(await meshPoints(), after)
  await add('高斯模糊 GAUSSIAN BLUR')
  await page.getByRole('slider', { name: '模糊半径', exact: true }).fill('64')
  await settle()
  const observations = await page.evaluate(() => window.renderObservations)
  assert.ok(observations.length > 0)
  assert.ok(observations.every(({ status, busy }) => status.includes('正在本地处理效果链') && busy === 'true'), JSON.stringify(observations.filter(({ busy }) => busy !== 'true')))
  assert.match(await page.locator('.statusbar [role=status]').innerText(), /实验室就绪/)
  const submissions = observations.length
  await page.getByRole('button', { name: '放大预览', exact: true }).click()
  await settle()
  assert.equal(await page.evaluate(() => window.renderObservations.length), submissions, 'cached view changes do not rerender the effect chain')
  await page.screenshot({ path: join(tmpdir(), 'theshadrr-rendering-gestures.png') })
  assert.deepEqual(errors, [])
  assert.equal(await page.getByRole('alert').count(), 0)
  console.log('PASS: production GPU submissions have visible processing status; completion restores ready; cached view changes avoid GPU work; 80-move pan and 65-move mesh drag each undo/redo in one step; cancellation ends the gesture; no browser errors. Screenshot: ' + join(tmpdir(), 'theshadrr-rendering-gestures.png'))
} finally { await browser.close() }
