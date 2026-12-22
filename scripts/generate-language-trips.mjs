// Deterministic generator for Kona language trip layered diorama WebP assets.
// Usage: node scripts/generate-language-trips.mjs [zh|ja|en|ko ...]
import { createRequire } from 'node:module'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(root, 'src/renderer/src/assets/language-trips')
const scriptsDir = join(root, 'scripts/language-trips')
const require = createRequire(join(root, 'package.json'))
const { chromium } = require('@playwright/test')

const requested = new Set(process.argv.slice(2))
const locales = ['zh', 'ja', 'en', 'ko'].filter(code => !requested.size || requested.has(code))

mkdirSync(outDir, { recursive: true })

const helpersJs = readFileSync(join(scriptsDir, 'helpers.js'), 'utf8')
const zhJaJs = readFileSync(join(scriptsDir, 'zh-ja.js'), 'utf8')
const enKoJs = readFileSync(join(scriptsDir, 'en-ko.js'), 'utf8')

const browser = await chromium.launch()
try {
  const page = await browser.newPage()
  await page.setContent('<!doctype html><html><body style="margin:0;background:transparent;"></body></html>')
  await page.addScriptTag({ content: helpersJs })
  await page.addScriptTag({ content: zhJaJs })
  await page.addScriptTag({ content: enKoJs })

  const assets = await page.evaluate((codes) => {
    const out = {}
    const reg = window.TripArtRenderers
    for (const code of codes) {
      for (const theme of ['light', 'dark']) {
        const dark = theme === 'dark'
        out[`${code}-back-${theme}.webp`] = reg[code].back(dark)
        out[`${code}-front-${theme}.webp`] = reg[code].front(dark)
      }
    }
    return out
  }, locales)

  for (const [name, dataUrl] of Object.entries(assets)) {
    const buf = Buffer.from(dataUrl.replace(/^data:image\/webp;base64,/, ''), 'base64')
    writeFileSync(join(outDir, name), buf)
    console.log(`${name}: ${(buf.length / 1024).toFixed(1)} KB`)
  }
} finally {
  await browser.close()
}
