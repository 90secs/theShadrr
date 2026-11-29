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
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(process.env.PREVIEW_URL || 'http://127.0.0.1:5174')
  assert.equal(await page.evaluate(() => Boolean(document.createElement('canvas').getContext('webgl2'))), true)

  const fixtures = await page.evaluate(() => {
    const png = (name, width, height, draw) => {
      const canvas = Object.assign(document.createElement('canvas'), { width, height })
      draw(canvas.getContext('2d'))
      return { name, base64: canvas.toDataURL().split(',')[1] }
    }
    return [
      png('poster.png', 96, 64, (context) => {
        context.fillStyle = '#808080'
        context.fillRect(0, 0, 72, 64)
        context.fillStyle = 'rgba(128,128,128,0.5)'
        context.fillRect(76, 12, 12, 12)
      }),
      png('logo.png', 32, 24, (context) => {
        context.fillStyle = '#ff4000'
        context.fillRect(4, 4, 20, 12)
        context.clearRect(12, 8, 4, 4)
        context.fillStyle = 'rgba(255,64,0,0.5)'
        context.fillRect(1, 3, 2, 4)
      }),
    ]
  })

  const button = (name) => page.getByRole('button', { name, exact: true })
  const label = (name) => page.getByLabel(name, { exact: true })
  const slider = (name) => page.getByRole('slider', { name, exact: true })
  const rows = page.getByRole('list', { name: '图层从前到后' }).getByRole('listitem')
  const layerNames = () => rows.locator('.layer-name').allTextContents()
  const logoRow = rows.filter({ has: button('logo.png') })
  const ditherRow = rows.filter({ has: page.getByRole('button', { name: /^有序抖动/ }) })
  const exportToggle = button('导出图像 ↗')
  const settle = async () => {
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    await page.locator('.canvas-space[aria-busy="false"]').waitFor()
    assert.equal(await page.getByRole('alert').count(), 0)
  }
  const download = async (format = 'png') => {
    await settle()
    await exportToggle.click()
    await label('导出格式').selectOption(format)
    if (format !== 'png') await slider('导出质量').fill('1')
    const downloaded = page.waitForEvent('download')
    await button('下载图片').click()
    const file = await downloaded
    assert.equal(await file.failure(), null)
    assert.equal(file.suggestedFilename(), `poster-theshadrr.${format}`)
    const bytes = await readFile(await file.path())
    if (format === 'png') assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
    if (format === 'jpg') assert.equal(bytes.subarray(0, 3).toString('hex'), 'ffd8ff')
    if (format === 'webp') {
      assert.equal(bytes.subarray(0, 4).toString('ascii'), 'RIFF')
      assert.equal(bytes.subarray(8, 12).toString('ascii'), 'WEBP')
    }
    const result = await page.evaluate(async ({ base64, mime }) => {
      const image = new Image()
      image.src = `data:${mime};base64,${base64}`
      await image.decode()
      const { width, height } = image
      const canvas = Object.assign(document.createElement('canvas'), { width, height })
      const context = canvas.getContext('2d')
      context.drawImage(image, 0, 0)
      return { width, height, pixels: [...context.getImageData(0, 0, width, height).data] }
    }, { base64: bytes.toString('base64'), mime: format === 'jpg' ? 'image/jpeg' : `image/${format}` })
    assert.deepEqual([result.width, result.height], [96, 64], `${format} uses the poster's canvas size`)
    await exportToggle.click()
    return result
  }
  const pixel = ({ width, pixels }, x, y) => pixels.slice((y * width + x) * 4, (y * width + x) * 4 + 4)
  const assertPreviewMatches = async (png) => {
    const difference = await page.locator('canvas.image-preview').evaluate((canvas, { width, height, pixels }) => {
      const source = Object.assign(document.createElement('canvas'), { width, height })
      source.getContext('2d').putImageData(new ImageData(Uint8ClampedArray.from(pixels), width, height), 0, 0)
      const centered = Object.assign(document.createElement('canvas'), { width: canvas.width, height: canvas.height })
      const context = centered.getContext('2d')
      context.drawImage(source, (canvas.width - width) / 2, (canvas.height - height) / 2)
      const expected = context.getImageData(0, 0, canvas.width, canvas.height).data
      const actual = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
      let maximum = 0
      for (let i = 0; i < actual.length; i++) maximum = Math.max(maximum, Math.abs(actual[i] - expected[i]))
      return maximum
    }, png)
    assert.ok(difference <= 2, `preview and PNG differ by ${difference} at 100%`)
  }

  await label('选择本地图片').setInputFiles(fixtures.map(({ name, base64 }) => ({ name, mimeType: 'image/png', buffer: Buffer.from(base64, 'base64') })))
  await button('logo.png').waitFor()
  await button('poster.png').click()
  await button('＋ 添加效果').click()
  await button('有序抖动 ORDERED DITHER').click()
  await label('色彩模式').selectOption('monochrome')
  await slider('色阶数量').fill('2')
  await slider('图案尺寸').fill('1')
  assert.deepEqual(await layerNames(), ['logo.png', '有序抖动02', 'poster.png'])

  const white = [255, 255, 255, 255]
  const black = [0, 0, 0, 255]
  const orange = [255, 64, 0, 255]
  const clear = [0, 0, 0, 0]
  const logoAbove = await download()
  assert.deepEqual(pixel(logoAbove, 36, 24), orange)
  assert.deepEqual(pixel(logoAbove, 37, 24), orange)
  assert.deepEqual(pixel(logoAbove, 44, 28), white, 'the transparent opening shows the dithered poster')
  assert.deepEqual(pixel(logoAbove, 45, 28), black)
  assert.deepEqual(pixel(logoAbove, 33, 24), [128, 32, 0, 255], 'the logo edge blends with the black dither cell underneath')
  await assertPreviewMatches(logoAbove)

  await button('上移有序抖动层 2').click()
  assert.deepEqual(await layerNames(), ['有序抖动01', 'logo.png', 'poster.png'])
  const logoBelow = await download()
  assert.deepEqual(pixel(logoBelow, 36, 24), white)
  assert.deepEqual(pixel(logoBelow, 37, 24), black)
  assert.deepEqual(pixel(logoBelow, 44, 28), white)
  assert.deepEqual(pixel(logoBelow, 45, 28), black)
  assert.deepEqual(pixel(logoBelow, 33, 24), black, 'dither sees the already composited logo edge')
  assert.deepEqual(pixel(logoBelow, 80, 16), [255, 255, 255, 128])
  assert.deepEqual(pixel(logoBelow, 92, 60), clear)
  await assertPreviewMatches(logoBelow)

  const jpg = await download('jpg')
  assert.ok(pixel(jpg, 92, 60).every((channel) => channel >= 245), 'JPG fills transparent canvas with white')
  const webp = await download('webp')
  assert.equal(pixel(webp, 80, 16)[3], 128)
  assert.deepEqual(pixel(webp, 92, 60), clear)
  assert.ok(pixel(webp, 36, 24).slice(0, 3).every((channel) => channel >= 230))
  assert.ok(pixel(webp, 37, 24).slice(0, 3).every((channel) => channel <= 25))

  await logoRow.dragTo(ditherRow)
  assert.deepEqual(await layerNames(), ['logo.png', '有序抖动02', 'poster.png'])
  const afterDrag = await download()
  assert.deepEqual(afterDrag, logoAbove, 'dragging the image across the effect restores the original pixels')
  await assertPreviewMatches(afterDrag)

  await button('下移有序抖动层 2').click()
  assert.deepEqual(await layerNames(), ['logo.png', 'poster.png', '有序抖动03'])
  const ditherAtBottom = await download()
  assert.deepEqual(pixel(ditherAtBottom, 36, 24), orange)
  assert.deepEqual(pixel(ditherAtBottom, 44, 28), [128, 128, 128, 255], 'an effect below both images leaves the poster untouched')
  assert.deepEqual(pixel(ditherAtBottom, 92, 60), clear)
  await assertPreviewMatches(ditherAtBottom)

  await ditherRow.dragTo(logoRow)
  assert.deepEqual(await layerNames(), ['有序抖动01', 'logo.png', 'poster.png'])
  assert.deepEqual(await download(), logoBelow, 'dragging the effect across both images produces the same composited pixels')
  assert.deepEqual(errors, [])
  console.log('PASS: interleaved insertion, drag and arrows, transparent logo and effect scope, preview and PNG parity, fixed-size PNG/JPG/WebP.')
} finally {
  await browser.close()
}
