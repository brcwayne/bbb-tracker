// Ekran görüntülerini yan yana tek görsele dizer. node scripts/ui-sheet.mjs <klasör> <önek> <çıktı.png> [sütun]
import sharp from 'sharp'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
const [dir, prefix, out, cols = '5'] = process.argv.slice(2)
const files = readdirSync(dir).filter((f) => f.startsWith(prefix) && f.endsWith('.png')).sort()
const W = 1600, C = Number(cols), w = Math.floor(W / C) - 8, h = prefix.includes('1280') ? 320 : 660
const tiles = await Promise.all(files.map(async (f, i) => ({
  input: await sharp(await sharp(join(dir, f)).resize({ width: w }).extend({ bottom: h, background: '#888888' }).png().toBuffer()).extract({ left: 0, top: 0, width: w, height: h }).png().toBuffer(),
  left: (i % C) * (w + 8), top: Math.floor(i / C) * (h + 8),
})))
await sharp({ create: { width: W, height: Math.ceil(files.length / C) * (h + 8), channels: 3, background: '#ff00ff' } }).composite(tiles).png().toFile(out)
console.log(files.map((f, i) => `${i + 1}:${f.replace(prefix, '').replace('.png', '')}`).join('  '))
