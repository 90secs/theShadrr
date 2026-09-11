// Run against a local Vite server. Optional argument: path/URL to Playwright's index.mjs.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
const { chromium } = await import(process.argv[2] || 'playwright')
const browser = await chromium.launch({ channel: 'msedge', headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
  const errors = []
  const uploads = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('request', (request) => { if (request.method() !== 'GET') uploads.push(request.url()) })
  await page.goto(process.env.PREVIEW_URL || 'http://127.0.0.1:5174')
  await page.getByRole('button', { name: '＋ 导入图片', exact: true }).waitFor()
  const fixture = async (type, width, height) => {
    const data = await page.evaluate(({ type, width, height }) => {
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const context = canvas.getContext('2d')
      context.fillStyle = '#ff0000'
      context.fillRect(0, 0, width / 2, height)
      return canvas.toDataURL(type).split(',')[1]
    }, { type, width, height })
    return Buffer.from(data, 'base64')
  }
  const png = await fixture('image/png', 600, 400)
  const chooserEvent = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: '＋ 导入图片', exact: true }).click()
  await (await chooserEvent).setFiles({ name: 'transparent.png', mimeType: 'image/png', buffer: png })
  await page.getByText('transparent.png · 600 × 400', { exact: true }).waitFor()
  await page.locator('canvas.image-preview').waitFor()
  // Stable integration-level visual check: centered red half and preserved transparent half.
  await page.waitForFunction(() => {
    const canvas = document.querySelector('canvas.image-preview')
    const context = canvas?.getContext('2d')
    return context && context.getImageData(canvas.width / 2 - 10, canvas.height / 2, 1, 1).data[0] === 255
  })
  const alpha = await page.locator('canvas.image-preview').evaluate((canvas) => canvas.getContext('2d').getImageData(canvas.width / 2 + 10, canvas.height / 2, 1, 1).data[3])
  assert.equal(alpha, 0)
  await page.getByRole('button', { name: '放大预览' }).click()
  await page.getByText('125%', { exact: true }).waitFor()
  const beforePan = await page.locator('canvas.image-preview').evaluate((canvas) => canvas.toDataURL())
  const box = await page.locator('canvas.image-preview').boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 80, box.y + box.height / 2 + 40, { steps: 8 })
  await page.mouse.up()
  const afterPan = await page.locator('canvas.image-preview').evaluate((canvas) => canvas.toDataURL())
  assert.notEqual(beforePan, afterPan)
  await page.getByRole('button', { name: '适应画布' }).click()
  await page.getByText('100%', { exact: true }).waitFor()
  for (const [mimeType, name] of [['image/jpeg', 'photo.jpg'], ['image/webp', 'photo.webp']]) {
    await page.locator('input[type=file]').setInputFiles({ name, mimeType, buffer: await fixture(mimeType, 300, 200) })
    await page.getByText(`${name} · 300 × 200`, { exact: true }).waitFor()
  }
  const large = await fixture('image/png', 5000, 2500)
  await page.evaluate((bytes) => {
    const transfer = new DataTransfer()
    transfer.items.add(new File([new Uint8Array(bytes)], 'large.png', { type: 'image/png' }))
    document.querySelector('.workspace').dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: transfer }))
  }, [...large])
  await page.getByText('large.png · 4096 × 2048', { exact: true }).waitFor()
  await page.getByText(/导出将基于缩小后的图片/).waitFor()
  await page.locator('input[type=file]').setInputFiles({ name: 'wrong.png', mimeType: 'image/png', buffer: Buffer.from('GIF89a') })
  await page.getByRole('alert').filter({ hasText: '不支持此图片格式' }).waitFor()
  await page.getByText('large.png · 4096 × 2048', { exact: true }).waitFor()
  await page.locator('input[type=file]').setInputFiles({ name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]) })
  await page.getByRole('alert').filter({ hasText: '文件可能已损坏' }).waitFor()
  await page.setViewportSize({ width: 1024, height: 800 })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  await page.screenshot({ path: join(tmpdir(), 'theshadrr-image-import.png') })
  assert.deepEqual(errors, [])
  assert.deepEqual(uploads, [])
  console.log('PASS: chooser, PNG/JPG/WebP, transparency, zoom/pan/reset, drop, resize notice, invalid/corrupt files, 1024px layout, no uploads or page errors')
} finally {
  await browser.close()
}
