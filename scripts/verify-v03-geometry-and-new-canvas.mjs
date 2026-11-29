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
  const page = await browser.newPage({ viewport: { width: 1024, height: 768 }, deviceScaleFactor: 2 })
  page.setDefaultTimeout(8000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.addInitScript(() => {
    window.webglDraws = 0
    const drawArrays = WebGL2RenderingContext.prototype.drawArrays
    WebGL2RenderingContext.prototype.drawArrays = function (...args) {
      window.webglDraws++
      return drawArrays.apply(this, args)
    }
  })
  await page.goto(process.env.PREVIEW_URL || 'http://127.0.0.1:5174')
  assert.equal(await page.evaluate(() => Boolean(document.createElement('canvas').getContext('webgl2'))), true)

  const files = await page.evaluate(() => [
    { name: 'poster.png', width: 800, height: 400, color: '#204080' },
    { name: 'logo.png', width: 60, height: 40, color: '#fc4010' },
  ].map(({ name, width, height, color }) => {
    const canvas = Object.assign(document.createElement('canvas'), { width, height })
    const context = canvas.getContext('2d')
    context.fillStyle = color
    context.fillRect(0, 0, width, height)
    return { name, base64: canvas.toDataURL().split(',')[1] }
  }))
  const button = (name) => page.getByRole('button', { name, exact: true })
  const number = (name) => page.getByRole('spinbutton', { name, exact: true })
  const select = (name) => page.getByRole('combobox', { name, exact: true })
  const slider = (name) => page.getByRole('slider', { name, exact: true })
  const undo = button('↶ 撤销')
  const redo = button('↷ 重做')
  const reset = button('重置本层参数')
  const newCanvas = button('新建画布')
  const layers = page.getByRole('list', { name: '图层从前到后' })
  const preview = page.locator('canvas.image-preview')
  const input = page.getByLabel('选择本地图片')
  const upload = (fixtures) => input.setInputFiles(fixtures.map(({ name, base64 }) => ({ name, mimeType: 'image/png', buffer: Buffer.from(base64, 'base64') })))
  const setNumber = async (name, value) => {
    const field = number(name)
    await field.fill(String(value))
    await field.press('Enter')
  }
  const position = async () => [Number(await number('X 位置').inputValue()), Number(await number('Y 位置').inputValue())]
  const settle = async () => {
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    await page.locator('.canvas-space[aria-busy="false"]').waitFor()
  }
  const download = async () => {
    await settle()
    const exportToggle = button('导出图像 ↗')
    await exportToggle.click()
    const downloaded = page.waitForEvent('download')
    await button('下载图片').click()
    const file = await downloaded
    assert.equal(await file.failure(), null)
    const bytes = await readFile(await file.path())
    await exportToggle.click()
    return bytes
  }
  const pixelsAt = (png, points) => page.evaluate(async ({ base64, points }) => {
    const image = new Image()
    image.src = 'data:image/png;base64,' + base64
    await image.decode()
    const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height })
    const context = canvas.getContext('2d')
    context.drawImage(image, 0, 0)
    return points.map(([x, y]) => Array.from(context.getImageData(x, y, 1, 1).data))
  }, { base64: png.toString('base64'), points })
  const previewPixel = (x, y) => preview.evaluate((canvas, { x, y }) =>
    Array.from(canvas.getContext('2d').getImageData(Math.round(x * devicePixelRatio), Math.round(y * devicePixelRatio), 1, 1).data), { x, y })
  const blue = [32, 64, 128, 255]
  const red = [252, 64, 16, 255]

  await upload(files)
  await button('logo.png').waitFor()
  assert.deepEqual(await position(), [370, 180])
  assert.equal(await number('等比缩放').inputValue(), '1')
  await setNumber('X 位置', 120)
  await number('Y 位置').fill('85')
  await number('Y 位置').press('Tab')
  await setNumber('等比缩放', 2)
  assert.deepEqual(await position(), [120, 85])
  assert.equal(await number('等比缩放').inputValue(), '2')
  const baseline = await download()
  assert.deepEqual([baseline.readUInt32BE(16), baseline.readUInt32BE(20)], [800, 400])
  assert.deepEqual(await pixelsAt(baseline, [[119, 90], [120, 85], [239, 164], [240, 164], [130, 165]]), [blue, red, red, blue, blue])

  const bounds = await preview.boundingBox()
  const originX = (bounds.width - 470) / 2
  const originY = (bounds.height - 235) / 2
  const startX = bounds.x + originX + 94
  const startY = bounds.y + originY + 70
  await page.mouse.move(startX, startY)
  await page.mouse.down()
  await page.mouse.move(startX + 23.5, startY - 12, { steps: 3 })
  await page.keyboard.down('Space')
  assert.equal(await preview.evaluate((canvas) => getComputedStyle(canvas).cursor), 'move')
  await page.mouse.move(startX + 47, startY - 23.5, { steps: 3 })
  await page.mouse.up()
  await page.keyboard.up('Space')
  const [x, y] = await position()
  assert.ok(Math.abs(x - 200) < 2 && Math.abs(y - 45) < 2, 'a 47 × −23.5 CSS-pixel drag moves the image 80 × −40 canvas pixels at this fit')
  const moved = await download()
  assert.deepEqual(await pixelsAt(moved, [[140, 90], [280, 70]]), [blue, red])
  await undo.click()
  assert.deepEqual(await position(), [120, 85])
  assert.deepEqual(await download(), baseline)
  await redo.click()
  assert.deepEqual(await download(), moved)

  const gpuDraws = await page.evaluate(() => window.webglDraws)
  await button('logo.png').click()
  assert.deepEqual(await previewPixel(originX + 10, bounds.height / 2), blue)
  await page.keyboard.down('Space')
  await page.mouse.move(startX, startY)
  await page.mouse.down()
  await page.mouse.move(startX + 48, startY, { steps: 2 })
  await page.keyboard.up('Space')
  assert.equal(await preview.evaluate((canvas) => getComputedStyle(canvas).cursor), 'grabbing')
  await page.mouse.move(startX + 96, startY, { steps: 2 })
  await page.mouse.up()
  await settle()
  assert.deepEqual(await position(), [x, y])
  assert.deepEqual(await previewPixel(originX + 10, bounds.height / 2), [0, 0, 0, 0], 'Space pans the painted preview')

  await number('X 位置').focus()
  await page.keyboard.down('Space')
  await page.mouse.move(startX, startY)
  await page.mouse.down()
  await page.mouse.move(startX - 96, startY, { steps: 4 })
  await page.mouse.up()
  await page.keyboard.up('Space')
  await settle()
  assert.deepEqual(await position(), [x, y])
  assert.deepEqual(await previewPixel(originX + 10, bounds.height / 2), blue, 'Space can pan immediately after focusing a number field')

  await button('放大预览').click()
  await settle()
  assert.equal(await page.evaluate(() => window.webglDraws), gpuDraws, 'view gestures reuse the rendered pixels')
  assert.deepEqual(await download(), moved, 'pan and zoom leave the downloaded pixels and dimensions identical')

  await page.mouse.move(startX, startY)
  await page.mouse.down()
  await page.mouse.move(startX + 15, startY, { steps: 3 })
  const canceledPosition = await position()
  assert.ok(Math.abs(canceledPosition[0] - x - 20.43) < 2, '15 CSS pixels at 125% zoom move the image by roughly 20.43 canvas pixels')
  assert.equal(canceledPosition[1], y)
  await preview.dispatchEvent('pointercancel', { pointerId: 1 })
  await page.mouse.move(startX + 30, startY)
  await page.mouse.up()
  assert.deepEqual(await position(), canceledPosition)
  await undo.click()
  assert.deepEqual(await position(), [x, y])

  await page.mouse.move(startX, startY)
  await page.mouse.down()
  await page.mouse.move(startX + 15, startY, { steps: 3 })
  const positionBeforeFieldEdit = await position()
  await setNumber('X 位置', 77)
  await page.mouse.move(startX + 30, startY)
  await page.mouse.up()
  assert.deepEqual(await position(), [77, y])
  await undo.click()
  assert.deepEqual(await position(), positionBeforeFieldEdit)
  await undo.click()
  assert.deepEqual(await position(), [x, y], 'editing a number after leaving the canvas takes a separate undo step')

  await page.mouse.move(startX, startY)
  await page.mouse.down()
  await page.mouse.move(startX + 15, startY, { steps: 3 })
  assert.notDeepEqual(await position(), [x, y])
  await undo.press('Enter')
  await page.mouse.move(startX + 30, startY, { steps: 3 })
  await page.mouse.up()
  assert.deepEqual(await position(), [x, y], 'keyboard undo ends the drag even when the pointer is still down')

  await slider('不透明度').fill('0.4')
  await select('混合模式').selectOption('screen')
  await button('下移logo.png').click()
  await button('隐藏logo.png').click()
  assert.equal(await reset.getAttribute('title'), '重置本层参数')
  await reset.press('Space')
  assert.deepEqual(await position(), [370, 180])
  assert.equal(await number('等比缩放').inputValue(), '1')
  assert.equal(await slider('不透明度').inputValue(), '0.4')
  assert.equal(await select('混合模式').inputValue(), 'screen')
  assert.equal(await button('显示logo.png').isVisible(), true)
  assert.equal(await layers.getByRole('listitem').last().getByRole('button', { name: 'logo.png', exact: true }).isVisible(), true)

  await button('适应画布').click()
  await button('poster.png').click()
  await button('＋ 添加效果').click()
  await button('网格渐变 MESH GRADIENT').click()
  await settle()
  const point = async () => [Number(await slider('X 位置').inputValue()), Number(await slider('Y 位置').inputValue())]
  const meshX = bounds.x + originX + 94
  const meshY = bounds.y + originY + 58.75
  assert.deepEqual(await point(), [0.2, 0.25])
  await preview.focus()
  await page.keyboard.down('Space')
  await page.mouse.move(meshX, meshY)
  await page.mouse.down()
  await page.mouse.move(meshX + 47, meshY + 23.5, { steps: 4 })
  await page.mouse.up()
  await page.keyboard.up('Space')
  assert.deepEqual(await point(), [0.2, 0.25], 'Space moves the view even when the drag starts on a mesh handle')
  await undo.click()
  await settle()

  await page.mouse.move(meshX, meshY)
  await page.mouse.down()
  await page.mouse.move(meshX + 47, meshY + 23.5, { steps: 6 })
  await page.mouse.up()
  assert.deepEqual(await point(), [0.3, 0.35])
  await undo.click()
  assert.deepEqual(await point(), [0.2, 0.25])
  await redo.click()
  await slider('不透明度').fill('0.65')
  await select('混合模式').selectOption('multiply')
  await reset.press('Enter')
  assert.deepEqual(await point(), [0.2, 0.25])
  assert.equal(await slider('不透明度').inputValue(), '0.65')
  assert.equal(await select('混合模式').inputValue(), 'multiply')

  const restoredPng = await download()
  await button('放大预览').click()
  await button('导出图像 ↗').click()
  await newCanvas.click()
  assert.equal(await page.getByRole('region', { name: '导出设置' }).count(), 0)
  assert.equal(await button('＋ 导入图片').isVisible(), true)
  assert.equal(await layers.count(), 0)
  assert.equal(await preview.count(), 0)
  assert.equal(await page.getByText('100%', { exact: true }).isVisible(), true)
  assert.equal(await newCanvas.isDisabled(), true)
  await undo.click()
  assert.equal(await page.getByText('125%', { exact: true }).isVisible(), true)
  assert.deepEqual(await download(), restoredPng, 'one undo restores the old image pixels and effects')
  await redo.click()
  assert.equal(await layers.count(), 0)
  await undo.click()

  await button('删除poster.png').click()
  await button('删除logo.png').click()
  assert.equal(await layers.getByRole('listitem').count(), 1)
  assert.equal(await page.getByText('800 × 400', { exact: true }).isVisible(), true)
  assert.equal(await preview.isVisible(), true)
  assert.equal(await button('导出图像 ↗').isDisabled(), true)
  await newCanvas.click()
  await upload(files.slice(1))
  await button('logo.png').waitFor()
  assert.equal(await layers.getByRole('listitem').count(), 1)
  const replacement = await download()
  assert.deepEqual([replacement.readUInt32BE(16), replacement.readUInt32BE(20)], [60, 40])

  assert.equal(await page.locator('.topbar').evaluate((header) => {
    const bounds = header.getBoundingClientRect()
    return Array.from(header.children).filter((child) => child.getClientRects().length > 0).every((child) => {
      const rect = child.getBoundingClientRect()
      return rect.left >= bounds.left && rect.right <= bounds.right && Math.abs((rect.top + rect.bottom - bounds.top - bounds.bottom) / 2) < 2
    })
  }), true, 'the 1024px desktop header fits on one row')
  assert.deepEqual(errors, [])
  console.log('PASS: image geometry and grouped gestures, keyboard reset, mesh and Space priority, preview caching and fixed export pixels, new canvas undo, and 1024px layout.')
} finally {
  await browser.close()
}
