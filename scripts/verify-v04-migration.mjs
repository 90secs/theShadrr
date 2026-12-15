import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { launchBrowser, previewUrl } from './v03-browser.mjs'

// Raw RGBA hashes from the 0.3 production build (93b2ffe), independent of PNG compression.
const references = [
  [{ mode: 'color', levels: 4, size: 2 }, '0d58a4dbaa2656d79dc5f69095eafab61b347ed93329f8d0d4102bf6d765086e'],
  [{ mode: 'monochrome', levels: 5, size: 3 }, '1bc1e28c913d2a89190528a340c4d82094d412f9836ccbcac4240712d4fe7f10'],
  [{ mode: 'color', levels: 13, size: 7 }, '27d1472c6ac0962fe80567922496113a8a48d57b70ff6a6ee3baf412f7a1fe28'],
]
const browser = await launchBrowser()
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  await page.goto(previewUrl)
  const button = (name) => page.getByRole('button', { name, exact: true })
  const fixture = await page.evaluate(() => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 128, height: 64 })
    const context = canvas.getContext('2d')
    const image = context.createImageData(128, 64)
    for (let i = 0; i < 128 * 64; i++) {
      image.data.set([i % 256, (i * 11) % 256, (i * 23) % 256, i < 6144 ? 255 : 128], i * 4)
    }
    context.putImageData(image, 0, 0)
    return canvas.toDataURL().split(',')[1]
  })
  const file = { name: 'legacy.png', mimeType: 'image/png', buffer: Buffer.from(fixture, 'base64') }
  await page.getByLabel('选择本地图片', { exact: true }).setInputFiles(file)
  await button('legacy.png').waitFor()
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('theShadrr.editor.v2')))
  for (const [parameters, expected] of references) {
    await page.evaluate(({ saved, parameters }) => {
      saved.layers.push({
        kind: 'effect', type: 'ordered-dither', id: 'legacy', parameters,
        visible: true, opacity: 1, blendMode: 'normal',
      })
      saved.selectedLayerId = 'legacy'
      localStorage.setItem('theShadrr.editor.v2', JSON.stringify(saved))
    }, { saved, parameters })
    await page.reload()
    const chooser = page.waitForEvent('filechooser')
    await page.getByRole('button', { name: /重新导入legacy.png/ }).click()
    await (await chooser).setFiles(file)
    await button('导出图像 ↗').click()
    const pending = page.waitForEvent('download')
    await button('下载图片').click()
    const bytes = await readFile(await (await pending).path())
    const pixels = await page.evaluate(async base64 => {
      const image = new Image()
      image.src = 'data:image/png;base64,' + base64
      await image.decode()
      const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height })
      const context = canvas.getContext('2d')
      context.drawImage(image, 0, 0)
      return [...context.getImageData(0, 0, image.width, image.height).data]
    }, bytes.toString('base64'))
    const hash = createHash('sha256').update(Buffer.from(pixels)).digest('hex')
    assert.equal(hash, expected, JSON.stringify(parameters))
  }
  console.log('PASS: 0.3 default, monochrome and RGB settings reproduce reference PNG pixels including partial alpha.')
} finally {
  await browser.close()
}
