// Keep build-tool scratch files inside this checkout, also on Windows machines
// whose global TEMP directory does not allow deleting temporary build artifacts.
import { spawnSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
const tmp = resolve('qa', 'tmp')
mkdirSync(tmp, { recursive: true })
const commands = {
  build: ['node_modules/vite/bin/vite.js', 'build'],
  dev: ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '1420', '--strictPort'],
  tauri: ['node_modules/@tauri-apps/cli/tauri.js'],
  ui: ['tools/ui-check.mjs'],
}
const [cmd, ...args] = process.argv.slice(2)
const result = spawnSync(process.execPath, [...commands[cmd], ...args], {
  stdio: 'inherit',
  env: { ...process.env, TEMP: tmp, TMP: tmp, TMPDIR: tmp },
})
if (result.error) throw result.error
process.exitCode = result.status ?? 1
