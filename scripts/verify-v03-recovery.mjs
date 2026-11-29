// Run against Vite production preview. Optional first argument: Playwright module URL.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { launchBrowser, previewUrl } from './v03-browser.mjs'

const browser = await launchBrowser()

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  // Some browsers in the production target support WebGL 2 without these methods.
  await page.addInitScript(() => {
    delete Array.prototype.toReversed
    delete Array.prototype.toSpliced
    delete Array.prototype.with
  })
  await page.goto(previewUrl)
  await page.getByRole('main', { name: '图像效果工作台' }).waitFor({ timeout: 3000 })
  assert.equal(await page.evaluate(() => Boolean(document.createElement('canvas').getContext('webgl2'))), true)

  const fixture = async (name, width, height, color) => {
    const base64 = await page.evaluate(({ width, height, color }) => {
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const context = canvas.getContext('2d')
      context.fillStyle = color
      context.fillRect(0, 0, width, height)
      return canvas.toDataURL().split(',')[1]
    }, { width, height, color })
    return { name, mimeType: 'image/png', buffer: Buffer.from(base64, 'base64') }
  }
  const poster = await fixture('same.png', 96, 64, '#406080')
  const logo = await fixture('same.png', 12, 8, '#d04040')
  const replacement = await fixture('replacement.png', 3, 4, '#3ab65e')
  const button = (name) => page.getByRole('button', { name, exact: true })
  const rows = page.getByRole('list', { name: '图层从前到后' }).getByRole('listitem')
  const top = rows.first()
  const bottom = rows.last()
  const restore = (row) => row.getByRole('button', { name: /重新导入/ })
  const edit = async (label, value) => {
    const input = page.getByRole('spinbutton', { name: label, exact: true })
    await input.fill(value)
    await input.press('Enter')
  }
  const exportToggle = button('导出图像 ↗')
  const download = async () => {
    await exportToggle.click()
    const pending = page.waitForEvent('download')
    await button('下载图片').click()
    const file = await pending
    assert.equal(await file.failure(), null)
    const bytes = await readFile(await file.path())
    await exportToggle.click()
    return bytes
  }
  const exportPixels = (bytes, samples) => page.evaluate(async ({ base64, samples }) => {
    const image = new Image()
    image.src = 'data:image/png;base64,' + base64
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = image.height
    const context = canvas.getContext('2d')
    context.drawImage(image, 0, 0)
    return { size: [image.width, image.height], colors: samples.map(([x, y]) => [...context.getImageData(x, y, 1, 1).data]) }
  }, { base64: bytes.toString('base64'), samples })
  const reimport = async (row, file) => {
    const chooser = page.waitForEvent('filechooser')
    await restore(row).click()
    await (await chooser).setFiles(file)
  }
  const preview = page.locator('canvas.image-preview')
  const previewPng = () => preview.evaluate((canvas) => canvas.toDataURL())
  const waitForRenderedCenter = () => page.waitForFunction(() => {
    const canvas = document.querySelector('canvas.image-preview')
    return canvas?.getContext('2d').getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data[3] === 255
  })

  await page.getByLabel('选择本地图片', { exact: true }).setInputFiles([poster, logo])
  await top.getByRole('button', { name: 'same.png', exact: true, pressed: true }).waitFor()
  await edit('X 位置', '6')
  await edit('Y 位置', '7')
  await edit('等比缩放', '2')
  await bottom.getByRole('button', { name: 'same.png', exact: true }).click()
  await button('＋ 添加效果').click()
  await button('有序抖动 ORDERED DITHER').click()
  await top.getByRole('button', { name: 'same.png', exact: true }).click()
  await button('放大预览').click()
  await page.waitForFunction(() => {
    const canvas = document.querySelector('canvas.image-preview')
    // Sample inside the logo at (12, 14) on the centered 96 × 64 canvas at 125%.
    const pixel = canvas?.getContext('2d').getImageData(canvas.width / 2 - 45, canvas.height / 2 - 22.5, 1, 1).data
    return pixel?.join(',') === '208,64,64,255'
  })
  const original = await download()
  const originalPreview = await previewPng()
  const partialColor = await exportPixels(original, [[5, 8]])
  assert.deepEqual((await exportPixels(original, [[7, 8]])).colors, [[208, 64, 64, 255]])

  await page.reload()
  await top.getByRole('button', { name: 'same.png', exact: true, pressed: true }).waitFor()
  assert.equal(await rows.count(), 3)
  assert.equal(await rows.nth(1).getByRole('button', { name: '隐藏有序抖动层 2', exact: true }).count(), 1)
  assert.equal(await page.getByRole('spinbutton', { name: 'X 位置', exact: true }).inputValue(), '6')
  assert.equal(await page.getByRole('spinbutton', { name: 'Y 位置', exact: true }).inputValue(), '7')
  assert.equal(await page.getByRole('spinbutton', { name: '等比缩放', exact: true }).inputValue(), '2')
  await page.getByText('125%', { exact: true }).waitFor()
  const saved = await page.evaluate(() => localStorage.getItem('theShadrr.editor.v2'))
  assert.doesNotMatch(saved, /pixels|thumbnail|data:|blob:/)
  assert.equal(await page.getByText('缺失素材', { exact: true }).count(), 2)
  assert.equal(await exportToggle.isDisabled(), true)
  await page.getByText('请重新导入或隐藏缺失的图像层后再导出。', { exact: true }).waitFor()

  await reimport(bottom, { name: 'bad.png', mimeType: 'image/png', buffer: Buffer.from('broken') })
  await page.getByRole('alert').getByText(/bad\.png/).waitFor()
  assert.equal(await restore(bottom).count(), 1)
  await reimport(bottom, poster)
  await restore(bottom).waitFor({ state: 'detached' })
  await waitForRenderedCenter()
  assert.notEqual(await previewPng(), originalPreview, 'a missing visible logo changes the preview')
  assert.equal(await restore(top).count(), 1)
  assert.equal(await exportToggle.isDisabled(), true)
  await top.getByRole('button', { name: '隐藏same.png', exact: true }).click()
  const partial = await download()
  assert.deepEqual(await exportPixels(partial, [[5, 8]]), partialColor)
  assert.notDeepEqual((await exportPixels(partial, [[7, 8]])).colors, [[208, 64, 64, 255]])
  await top.getByRole('button', { name: '显示same.png', exact: true }).click()
  await reimport(top, logo)
  await restore(top).waitFor({ state: 'detached' })
  assert.deepEqual(await download(), original)
  await page.waitForFunction((expected) => document.querySelector('canvas.image-preview')?.toDataURL() === expected, originalPreview)

  await page.getByRole('slider', { name: '不透明度', exact: true }).fill('0')
  await page.reload()
  await restore(bottom).waitFor()
  await reimport(bottom, poster)
  await waitForRenderedCenter()
  assert.equal(await exportToggle.isDisabled(), true, 'visible zero-opacity missing layers still block export')
  await reimport(top, replacement)
  await top.getByRole('button', { name: 'replacement.png', exact: true, pressed: true }).waitFor()
  assert.equal(await page.getByRole('spinbutton', { name: 'X 位置', exact: true }).inputValue(), '6')
  assert.equal(await page.getByRole('spinbutton', { name: 'Y 位置', exact: true }).inputValue(), '7')
  assert.equal(await page.getByRole('spinbutton', { name: '等比缩放', exact: true }).inputValue(), '2')
  assert.deepEqual(await top.locator('canvas').evaluate((canvas) => [...canvas.getContext('2d').getImageData(24, 24, 1, 1).data]), [58, 182, 94, 255])
  await page.getByRole('slider', { name: '不透明度', exact: true }).fill('1')
  const replaced = await exportPixels(await download(), [[7, 8], [15, 8]])
  assert.deepEqual(replaced.size, [96, 64])
  assert.deepEqual(replaced.colors[0], [58, 182, 94, 255])
  assert.notDeepEqual(replaced.colors[1], [58, 182, 94, 255])

  await page.reload()
  const staleChooser = page.waitForEvent('filechooser')
  await restore(top).click()
  await top.getByRole('button', { name: '删除replacement.png', exact: true }).click()
  await (await staleChooser).setFiles(replacement)
  await page.getByRole('alert').getByText('replacement.png：目标图层已删除或无需补图。', { exact: true }).waitFor()
  assert.equal(await rows.count(), 2)
  assert.equal(await restore(bottom).count(), 1)
  assert.deepEqual(errors, [])
  console.log('PASS: editing without Array copying methods, reload, same-name layer choosers, failed restore, partial preview/export, exact recovered preview and PNG, and different-size restoration on a fixed canvas.')
} finally {
  await browser.close()
}
