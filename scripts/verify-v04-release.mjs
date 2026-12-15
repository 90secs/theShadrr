// Run against the production build. Optional first argument: Playwright module URL.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { launchBrowser, previewUrl } from './v03-browser.mjs'

const expectedVersion = process.env.SHADRR_EXPECTED_VERSION || '0.4.0'
const browser = await launchBrowser()
try {
  const page = await browser.newPage({ viewport: { width: 1023, height: 768 } })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(previewUrl)
  await page.getByRole('heading', { name: '请在桌面设备打开', exact: true }).waitFor()
  assert.equal(await page.getByText(/至少 1024px/).isVisible(), true)
  const workspace = page.getByRole('main', { name: '图像效果工作台', exact: true })
  assert.equal(await workspace.count(), 0)

  await page.setViewportSize({ width: 1024, height: 768 })
  await workspace.waitFor()
  assert.equal(await page.getByRole('contentinfo').getByText(`v${expectedVersion}`, { exact: true }).count(), 1)
  const home = page.getByRole('link', { name: 'theShadrr®', exact: true })
  assert.equal(await home.getAttribute('href'), new URL('.', page.url()).pathname)
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}

const unsupportedBrowser = await launchBrowser(['--disable-webgl'])
try {
  const page = await unsupportedBrowser.newPage({ viewport: { width: 1024, height: 768 } })
  await page.goto(previewUrl)
  await page.getByRole('heading', { name: '浏览器不支持 WebGL 2', exact: true }).waitFor()
  assert.equal(await page.getByText(/检查硬件加速设置/).isVisible(), true)
  assert.equal(await page.getByRole('main', { name: '图像效果工作台', exact: true }).count(), 0)
} finally {
  await unsupportedBrowser.close()
}
console.log(`PASS: v${expectedVersion} status bar, home link, 1023/1024px desktop threshold, and WebGL 2 compatibility guidance.`)

for (const suite of [
  'verify-v03-single-image-layer.mjs',
  'verify-v03-multi-image-import.mjs',
  'verify-v03-interleaved-composition.mjs',
  'verify-v03-geometry-and-new-canvas.mjs',
  'verify-v03-recovery.mjs',
  'verify-v04-migration.mjs',
  'verify-v04-panel.mjs',
  'verify-v04-colors.mjs',
  'verify-v04-patterns.mjs',
]) {
  const script = fileURLToPath(new URL(suite, import.meta.url))
  const result = spawnSync(process.execPath, [script, ...process.argv.slice(2)], { stdio: 'inherit' })
  if (result.error) throw result.error
  assert.equal(result.status, 0, `${suite} failed${result.signal ? ` (${result.signal})` : ''}`)
}
