// Run against the production build. Optional first argument: Playwright module URL.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

for (const suite of [
  'verify-v05-ascii-characters.mjs',
  'verify-v05-ascii-composition.mjs',
  'verify-v05-ascii-workbench.mjs',
  'verify-v04-release.mjs',
]) {
  const script = fileURLToPath(new URL(suite, import.meta.url))
  const result = spawnSync(process.execPath, [script, ...process.argv.slice(2)], {
    env: { ...process.env, SHADRR_EXPECTED_VERSION: '0.5.0' },
    stdio: 'inherit',
  })
  if (result.error) throw result.error
  assert.equal(result.status, 0, `${suite} failed${result.signal ? ` (${result.signal})` : ''}`)
}
