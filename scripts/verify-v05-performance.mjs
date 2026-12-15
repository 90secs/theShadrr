// Run against Vite production preview without another active browser workload.
// Optional first argument: Playwright module URL. Set PERF_WIDTHS=4096 to opt into the 4K sample.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { launchBrowser, previewUrl } from './v03-browser.mjs'

const storageKey = 'theShadrr.editor.v2'
const viewport = { width: 1440, height: 900 }
const widths = (process.env.PERF_WIDTHS || '800').split(',').map(Number)
assert.ok(widths.every(width => width === 800 || width === 4096), 'sample width must be 800 or 4096')

async function fixtures(page, width, height) {
  const pngs = await page.evaluate(({ width, height }) => {
    const draw = (name, width, height, paint) => {
      const canvas = Object.assign(document.createElement('canvas'), { width, height })
      paint(canvas.getContext('2d'))
      return { name, base64: canvas.toDataURL().split(',')[1] }
    }
    return [
      draw('ascii-poster.png', width, height, context => {
        const gradient = context.createLinearGradient(0, 0, width, height)
        for (const [stop, color] of [[0, '#101425'], [0.2, '#E44470'], [0.5, '#FFCB4B'], [0.8, '#3177AA'], [1, '#FFF']]) {
          gradient.addColorStop(stop, color)
        }
        context.fillStyle = gradient
        context.fillRect(width / 16, height / 16, width * 7 / 8, height * 7 / 8)
        context.fillStyle = '#f5f3ea'
        context.font = `bold ${Math.round(width / 6)}px sans-serif`
        context.fillText('ASCII', width / 6, height * 0.59)
        context.clearRect(width / 8, height * 3 / 4, width / 6, height / 10)
        context.fillStyle = 'rgba(67, 220, 184, .45)'
        context.fillRect(width / 8, height * 3 / 4, width / 6, height / 10)
      }),
      draw('ascii-overlay.png', width / 4, Math.round(height / 4), context => {
        context.strokeStyle = 'rgba(100, 230, 250, .65)'
        context.lineWidth = width / 40
        context.beginPath()
        context.ellipse(width / 8, height / 8, width / 10, height / 11, -.2, 0, Math.PI * 2)
        context.stroke()
      }),
    ]
  }, { width, height })
  return pngs.map(({ name, base64 }) => ({ name, mimeType: 'image/png', buffer: Buffer.from(base64, 'base64') }))
}

async function comparePreviewWithPng(preview, png, zoom = 1) {
  return preview.evaluate(async (canvas, { base64, zoom }) => {
    const image = new Image()
    image.src = `data:image/png;base64,${base64}`
    await image.decode()
    const { source, destination } = window.asciiStressPreview
    const bounds = canvas.getBoundingClientRect()
    const scale = Math.min((bounds.width - 48) / image.width, (bounds.height - 48) / image.height, 1) * zoom
    const width = image.width * scale
    const height = image.height * scale
    const expectedDestination = [(bounds.width - width) / 2, (bounds.height - height) / 2, width, height]
    const rasterize = (input, width, height, rectangle) => {
      const output = Object.assign(document.createElement('canvas'), { width, height })
      output.getContext('2d').drawImage(input, ...rectangle)
      return output
    }
    const measure = (actual, expected) => {
      let sum = 0
      let maximum = 0
      let beyondFour = 0
      let clear = 0
      let partial = 0
      // Account for the round trip through straight-alpha PNG at transparent edges.
      for (let i = 0; i < actual.length; i += 4) {
        const actualAlpha = actual[i + 3]
        const expectedAlpha = expected[i + 3]
        if (expectedAlpha === 0) clear++
        else if (expectedAlpha < 255) partial++
        let error = Math.abs(actualAlpha - expectedAlpha)
        for (let channel = 0; channel < 3; channel++) {
          error = Math.max(error, Math.abs(actual[i + channel] * actualAlpha - expected[i + channel] * expectedAlpha) / 255)
        }
        maximum = Math.max(maximum, error)
        sum += error
        if (error > 4) beyondFour++
      }
      const pixels = actual.length / 4
      return { mean: sum / pixels, maximum, fractionBeyondFour: beyondFour / pixels, clear, partial }
    }
    const nativeRect = [0, 0, image.width, image.height]
    const liveRaster = rasterize(source, image.width, image.height, nativeRect)
    const pngRaster = rasterize(image, image.width, image.height, nativeRect)
    const nativePixels = raster => raster.getContext('2d').getImageData(...nativeRect).data
    const native = measure(nativePixels(liveRaster), nativePixels(pngRaster))
    const fitRect = [Math.ceil(expectedDestination[0]), Math.ceil(expectedDestination[1]), Math.floor(width), Math.floor(height)]
    const readFit = raster => raster.getContext('2d').getImageData(...fitRect).data
    const actualFit = readFit(canvas)
    const fit = input => readFit(rasterize(input, canvas.width, canvas.height, expectedDestination))
    return {
      size: [source.width, source.height], destination, expectedDestination, native,
      liveFit: measure(actualFit, fit(source)),
      pngImageFit: measure(actualFit, fit(image)),
      pngCanvasFit: measure(actualFit, fit(pngRaster)),
    }
  }, { base64: png.toString('base64'), zoom })
}

async function verify(page, width) {
  const height = width * 9 / 16
  console.log(`Running ${width} × ${height} ASCII stress sample`)
  const button = name => page.getByRole('button', { name, exact: true })
  const preview = page.locator('canvas.image-preview')
  const previewPng = () => preview.evaluate(canvas => canvas.toDataURL())
  const readDocument = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)), storageKey)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.setDefaultTimeout(120_000)
  await page.addInitScript(() => {
    const drawImage = CanvasRenderingContext2D.prototype.drawImage
    CanvasRenderingContext2D.prototype.drawImage = function (source, ...destination) {
      if (source instanceof HTMLCanvasElement && this.canvas.classList.contains('image-preview')) {
        window.asciiStressPreview = { source, destination }
      }
      return drawImage.call(this, source, ...destination)
    }
  })
  await page.goto(previewUrl)
  const images = await fixtures(page, width, height)
  await page.getByLabel('选择本地图片', { exact: true }).setInputFiles(images)
  await button(images.at(-1).name).waitFor()
  for (const name of ['字符画 ASCII', '抖动 DITHER', '字符画 ASCII']) {
    await button('＋ 添加效果').click()
    await button(name).click()
  }
  // Tune the repeatable composite before timing pointer interaction. Layer IDs,
  // default parameters and image metadata come from the production editor.
  await page.evaluate(key => {
    const state = JSON.parse(localStorage.getItem(key))
    const [poster, overlay] = state.layers.filter(layer => layer.kind === 'image')
    const [dense, upper] = state.layers.filter(layer => layer.type === 'ascii')
    const dither = state.layers.find(layer => layer.type === 'ordered-dither')
    Object.assign(dense.parameters, {
      size: 4, aspect: 0.6, characterScale: 175, rotation: 17, characterRotation: 33,
      foreground: { ...dense.parameters.foreground, mode: 'palette', palette: 'PICO-8' },
      background: { ...dense.parameters.background, mode: 'palette', palette: 'Commodore 64' },
    })
    Object.assign(upper.parameters, {
      size: 12, rotation: 8, style: 'smooth', sampling: 'max',
      foreground: { ...upper.parameters.foreground, mode: 'original' },
      background: { ...upper.parameters.background, mode: 'transparent' },
    })
    dither.opacity = .24
    upper.opacity = .72
    upper.blendMode = 'screen'
    state.layers = [poster, dense, dither, overlay, upper]
    state.selectedLayerId = dense.id
    localStorage.setItem(key, JSON.stringify(state))
  }, storageKey)

  const settle = async draft => {
    const expected = draft ? '快速预览' : '实验室就绪'
    // Give scheduling and the canvas paint a chance to run before consulting the status.
    const painted = await page.waitForFunction(() => new Promise(resolve => {
      requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))
    }))
    await painted.dispose()
    const error = page.locator('.render-error')
    await page.getByText(expected, { exact: true }).or(error).first().waitFor()
    assert.deepEqual(await error.allTextContents(), [], 'the preview renderer reports no errors')
    await page.locator('.canvas-space[aria-busy=false]').waitFor()
    // Read back the visible canvas so pending Chromium GPU work contributes to the result.
    return preview.evaluate(canvas => {
      const sample = Object.assign(document.createElement('canvas'), { width: 128, height: 72 })
      const context = sample.getContext('2d')
      context.drawImage(canvas, 0, 0, sample.width, sample.height)
      const pixels = context.getImageData(0, 0, sample.width, sample.height).data
      let hash = 2166136261
      for (const channel of pixels) hash = Math.imul(hash ^ channel, 16777619)
      return hash >>> 0
    })
  }
  const restore = async phase => {
    console.log(`${width} px ${phase}: reloading`)
    await page.reload()
    assert.equal(await button('导出图像 ↗').isDisabled(), true)
    for (const image of images) {
      console.log(`${width} px ${phase}: reimporting ${image.name}`)
      const missing = page.getByRole('button', { name: new RegExp(`^重新导入${image.name.replace('.', '\\.')}`) })
      const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 120_000 }), missing.click()])
      await chooser.setFiles(image)
      await missing.waitFor({ state: 'detached' })
    }
    return settle(false)
  }
  const download = async () => {
    const toggle = button('导出图像 ↗')
    await toggle.click()
    const started = performance.now()
    const [file] = await Promise.all([page.waitForEvent('download', { timeout: 120_000 }), button('下载图片').click()])
    assert.equal(await file.failure(), null)
    const exportMs = Math.round(performance.now() - started)
    const png = await readFile(await file.path())
    assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [width, height])
    await toggle.click()
    return { png, exportMs }
  }

  const initial = await restore('setup')
  const initialPreview = await previewPng()
  console.log(`${width} px sample loaded; starting pointer drag`)
  const slider = page.locator('[data-section="grid"]').getByRole('slider', { name: '字符缩放', exact: true })
  assert.equal(Number(await slider.inputValue()), 175)
  await slider.scrollIntoViewIfNeeded()
  const box = await slider.boundingBox()
  assert.ok(box)
  const move = fraction => page.mouse.move(box.x + box.width * fraction, box.y + box.height / 2)
  // The final pointer move crosses the track edge under pointer capture to reach exactly 200%.
  await move((175 - 10) / (200 - 10))
  await page.mouse.down()
  const dragMs = []
  const scales = []
  let previous = initial
  for (const fraction of [.72, .82, 1.03]) {
    const started = performance.now()
    await move(fraction)
    // Both samples exceed the dense-grid threshold at Size 4 and Aspect 0.6.
    const sample = await settle(true)
    dragMs.push(Math.round(performance.now() - started))
    assert.notEqual(sample, previous, 'each sampled move produces new visible pixels')
    previous = sample
    scales.push(Number(await slider.inputValue()))
    console.log(`${width} px drag to ${scales.at(-1)}%: ${dragMs.at(-1)} ms`)
  }
  assert.equal(scales.at(-1), 200)
  console.log(`${width} px restoring full resolution`)
  const release = performance.now()
  await page.mouse.up()
  const released = await settle(false)
  const releaseMs = Math.round(performance.now() - release)
  assert.notEqual(released, previous, 'the released frame replaces the reduced preview')
  const finalPreview = await previewPng()
  assert.notEqual(finalPreview, initialPreview, 'the visible composition reflects the completed drag')
  const settings = await readDocument()
  assert.deepEqual(settings.layers.map(layer => layer.type ?? layer.kind), ['image', 'ascii', 'ordered-dither', 'image', 'ascii'])
  assert.equal(settings.layers[1].parameters.characterScale, 200)
  console.log(`${width} px full preview ready in ${releaseMs} ms; downloading PNG`)
  const { png, exportMs } = await download()
  const parity = await comparePreviewWithPng(preview, png)
  const pngSha256 = createHash('sha256').update(png).digest('hex')
  console.log(JSON.stringify({ width, height, draft: true, scales, dragMs, releaseMs, exportMs, pngBytes: png.length, pngSha256, parity }))

  await button('缩小预览').click()
  await settle(false)
  const zoomedProjection = await comparePreviewWithPng(preview, png, .8)
  console.log(JSON.stringify({ width, height, zoom: .8, zoomedProjection }))
  assert.deepEqual(zoomedProjection.destination, zoomedProjection.expectedDestination, 'zoom preserves the fixed canvas proportions')
  assert.equal(zoomedProjection.liveFit.maximum, 0, 'the zoomed preview matches its render source projection')
  assert.equal(zoomedProjection.native.maximum, 0, 'zoom preserves the full-resolution source pixels')
  await button('适应画布').click()
  await settle(false)
  assert.equal(await previewPng(), finalPreview, 'resetting zoom restores the same visible pixels')

  // A reload creates a new renderer. Neither restored frame has access to the drag preview.
  const recovery = performance.now()
  await restore('verification')
  const recoveryMs = Math.round(performance.now() - recovery)
  assert.deepEqual(await readDocument(), settings)
  assert.equal(await previewPng(), finalPreview, 'released preview and fresh reimport are pixel-identical')
  assert.ok((await download()).png.equals(png), 'released and freshly rendered PNGs are byte-identical')
  assert.equal(await page.getByRole('alert').count(), 0)
  assert.deepEqual(errors, [])
  assert.deepEqual(parity.size, [width, height], 'the released preview draws the full-size raster')
  assert.deepEqual(parity.destination, parity.expectedDestination, 'the preview uses the fixed canvas layout')
  assert.equal(parity.liveFit.maximum, 0, 'the visible preview matches the projection of its rendering source')
  assert.ok(parity.native.clear > 0 && parity.native.partial > 0, 'decoded PNG retains both clear and translucent regions')
  assert.equal(parity.native.maximum, 0, 'the full-resolution preview source and PNG are pixel-identical')
  console.log(JSON.stringify({ width, height, recoveryMs, previewMatches: true, pngMatches: true }))
}

const browser = await launchBrowser()
try {
  for (const width of widths) {
    const page = await browser.newPage({ viewport, deviceScaleFactor: 1 })
    try {
      if (width === widths[0]) {
        const renderer = await page.evaluate(() => {
          const gl = document.createElement('canvas').getContext('webgl2')
          const debug = gl?.getExtension('WEBGL_debug_renderer_info')
          return debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl?.getParameter(gl.RENDERER)
        })
        assert.ok(renderer, 'WebGL 2 is available')
        const cpuMax = await readFile('/sys/fs/cgroup/cpu.max', 'utf8').catch(() => null)
        console.log(JSON.stringify({ chromium: browser.version(), node: process.version, platform: process.platform, renderer, cpuMax: cpuMax?.trim(), viewport }))
      }
      await verify(page, width)
    } finally {
      await page.close()
    }
  }
} finally {
  await browser.close()
}
