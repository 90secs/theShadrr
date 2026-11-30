// Run against Vite production preview. Optional first argument: Playwright module URL.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { launchBrowser, previewUrl } from './v03-browser.mjs'

const browser = await launchBrowser()

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => { if (message.type() === 'error' || /GL_INVALID/.test(message.text())) errors.push(message.text()) })
  await page.goto(previewUrl)
  assert.equal(await page.evaluate(() => Boolean(document.createElement('canvas').getContext('webgl2'))), true)

  const files = await page.evaluate(() => {
    const png = (name, width, height, draw) => {
      const canvas = Object.assign(document.createElement('canvas'), { width, height })
      draw(canvas.getContext('2d'))
      return { name, mimeType: 'image/png', base64: canvas.toDataURL().split(',')[1] }
    }
    return {
      poster: png('poster.png', 96, 64, (context) => {
        context.fillStyle = '#4080c0'
        context.fillRect(0, 0, 72, 64)
        context.clearRect(28, 38, 8, 8)
        context.fillStyle = 'rgba(64,128,192,0.5)'
        context.fillRect(28, 38, 8, 8)
      }),
      logo: png('logo.png', 72, 40, (context) => {
        context.fillStyle = '#c08040'
        context.fillRect(0, 0, 72, 40)
        context.clearRect(16, 26, 8, 8)
        context.fillStyle = 'rgba(192,128,64,0.5)'
        context.fillRect(16, 26, 8, 8)
        context.clearRect(26, 12, 10, 10)
        context.fillStyle = '#00ff00'
        context.fillRect(5, 2, 5, 4)
      }),
      wide: png('wide.png', 144, 48, (context) => {
        context.fillStyle = '#00ffff'
        context.fillRect(0, 0, 144, 48)
      }),
      thin: png('thin.png', 4096, 1, (context) => {
        context.fillStyle = '#ff0000'
        context.fillRect(0, 0, 4096, 1)
      }),
      oversized: png('oversized.png', 4097, 1, () => {}),
      blank: png('blank.png', 4, 4, () => {}),
      stripes: png('stripes.png', 64, 64, (context) => {
        context.fillStyle = '#ff0000'
        for (let x = 0; x < 64; x += 16) context.fillRect(x, 0, 5, 64)
      }),
      unsupported: { name: 'unsupported.gif', mimeType: 'image/gif', base64: btoa('GIF89a') },
      corrupt: { name: 'corrupt.png', mimeType: 'image/png', base64: btoa('\x89PNG\r\n\x1a\n') },
    }
  })

  const button = (name) => page.getByRole('button', { name, exact: true })
  const rows = page.getByRole('list', { name: '图层从前到后' }).getByRole('listitem')
  const row = (name) => rows.filter({ has: button(name) })
  const layerNames = () => rows.locator('.layer-name').allTextContents()
  const undo = button('↶ 撤销')
  const redo = button('↷ 重做')
  const ready = () => page.locator('.canvas-space[aria-busy="false"]').waitFor()
  const dropBatches = (...batches) => page.locator('.workspace').evaluate((workspace, dropped) => {
    for (const batch of dropped) {
      const transfer = new DataTransfer()
      for (const { name, mimeType, base64 } of batch) {
        transfer.items.add(new File([Uint8Array.from(atob(base64), (byte) => byte.charCodeAt(0))], name, { type: mimeType }))
      }
      workspace.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }))
    }
  }, batches)
  const drop = (...selected) => dropBatches(selected)
  const checkPixel = async (x, y, rgba) => {
    await page.waitForFunction(({ x, y, rgba }) => {
      const canvas = document.querySelector('canvas.image-preview')
      if (!canvas) return false
      const pixel = canvas.getContext('2d').getImageData(Math.floor((canvas.width - 96) / 2) + x, Math.floor((canvas.height - 64) / 2) + y, 1, 1).data
      return rgba.every((value, channel) => Math.abs(value - pixel[channel]) <= 3)
    }, { x, y, rgba }, { timeout: 3000 })
  }
  const exportToggle = button('导出图像 ↗')
  const exportPng = async (width = 96, height = 64) => {
    await exportToggle.click()
    const downloaded = page.waitForEvent('download')
    await button('下载图片').click()
    const file = await downloaded
    const bytes = await readFile(await file.path())
    assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
    const result = await page.evaluate(async (base64) => {
      const image = new Image()
      image.src = `data:image/png;base64,${base64}`
      await image.decode()
      const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height })
      const context = canvas.getContext('2d')
      context.drawImage(image, 0, 0)
      return { width: canvas.width, height: canvas.height, pixels: Array.from(context.getImageData(0, 0, canvas.width, canvas.height).data) }
    }, bytes.toString('base64'))
    assert.deepEqual([result.width, result.height], [width, height])
    await exportToggle.click()
    return (x, y) => result.pixels.slice((y * result.width + x) * 4, (y * result.width + x) * 4 + 4)
  }

  const selection = [files.unsupported, files.poster, files.corrupt, files.logo]
  const chooser = page.waitForEvent('filechooser')
  await button('＋ 导入图片').click()
  await (await chooser).setFiles(selection.map(({ name, mimeType, base64 }) => ({ name, mimeType, buffer: Buffer.from(base64, 'base64') })))
  await button('logo.png').waitFor({ timeout: 3000 })
  await ready()
  assert.deepEqual(await layerNames(), ['logo.png', 'poster.png'])
  assert.equal(await button('logo.png').getAttribute('aria-pressed'), 'true')
  assert.match(await page.locator('.import-message.error').innerText(), /unsupported\.gif[\s\S]*corrupt\.png/)
  await checkPixel(20, 20, [192, 128, 64, 255])
  await checkPixel(40, 26, [64, 128, 192, 255])
  await checkPixel(20, 15, [0, 255, 0, 255])
  await undo.click()
  assert.deepEqual(await layerNames(), [])
  assert.equal(await undo.isDisabled(), true)
  await redo.click()
  assert.deepEqual(await layerNames(), ['logo.png', 'poster.png'])
  assert.equal(await button('logo.png').getAttribute('aria-pressed'), 'true')
  await undo.click()
  await drop(files.corrupt, files.unsupported)
  await ready()
  assert.match(await page.locator('.import-message.error').innerText(), /corrupt\.png[\s\S]*unsupported\.gif/)
  assert.deepEqual(await layerNames(), [])
  assert.equal(await redo.isEnabled(), true)
  await redo.click()

  const modes = {
    normal: [192, 128, 64], multiply: [48, 64, 48], screen: [208, 192, 208], overlay: [96, 128, 161],
    'soft-light': [96, 128, 168], 'hard-light': [161, 128, 96], 'color-dodge': [255, 255, 255], difference: [128, 0, 128],
  }
  const blend = page.getByLabel('混合模式', { exact: true })
  assert.deepEqual(await blend.locator('option').evaluateAll((options) => options.map((option) => option.value)), Object.keys(modes))
  for (const [mode, rgb] of Object.entries(modes)) {
    await blend.selectOption(mode)
    await checkPixel(20, 20, [...rgb, 255])
  }
  await blend.selectOption('normal')
  await page.getByRole('slider', { name: '不透明度', exact: true }).fill('0.5')
  await checkPixel(31, 41, [115, 128, 141, 160])
  await blend.selectOption('multiply')
  await checkPixel(31, 41, [86, 115, 138, 160])
  await checkPixel(78, 24, [192, 128, 64, 128])
  const pixel = await exportPng()
  assert.ok(pixel(31, 41).every((channel, index) => Math.abs(channel - [86, 115, 138, 160][index]) <= 3))
  assert.deepEqual(pixel(90, 60), [0, 0, 0, 0])
  assert.deepEqual(pixel(40, 26), [64, 128, 192, 255])

  await button('下移logo.png').click()
  assert.deepEqual(await layerNames(), ['poster.png', 'logo.png'])
  await checkPixel(20, 20, [64, 128, 192, 255])
  await row('logo.png').dragTo(row('poster.png'))
  assert.deepEqual(await layerNames(), ['logo.png', 'poster.png'])
  await checkPixel(20, 20, [56, 96, 120, 255])
  await button('隐藏logo.png').click()
  await checkPixel(20, 20, [64, 128, 192, 255])
  await button('显示logo.png').click()

  await button('＋ 添加效果').click()
  await button('高斯模糊 GAUSSIAN BLUR').click()
  await drop(files.corrupt, files.wide, { ...files.logo, name: 'tag.png' })
  await button('tag.png').waitFor({ timeout: 3000 })
  await ready()
  assert.deepEqual(await layerNames(), ['tag.png', 'wide.png', '高斯模糊03', 'logo.png', 'poster.png'])
  assert.equal(await button('tag.png').getAttribute('aria-pressed'), 'true')
  assert.match(await page.locator('.import-message.error').innerText(), /corrupt\.png/)
  await checkPixel(8, 17, [0, 255, 255, 255])
  const scaled = await exportPng()
  assert.deepEqual(scaled(0, 16), [0, 255, 255, 255])
  assert.deepEqual(scaled(95, 47), [0, 255, 255, 255])
  assert.notDeepEqual(scaled(0, 15), [0, 255, 255, 255])
  assert.notDeepEqual(scaled(95, 48), [0, 255, 255, 255])

  await dropBatches([files.thin, files.unsupported], [files.corrupt])
  await button('thin.png').waitFor({ timeout: 3000 })
  await ready()
  assert.match(await page.locator('.import-message.error').innerText(), /unsupported\.gif[\s\S]*corrupt\.png/)
  const thin = await exportPng()
  assert.deepEqual(thin(8, 30), [0, 255, 255, 255])
  assert.deepEqual(thin(8, 31), [3, 252, 252, 255])
  assert.deepEqual(thin(8, 32), [3, 252, 252, 255])
  await button('新建画布').click()
  await drop(files.blank, files.stripes)
  await button('stripes.png').waitFor({ timeout: 3000 })
  await ready()
  const checkStripes = async (alpha) => {
    const stripes = await exportPng(4, 4)
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 4; x++) {
        const [red, green, blue, actualAlpha] = stripes(x, y)
        assert.deepEqual([red, green, blue], [255, 0, 0], `stripes at (${x}, ${y})`)
        assert.ok(Math.abs(actualAlpha - alpha) <= 2, `stripes at (${x}, ${y}): expected alpha near ${alpha}, got ${actualAlpha}`)
      }
    }
  }
  // Each output pixel covers five opaque columns out of sixteen.
  await checkStripes(80)
  await page.getByRole('slider', { name: '不透明度', exact: true }).fill('0.5')
  await checkStripes(40)

  await page.setViewportSize({ width: 1024, height: 600 })
  const preview = page.locator('.canvas-space')
  const { height: initialHeight } = await preview.boundingBox()
  const checkNotice = async (notice, filenames) => {
    assert.match(await notice.innerText(), filenames)
    const { height } = await preview.boundingBox()
    assert.ok(height >= initialHeight * 0.7, `expected the preview to keep at least 70% of ${initialHeight}px, got ${height}px`)
    await notice.focus()
    assert.equal(await notice.evaluate((element) => element === document.activeElement), true)
    assert.equal(await notice.evaluate((element) => {
      element.scrollTop = element.scrollHeight
      return element.scrollTop > 0 && element.scrollTop + element.clientHeight >= element.scrollHeight - 1
    }), true, 'all reported filenames are reachable by scrolling')
  }

  const invalidFiles = Array.from({ length: 25 }, (_, index) => ({ ...files.unsupported, name: `invalid-${index + 1}.gif` }))
  await drop({ ...files.logo, name: 'valid.png' }, ...invalidFiles)
  await button('valid.png').waitFor({ timeout: 3000 })
  await ready()
  await checkNotice(page.getByRole('alert'), /invalid-1\.gif[\s\S]*invalid-25\.gif/)

  const oversizedFiles = Array.from({ length: 25 }, (_, index) => ({ ...files.oversized, name: `oversized-${index + 1}.png` }))
  await drop(...oversizedFiles)
  await button('oversized-25.png').waitFor({ timeout: 3000 })
  await ready()
  await checkNotice(page.getByRole('status').filter({ hasText: '超过最长边' }), /oversized-1\.png[\s\S]*oversized-25\.png/)
  assert.deepEqual(errors, [])
  console.log('PASS: ordered multi-select and queued drops, scrollable failure and resize notices, batch history, all eight modes, partial alpha, sizing, minified alpha coverage, reordering, visibility, and fixed-size export.')
} finally {
  await browser.close()
}
