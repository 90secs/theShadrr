// Run separately from the release suite, without other browser workloads.
// Includes pointer dispatch, paint and visible canvas readback, not just GPU time.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { launchBrowser, previewUrl } from './v03-browser.mjs'

const browser = await launchBrowser()
try {
  console.log('Chromium', browser.version())
  for (const width of [800, 4096]) {
    const height = width * 9 / 16
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    page.setDefaultTimeout(110000)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    const button = name => page.getByRole('button', { name, exact: true })
    await page.goto(previewUrl)
    const file = await page.evaluate(({ width, height }) => {
      const canvas = Object.assign(document.createElement('canvas'), { width, height })
      const context = canvas.getContext('2d')
      const gradient = context.createLinearGradient(0, 0, width, height)
      for (const [stop, color] of [[0, '#000'], [0.2, '#E44470'], [0.5, '#FFCB4B'], [0.8, '#3177AA'], [1, '#FFF']]) {
        gradient.addColorStop(stop, color)
      }
      context.fillStyle = gradient
      context.fillRect(0, 0, width, height)
      context.fillStyle = 'rgba(255,255,255,.6)'
      context.font = 'bold ' + (width / 5) + 'px sans-serif'
      context.fillText('Dither', width / 10, height * .59)
      return canvas.toDataURL().split(',')[1]
    }, { width, height })
    const input = { name: 'test.png', mimeType: 'image/png', buffer: Buffer.from(file, 'base64') }
    await page.getByLabel('选择本地图片', { exact: true }).setInputFiles(input)
    await button('test.png').waitFor()
    await button('＋ 添加效果').click()
    await button('抖动 DITHER').click()
    await page.evaluate(() => {
      const key = 'theShadrr.editor.v2'
      const settings = JSON.parse(localStorage.getItem(key))
      const p = settings.layers[1].parameters
      Object.assign(p, {
        mode: 'palette', palette: 'PICO-8', dual: true, mix: 37, jitter: 40, noise: 12,
        distortion: 70, frequency: 3, complexity: 6, seed: 321,
      })
      p.a.kind = 'wave'
      p.b.kind = 'blue-noise'
      settings.layers.push({ ...structuredClone(settings.layers[1]), id: 'second', opacity: 0.55 })
      localStorage.setItem(key, JSON.stringify(settings))
    })

    const preview = page.locator('canvas.image-preview')
    const pixels = () => preview.evaluate(canvas => canvas.toDataURL())
    const settle = async () => {
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve)))))
      await page.locator('.canvas-space[aria-busy=false]').waitFor()
      const alpha = await preview.evaluate(c => c.getContext('2d').getImageData(c.width / 2, c.height / 2, 1, 1).data[3])
      assert.equal(alpha, 255)
    }
    const reimport = async () => {
      await page.reload()
      const choosing = page.waitForEvent('filechooser')
      const missing = page.getByRole('button', { name: /重新导入test/ })
      await missing.click()
      await (await choosing).setFiles(input)
      await missing.waitFor({ state: 'detached' })
      await settle()
    }
    const download = async () => {
      await button('导出图像 ↗').click()
      const start = performance.now()
      const pending = page.waitForEvent('download')
      await button('下载图片').click()
      const png = await readFile(await (await pending).path())
      assert.equal(png.readUInt32BE(16), width)
      assert.equal(png.readUInt32BE(20), height)
      return { png, exportMs: Math.round(performance.now() - start) }
    }
    await reimport()
    const initial = await pixels()
    const slider = page.getByRole('slider', { name: '图案尺寸', exact: true }).first()
    const timings = []
    await slider.scrollIntoViewIfNeeded()
    const box = await slider.boundingBox()
    const move = t => page.mouse.move(box.x + box.width * t, box.y + box.height / 2)
    const quickStatus = page.getByText('快速预览', { exact: true })
    await move(1 / 6)
    await page.mouse.down()
    for (const value of [0.34, 0.41, 0.26]) {
      const start = performance.now()
      await move(value)
      await settle()
      timings.push(Math.round(performance.now() - start))
      assert.equal(await quickStatus.isVisible(), width === 4096, 'draft remains active throughout a large-image drag')
    }
    const release = performance.now()
    await page.mouse.up()
    await settle()
    const restoreMs = Math.round(performance.now() - release)
    assert.equal(await quickStatus.count(), 0)
    const state = await page.evaluate(() => JSON.parse(localStorage.getItem('theShadrr.editor.v2')))
    assert.equal(state.layers.length, 3)
    assert.equal(state.layers[1].parameters.a.scale, 3)
    assert.equal(state.layers[2].parameters.palette, 'PICO-8')
    const final = await pixels()
    assert.ok(final !== initial, 'a drag changes the composite')
    const { png, exportMs } = await download()
    console.log(JSON.stringify({ width, height, timings, restoreMs, exportMs, bytes: png.length }))
    // The same settings rendered from scratch never pass through a drag preview.
    await reimport()
    assert.ok(await pixels() === final, 'release restores the full preview')
    assert.ok((await download()).png.equals(png), 'release and fresh rendering yield identical full-size PNGs')
    assert.deepEqual(errors, [])
    console.log('PASS: full preview and PNG match a clean reimport at', width, 'px')
    await page.close()
  }
} finally {
  await browser.close()
}
