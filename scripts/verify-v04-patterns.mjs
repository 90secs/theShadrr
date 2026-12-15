// Run against Vite production preview. Optional first argument: Playwright module URL.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { launchBrowser, previewUrl } from './v03-browser.mjs'

const storageKey = 'theShadrr.editor.v2'
const kinds = ['bayer', 'checkerboard', 'lines', 'crosshatch', 'cross', 'dots', 'wave', 'blue-noise']
const width = 128
const height = 96
const lumaWeights = [0.2126, 0.7152, 0.0722]
const bayer4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]

// Repeat flat tone patches over the canvas so pattern changes can be observed at
// multiple intensities without hiding individual cells in a per-pixel gradient.
const source = new Uint8ClampedArray(width * height * 4)
for (let y = 0; y < height; y++) {
  for (let x = 0; x < width; x++) {
    const value = 13 + ((Math.floor(x / 8) * 19 + Math.floor(y / 8) * 31) % 230)
    const rgba = x < 4
      ? [[0, 0, 0, 0], [128, 128, 128, 128], [0, 0, 0, 255], [255, 255, 255, 255]][x]
      : [value, x < 96 ? value : (value + 71) % 256, x < 96 ? value : (value + 117) % 256, 255]
    source.set(rgba, (y * width + x) * 4)
  }
}

function equalPixels(actual, expected, message, allowRounding = false) {
  assert.equal(actual.length, expected.length, message)
  if (actual.equals(expected)) return
  for (let i = 0; i < actual.length; i++) {
    const offset = i - i % 4
    const pixel = offset / 4
    const tolerance = allowRounding && expected[offset + 3] === 128 && i % 4 < 3 ? 1 : 0
    assert.ok(Math.abs(actual[i] - expected[i]) <= tolerance,
      `${message} at (${pixel % width}, ${Math.floor(pixel / width)}): expected ${[...expected.subarray(offset, offset + 4)]}, got ${[...actual.subarray(offset, offset + 4)]}`)
  }
}

function differentPixels(actual, expected, message) {
  assert.ok(!actual.equals(expected), message)
}

function assertBinaryAndBetween(middle, a, b, message) {
  for (let i = 0; i < source.length; i += 4) {
    const value = middle[i]
    if ((value !== 0 && value !== 255) || middle[i + 1] !== value || middle[i + 2] !== value || middle[i + 3] !== source[i + 3] ||
        value < Math.min(a[i], b[i]) || value > Math.max(a[i], b[i]) || (i / 4 % width === 2 && value !== 0) || (i / 4 % width === 3 && value !== 255)) {
      assert.fail(`${message}: invalid mixed pixel ${i / 4} (${[...middle.subarray(i, i + 4)]}) between ${a[i]} and ${b[i]}`)
    }
  }
}

function referencePixels({ threshold, levels, monochrome }) {
  const expected = Buffer.from(source)
  const steps = levels - 1
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      if (source[i + 3] === 0) continue
      // Neutral pixels retain their exact value. A weighted sum in JS can
      // otherwise put white just below 255 at a threshold of one.
      const luma = source[i] === source[i + 1] && source[i] === source[i + 2]
        ? source[i]
        : lumaWeights.reduce((sum, weight, channel) => sum + weight * source[i + channel], 0)
      for (let c = 0; c < 3; c++) {
        const value = monochrome ? luma : source[i + c]
        expected[i + c] = value === 0 || value === 255 ? value : Math.round(Math.floor(value * steps / 255 + 1 - threshold(x, y)) * 255 / steps)
      }
    }
  }
  return expected
}

const browser = await launchBrowser()
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()) })
  const button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' })
  const region = (slot) => page.getByRole('region', { name: `图案 ${slot}`, exact: true })
  const checkbox = (scope, name) => scope.getByRole('checkbox', { name, exact: true })
  const spinbutton = (scope, name) => scope.getByRole('spinbutton', { name, exact: true })
  const select = (scope, name) => scope.getByRole('combobox', { name, exact: true })
  const kindMenu = (slot) => select(region(slot), `图案 ${slot} 类型`)
  const preview = page.locator('canvas.image-preview')
  const exportToggle = button('导出图像 ↗')
  const dual = checkbox(page, '启用图案 B')
  const setNumber = async (locator, value) => {
    await locator.fill(String(value))
    await locator.press('Enter')
  }
  const setMix = (value) => setNumber(spinbutton(page, '混合比例'), value)
  const setKind = (slot, kind) => kindMenu(slot).selectOption(kind)
  const frame = () => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve)))))
  // Ensure 100% preview is centered on whole pixels without CSS-origin interpolation.
  const alignPreview = () => page.addStyleTag({ content: '.image-preview { width: 480px !important; height: 320px !important; }' })
  const pixels = async () => {
    await frame()
    await page.locator('.canvas-space[aria-busy="false"]').waitFor()
    assert.deepEqual(await page.getByRole('alert').allTextContents(), [])
    const encoded = await preview.evaluate((canvas, { width, height }) => {
      const x = (canvas.width - width) / 2
      const y = (canvas.height - height) / 2
      const rgba = canvas.getContext('2d').getImageData(x, y, width, height).data
      return btoa(String.fromCharCode(...rgba))
    }, { width, height })
    return Buffer.from(encoded, 'base64')
  }
  const downloadPixels = async () => {
    await exportToggle.click()
    const pending = page.waitForEvent('download')
    await button('下载图片').click()
    const file = await pending
    assert.equal(await file.failure(), null)
    assert.equal(file.suggestedFilename(), 'patterns-theshadrr.png')
    const bytes = await readFile(await file.path())
    assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
    await exportToggle.click()
    const image = await page.evaluate(async (base64) => {
      const image = new Image()
      image.src = `data:image/png;base64,${base64}`
      await image.decode()
      const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height })
      const context = canvas.getContext('2d')
      context.drawImage(image, 0, 0)
      const rgba = context.getImageData(0, 0, canvas.width, canvas.height).data
      return { width: canvas.width, height: canvas.height, encoded: btoa(String.fromCharCode(...rgba)) }
    }, bytes.toString('base64'))
    assert.deepEqual([image.width, image.height], [width, height])
    return Buffer.from(image.encoded, 'base64')
  }

  await page.goto(previewUrl)
  await page.getByRole('main', { name: '图像效果工作台' }).waitFor()
  assert.ok(await page.evaluate(() => document.createElement('canvas').getContext('webgl2') instanceof WebGL2RenderingContext))
  const encodedFixture = await page.evaluate(({ width, height, rgba }) => {
    const canvas = Object.assign(document.createElement('canvas'), { width, height })
    const bytes = Uint8ClampedArray.from(atob(rgba), (value) => value.charCodeAt(0))
    canvas.getContext('2d').putImageData(new ImageData(bytes, width, height), 0, 0)
    return canvas.toDataURL().split(',')[1]
  }, { width, height, rgba: Buffer.from(source).toString('base64') })
  const fixture = { name: 'patterns.png', mimeType: 'image/png', buffer: Buffer.from(encodedFixture, 'base64') }
  await page.getByLabel('选择本地图片', { exact: true }).setInputFiles(fixture)
  await button('patterns.png').waitFor()
  await button('＋ 添加效果').click()
  await button(/抖动.*DITHER/i).click()
  await kindMenu('A').waitFor()

  // Seed saved workspaces from the format produced by the editor itself. The
  // browser still uses the production recovery UI and uploads genuine PNG data.
  const saved = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)), storageKey)
  const dither = saved.layers.find(({ id }) => id === saved.selectedLayerId)
  const defaults = dither.parameters
  const binary = { ...defaults, mode: 'monochrome', mono: { ...defaults.mono, levels: 2 }, seed: 32749 }
  const restore = async (parameters, type = dither.type) => {
    const draft = { ...saved, layers: saved.layers.map((layer) => layer.id === dither.id ? { ...layer, type, parameters } : layer) }
    await page.evaluate(({ key, draft }) => localStorage.setItem(key, JSON.stringify(draft)), { key: storageKey, draft })
    await page.reload()
    await alignPreview()
    const pending = page.waitForEvent('filechooser')
    await button(/重新导入/).click()
    await (await pending).setFiles(fixture)
    await page.waitForFunction(() => !document.querySelector('.canvas-space')?.matches('[aria-busy="true"]'))
    await kindMenu('A').waitFor()
  }

  const solo = async (pattern) => {
    await restore({ ...binary, a: pattern })
    const results = new Map()
    for (const kind of kinds) {
      await setKind('A', kind)
      const result = await pixels()
      assertBinaryAndBetween(result, result, result, `${kind} alone`)
      assert.ok(result.some((value, i) => i % 4 === 0 && i / 4 % width >= 4 && value === 0), `${kind} yields black`)
      assert.ok(result.some((value, i) => i % 4 === 0 && i / 4 % width >= 4 && value === 255), `${kind} yields white`)
      for (const [previous, expected] of results) differentPixels(result, expected, `${kind} and ${previous} produce distinct textures`)
      results.set(kind, result)
    }
    return results
  }

  const patternA = { ...defaults.a, scale: 2 }
  const patternB = { ...defaults.b, scale: 3, rotation: 90, aspect: 1.5, offsetX: 3, offsetY: -5 }
  const aloneA = await solo(patternA)
  await setKind('A', 'wave')
  for (const name of ['相位', '行间相位', '旋转']) {
    await setNumber(spinbutton(region('A'), name), 360)
    equalPixels(await pixels(), aloneA.get('wave'), name + ' wraps exactly at 360 degrees')
  }
  await setNumber(spinbutton(region('A'), '波幅'), 0)
  equalPixels(await pixels(), aloneA.get('lines'), 'a zero amplitude wave becomes straight lines')
  await setKind('A', 'bayer')
  await setNumber(spinbutton(region('A'), '图案尺寸'), 4)
  equalPixels(await pixels(), referencePixels({ levels: 2, monochrome: true, threshold: (x, y) =>
    (bayer4[Math.floor(y / 4) % 4 * 4 + Math.floor(x / 4) % 4] + 0.5) / 16 }), '4px Bayer cells repeat every 16px', true)
  const aloneB = await solo(patternB)
  await restore({ ...binary, a: patternA, b: patternB, dual: true, mix: 50 })
  let combinations = 0
  for (const kindA of kinds) {
    await setKind('A', kindA)
    for (const kindB of kinds) {
      const name = `${kindA} / ${kindB}`
      await setKind('B', kindB)
      const middle = await pixels()
      differentPixels(middle, aloneA.get(kindA), `${name}, Mix 50 contains a contribution from B`)
      differentPixels(middle, aloneB.get(kindB), `${name}, Mix 50 contains a contribution from A`)
      await setMix(0)
      equalPixels(await pixels(), aloneA.get(kindA), `${name}, Mix 0 equals A alone`)
      await setMix(100)
      equalPixels(await pixels(), aloneB.get(kindB), `${name}, Mix 100 equals B alone`)
      await setMix(50)
      equalPixels(await pixels(), middle, `${name}, Mix 50 repeats after endpoint edits`)
      assertBinaryAndBetween(middle, aloneA.get(kindA), aloneB.get(kindB), `${name}, Mix 50`)
      combinations++
    }
  }
  assert.equal(combinations, 64)
  equalPixels(await downloadPixels(), await pixels(), 'Blue Noise / Blue Noise preview matches downloaded PNG')
  console.log('PASS: 64 ordered WebGL 2 pairs, including all same-kind pairs, endpoints, repeated midpoints, alpha and PNG parity.')

  const variantControls = {
    bayer: [['矩阵大小', 'select', '2'], ['矩阵大小', 'select', '8'], ['矩阵大小', 'select', '16']],
    checkerboard: [['方格大小', 'number', 5], ['扩散', 'number', 100]],
    lines: [['线距', 'number', 14], ['线宽曲线', 'select', 'smooth'], ['线宽曲线', 'select', 'sharp']],
    crosshatch: [['线距', 'number', 13], ['夹角', 'number', 60], ['平衡', 'number', 20]],
    cross: [['臂长', 'number', 38], ['粗细', 'number', 85], ['圆角', 'number', 100]],
    dots: [['排列', 'select', 'staggered'], ['圆度', 'number', 0], ['簇大小', 'number', 9]],
    wave: [['波形', 'select', 'triangle'], ['波形', 'select', 'sawtooth'], ['波形', 'select', 'square'], ['波幅', 'number', 155], ['频率', 'number', 2.3], ['行距', 'number', 14], ['相位', 'number', 99], ['行间相位', 'number', 121]],
    'blue-noise': [['图案尺寸', 'number', 1]],
  }
  for (const [slot, mix] of [['A', 0], ['B', 100]]) {
    await setMix(mix)
    await setKind(slot, 'bayer')
    let transformed = await pixels()
    const common = [['图案尺寸', 4], ['旋转', 47], ['长宽比', 2.5], ['X 偏移', 9], ['Y 偏移', -11]]
    for (const [name, value] of common) {
      await setNumber(spinbutton(region(slot), name), value)
      const edited = await pixels()
      differentPixels(edited, transformed, `${slot}: changing ${name} changes output`)
      transformed = edited
    }
    await setKind(slot, 'checkerboard')
    for (const [name, value] of common) assert.equal(Number(await spinbutton(region(slot), name).inputValue()), value, `${slot}: switching type preserves ${name}`)
    for (const kind of kinds) {
      await setKind(slot, kind)
      const original = await pixels()
      let previous = original
      const waveforms = [original]
      for (const [name, type, value] of variantControls[kind]) {
        if (type === 'select') await select(region(slot), name).selectOption(value)
        else await setNumber(spinbutton(region(slot), name), value)
        const edited = await pixels()
        differentPixels(edited, previous, `${slot} / ${kind}: changing ${name} to ${value} changes output`)
        if (name === '波形') {
          for (const waveform of waveforms) differentPixels(edited, waveform, `${slot}: ${value} is visually distinct from every earlier waveform`)
          waveforms.push(edited)
        }
        previous = edited
      }
      const invert = checkbox(region(slot), '反转')
      await invert.check()
      const inverted = await pixels()
      differentPixels(inverted, previous, `${slot} / ${kind}: inversion changes output`)
      await invert.uncheck()
      equalPixels(await pixels(), previous, `${slot} / ${kind}: removing inversion restores pixels`)
      await setKind(slot, kind === 'bayer' ? 'checkerboard' : 'bayer')
      await setKind(slot, kind)
      equalPixels(await pixels(), previous, `${slot} / ${kind}: switching types preserves the edited settings`)
    }
  }

  await setKind('B', 'wave')
  await setMix(37)
  const beforeToggle = await pixels()
  await setMix(0)
  const activeA = await pixels()
  await setMix(37)
  await dual.uncheck()
  const onlyA = await pixels()
  differentPixels(onlyA, beforeToggle, 'disabling B changes mixed pixels')
  equalPixels(onlyA, activeA, 'disabling B preserves edited A settings')
  await dual.check()
  assert.equal(await spinbutton(page, '混合比例').inputValue(), '37')
  equalPixels(await pixels(), beforeToggle, 'enabling B restores settings and Mix')
  console.log('PASS: per-slot special controls, four waveforms, inversion, pattern memory and B off/on recovery.')

  // Independent scalar reference for two perpendicular periodic line textures.
  // Extrapolating the quantized endpoint pixels or quantizing each threshold
  // before mixing would not yield these exact, discrete grayscale levels.
  const lines = { ...defaults.a, kind: 'lines', scale: 1, spacing: 8, profile: 'linear' }
  const lineThreshold = (position) => Math.abs(2 * (position / 8 - Math.floor(position / 8)) - 1)
  const orthogonal = { ...binary, a: lines, b: { ...lines, rotation: 90 }, dual: true, mono: { ...binary.mono, levels: 4 } }
  await restore(orthogonal)
  for (const mix of [0, 25, 50, 75, 100]) {
    await setMix(mix)
    const expected = referencePixels({ levels: 4, monochrome: true, threshold: (x, y) =>
      (1 - mix / 100) * lineThreshold(y) + mix / 100 * lineThreshold(-x) })
    equalPixels(await pixels(), expected, `perpendicular Lines at Mix ${mix}, interpolate then quantize`, true)
  }

  const bayer = { ...defaults.a, kind: 'bayer', scale: 2 }
  const canceled = { ...binary, a: bayer, b: { ...bayer, invert: true }, dual: true }
  const neutral = referencePixels({ levels: 2, monochrome: true, threshold: () => 0.5 })
  await restore(canceled)
  equalPixels(await pixels(), neutral, 'same-kind inverse patterns cancel at equal Mix')
  await restore({ ...canceled, seed: canceled.seed + 1, frequency: 8, complexity: 6 })
  equalPixels(await pixels(), neutral, 'inactive disturbance controls leave zero-disturbance output unchanged')
  const spatial = { jitter: 82, distortion: 72, frequency: 1.7, complexity: 5 }
  await restore({ ...canceled, ...spatial })
  equalPixels(await pixels(), neutral, 'both slots sample a common spatial disturbance field')
  await setMix(0)
  const spatialPixels = await pixels()
  await restore({ ...canceled, mix: 0 })
  const unperturbedPixels = await pixels()
  differentPixels(unperturbedPixels, spatialPixels, 'spatial disturbance changes the uncanceled texture')
  for (const [control, amount] of [['jitter', 82], ['distortion', 72]]) {
    await restore({ ...canceled, mix: 0, [control]: amount })
    differentPixels(await pixels(), unperturbedPixels, `${control} changes sampling on its own`)
  }

  const noise = { noise: 64 }
  await restore({ ...canceled, ...spatial, ...noise })
  const noisyCancellation = await pixels()
  differentPixels(noisyCancellation, neutral, 'threshold noise survives equal inverse cancellation')
  const dots = { ...defaults.a, kind: 'dots', scale: 3, arrangement: 'staggered' }
  await restore({ ...canceled, ...spatial, ...noise, a: dots, b: { ...dots, invert: true } })
  equalPixels(await pixels(), noisyCancellation, 'threshold noise after equal inverse mixing is independent of pattern kind')

  const disturbed = { ...binary, ...spatial, ...noise, a: { ...dots, invert: true }, b: { ...patternB, kind: 'blue-noise' }, dual: true, mix: 25 }
  await restore(disturbed)
  const disturbedPixels = await pixels()
  equalPixels(await downloadPixels(), disturbedPixels, 'disturbed Dots / Blue Noise preview matches downloaded PNG')
  await restore({ ...disturbed, a: disturbed.b, b: disturbed.a, mix: 75 })
  equalPixels(await pixels(), disturbedPixels, 'exchanging slots and complementing Mix preserves disturbed output')
  await restore(disturbed)
  equalPixels(await pixels(), disturbedPixels, 'reloading and reimporting preserve fixed Seed and disturbance results')
  await restore({ ...disturbed, seed: disturbed.seed + 1 })
  differentPixels(await pixels(), disturbedPixels, 'changing Seed changes disturbed output')
  await restore({ ...binary, a: disturbed.b })
  const blueNoise = await pixels()
  await restore({ ...binary, a: disturbed.b, seed: binary.seed + 1 })
  differentPixels(await pixels(), blueNoise, 'changing Seed changes Blue Noise without disturbances')
  console.log('PASS: independent interpolation oracle, inverse cancellation, shared spatial disturbance, post-mix noise, fixed Seed and PNG parity.')

  for (const mode of ['color', 'monochrome']) {
    const old = { mode, levels: 4, size: 2 }
    await restore(old, 'ordered-dither')
    const expected = referencePixels({ levels: old.levels, monochrome: mode === 'monochrome', threshold: (x, y) =>
      (bayer4[Math.floor(y / old.size) % 4 * 4 + Math.floor(x / old.size) % 4] + 0.5) / 16 })
    equalPixels(await pixels(), expected, `restored legacy ${mode} Bayer agrees with independent 0.3 reference`, true)
  }
  assert.deepEqual(errors, [])
  console.log('PASS: legacy monochrome and RGB pixel compatibility, zero browser errors.')
} finally {
  await browser.close()
}
