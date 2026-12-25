import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { LEVHALAR, kontrast, levhaDegiskenleri } from './levha'

// V3'ün açık zemini: Sanzo Wada "Sulpher Yellow" (krem).
const KREM = '#f5ecc2'

const acikBlok = readFileSync('src/v3.css', 'utf8').match(/^html\[data-ui='v2'\]\[data-look='v3'\] \{([^}]*)\}/m)![1]
const renk = (ad: string) => acikBlok.match(new RegExp(`^\\s*${ad}:\\s*(#[0-9a-f]{6});`, 'm'))?.[1] ?? `${ad} yok`

// İki rengin göze ne kadar farklı geldiği (CIE76). Karo zeminden ayrılmalı;
// parlaklık tek başına yetmez, sarı ile krem renk doygunluğuyla ayrılır.
function lab(hex: string) {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116)
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047)
  const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b)
  const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883)
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)]
}
const fark = (a: string, b: string) => Math.hypot(...lab(a).map((v, i) => v - lab(b)[i]))

describe('V3 krem zemin', () => {
  it('açık görünümde zemin kremdir', () => {
    expect(renk('--bg')).toBe(KREM)
  })

  it('yazı renkleri krem zeminde ve yüzeylerinde okunur (en az 4.5:1)', () => {
    const soluk: string[] = []
    for (const yazi of ['--ink', '--ink-soft', '--gain', '--loss', '--warn'])
      for (const zemin of ['--bg', '--surface', '--surface-2']) {
        const k = kontrast(renk(yazi), renk(zemin))
        if (!(k >= 4.5)) soluk.push(`${yazi} / ${zemin}: ${k.toFixed(2)}`)
      }
    expect(soluk).toEqual([])
  })

  it('her sayfanın vurgu rengi krem üstünde yazı olarak okunur', () => {
    const soluk = Object.keys(LEVHALAR).filter((sayfa) => !(kontrast(levhaDegiskenleri(sayfa)['--vurgu'], KREM) >= 4.5))
    expect(soluk).toEqual([])
  })

  it('Vergi sayfasında kâr karosu (2. renk) kırmızıya çalmaz, zarar karosu (3. renk) çalar', () => {
    const [, kar, zarar] = LEVHALAR.vergi
    // Lab'da a* kırmızılık eksenidir.
    expect(lab(kar)[1]).toBeLessThan(10)
    expect(lab(zarar)[1]).toBeGreaterThan(30)
  })

  it('hiçbir karo rengi krem zemine karışmaz', () => {
    const karisan = Object.entries(LEVHALAR).flatMap(([sayfa, renkler]) =>
      renkler.filter((c) => fark(c, KREM) < 25).map((c) => `${sayfa} ${c}: ${fark(c, KREM).toFixed(0)}`),
    )
    expect(karisan).toEqual([])
  })
})
