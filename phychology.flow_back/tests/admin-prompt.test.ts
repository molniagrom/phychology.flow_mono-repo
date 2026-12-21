import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PassThrough } from 'node:stream'
import { spawnSync } from 'node:child_process'
import { promptAdmin } from '../scripts/admin-prompt.js'

function terminal() {
  const input = Object.assign(new PassThrough(), { isTTY: true })
  const output = Object.assign(new PassThrough(), { isTTY: true })
  let transcript = ''
  output.on('data', data => { transcript += data.toString() })
  return { input, output, transcript: () => transcript }
}

test('buffered multiline input is retained without echoing any input', async () => {
  const t = terminal()
  const result = promptAdmin(true, t.input, t.output)
  t.input.write('Demo\radmin@example.test\ra-synthetic-password\ra-synthetic-password\r')
  assert.deepEqual(await result, {
    displayName: 'Demo', email: 'admin@example.test', password: 'a-synthetic-password',
  })
  assert.ok(!t.transcript().includes('a-synthetic-password'))
  assert.ok(!t.transcript().includes('admin@example.test'))
})

test('EOF, mismatch and Ctrl+C reject without leaving input in raw mode', async () => {
  for (const data of ['', 'admin@example.test\rone-password-long\rdifferent-password\r', '\x03']) {
    const t = terminal()
    const result = promptAdmin(false, t.input, t.output)
    if (data) t.input.write(data)
    if (!data) t.input.end()
    await assert.rejects(result, /отменён|не совпадают/)
    assert.equal(t.input.listenerCount('keypress'), 0)
  }
})

test('noninteractive input is rejected', async () => {
  const t = terminal()
  t.input.isTTY = false
  await assert.rejects(promptAdmin(false, t.input, t.output), /интерактивном/)
})

test('missing configuration and command-line arguments produce safe errors', () => {
  for (const args of [[], ['do-not-print-this-secret']]) {
    const result = spawnSync(process.execPath,
      ['--import', 'tsx', 'scripts/create-admin.ts', ...args],
      { env: { ...process.env, DATABASE_URL: '' }, encoding: 'utf8', timeout: 10_000 })
    assert.equal(result.status, 1)
    assert.ok(!result.stderr.includes('do-not-print-this-secret'))
    assert.ok(!result.stderr.includes('at '))
  }
})
