import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const styles = readFileSync(new URL('../src/app/styles/index.css', import.meta.url), 'utf8')

function palette(selector: string) {
  const block = styles.split(selector + ' {')[1].split('}')[0]
  return Object.fromEntries([...block.matchAll(/--([\w-]+):\s*([^;]+);/g)].map(([, key, value]) => [key, value]))
}

function luminance(hex: string) {
  assert.match(hex, /^#[0-9a-f]{6}$/i)
  const [r, g, b] = [1, 3, 5].map(offset => {
    const channel = parseInt(hex.slice(offset, offset + 2), 16) / 255
    return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4
  })
  return .2126 * r + .7152 * g + .0722 * b
}

for (const theme of ['light', 'dark']) {
  test('Golden Orbit color pairs · ' + theme, () => {
    const tokens = { ...palette(':root'), ...(theme === 'dark' ? palette(':root[data-theme="dark"]') : {}) }
    function check(a: string, b: string, minimum = 4.5) {
      const values = [a, b].map(key => luminance(tokens[key].replace(/^var\(--([\w-]+)\)$/, (_, name) => tokens[name])))
      const ratio = (Math.max(...values) + .05) / (Math.min(...values) + .05)
      assert.ok(ratio >= minimum, [a, b, ratio].join(' '))
    }
    for (const background of ['canvas', 'paper', 'wash']) {
      for (const text of ['ink', 'muted', 'accent-ink', 'success', 'error']) check(text, background)
      check('edge', background, 3)
    }
    for (const text of ['ivory', 'inverse-muted', 'gold']) check(text, 'navy')
    check('gold', 'inverse-line')
    check('ivory', 'inverse-line')
  })
}
