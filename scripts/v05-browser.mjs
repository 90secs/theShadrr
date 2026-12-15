import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { previewUrl } from './v03-browser.mjs'

export const pixel = ({ width, data }, x, y) => [...data.subarray((y * width + x) * 4, (y * width + x) * 4 + 4)]

export async function openEditor(browser, viewport = { width: 1440, height: 960 }) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1 })
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(previewUrl)
  const button = (name, root = page) => root.getByRole('button', { name, exact: typeof name === 'string' })
  const section = (name) => page.locator(`[data-section="${name}"]`)
  const option = (name, value) => section(name).locator('select').filter({ has: page.locator(`option[value="${value}"]`) }).selectOption(value)
  const characterMode = (name) => section('characters').getByRole('radio', { name: new RegExp(name, 'i') }).check()
  const number = (name) => page.getByRole('spinbutton', { name, exact: true })
  const slider = (name) => page.getByRole('slider', { name, exact: true })
  const rows = page.getByRole('list', { name: '图层从前到后' }).getByRole('listitem')
  const preview = page.locator('canvas.image-preview')
  const upload = (files) => page.getByLabel('选择本地图片', { exact: true }).setInputFiles(files)
  const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('theShadrr.editor.v2')))
  const selected = async () => {
    const { layers, selectedLayerId } = await state()
    return layers.find(({ id }) => id === selectedLayerId)
  }
  const undo = () => button('↶ 撤销').click()
  const redo = () => button('↷ 重做').click()
  const addEffect = async (name = '字符画 ASCII') => {
    await button('＋ 添加效果').click()
    await button(name).click()
  }
  const setNumber = async (name, value, expected = value) => {
    const field = number(name)
    await field.click()
    await field.fill(String(value))
    await field.press('Enter')
    assert.equal(Number(await field.inputValue()), expected, name)
  }
  const settle = async () => {
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    await page.locator('.canvas-space[aria-busy="false"]').waitFor()
    const error = page.locator('.render-error')
    await page.getByText('实验室就绪', { exact: true }).or(error).first().waitFor()
    assert.deepEqual(await error.allTextContents(), [])
  }
  const fixture = async (name, width, height, rectangles) => {
    const base64 = await page.evaluate(({ width, height, rectangles }) => {
      const canvas = Object.assign(document.createElement('canvas'), { width, height })
      const context = canvas.getContext('2d')
      for (const [color, x, y, w, h] of rectangles) {
        context.fillStyle = color
        context.fillRect(x, y, w, h)
      }
      return canvas.toDataURL().split(',')[1]
    }, { width, height, rectangles })
    return { name, mimeType: 'image/png', buffer: Buffer.from(base64, 'base64') }
  }
  const download = async (format = 'png') => {
    await settle()
    const toggle = button('导出图像 ↗')
    await toggle.click()
    await page.getByRole('combobox', { name: '导出格式' }).selectOption(format)
    if (format !== 'png') await slider('导出质量').fill('1')
    const [file] = await Promise.all([
      page.waitForEvent('download', { timeout: 30000 }),
      button('下载图片').click(),
    ])
    assert.equal(await file.failure(), null)
    assert.ok(file.suggestedFilename().endsWith(`.${format}`))
    const bytes = await readFile(await file.path())
    await toggle.click()
    return bytes
  }
  const decode = async (bytes, format = 'png') => {
    const { width, height, pixels } = await page.evaluate(async ({ dataUrl }) => {
      const image = new Image()
      image.src = dataUrl
      await image.decode()
      const { width, height } = image
      const canvas = Object.assign(document.createElement('canvas'), { width, height })
      const context = canvas.getContext('2d')
      context.drawImage(image, 0, 0)
      return { width, height, pixels: [...context.getImageData(0, 0, width, height).data] }
    }, { dataUrl: `data:image/${format === 'jpg' ? 'jpeg' : format};base64,${bytes.toString('base64')}` })
    return { width, height, data: Buffer.from(pixels) }
  }
  const previewRaster = async (width, height) => {
    await settle()
    const bounds = await preview.boundingBox()
    assert.ok(bounds.width >= width + 48 && bounds.height >= height + 48, 'reading the centered preview at 100%')
    const viewport = page.viewportSize()
    const extraWidth = Math.round(bounds.width - width) % 2
    const extraHeight = Math.round(bounds.height - height) % 2
    if (extraWidth || extraHeight) {
      await page.setViewportSize({ width: viewport.width + extraWidth, height: viewport.height + extraHeight })
      await settle()
    }
    const data = await preview.evaluate((canvas, { width, height }) => {
      const x = (canvas.width - width) / 2
      const y = (canvas.height - height) / 2
      if (!Number.isInteger(x) || !Number.isInteger(y)) throw new Error('Preview needs integer coordinates')
      return [...canvas.getContext('2d').getImageData(x, y, width, height).data]
    }, { width, height })
    return { width, height, data: Buffer.from(data) }
  }
  const restore = async (file) => {
    const filename = file.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const missing = button(new RegExp(`^重新导入${filename}（`))
    const chooser = page.waitForEvent('filechooser')
    await missing.click()
    await (await chooser).setFiles(file)
    await missing.waitFor({ state: 'detached' })
  }
  const close = async () => {
    assert.deepEqual(errors, [])
    await page.close()
  }
  return { page, button, section, option, characterMode, number, slider, rows, preview, upload, state, selected, undo, redo, addEffect, setNumber, settle, fixture, download, decode, previewRaster, restore, close }
}
