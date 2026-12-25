import { describe, it, expect } from 'vitest'
import { karola, sigar } from './karola'

const alan = (r: { w: number; h: number }) => r.w * r.h

describe('karola', () => {
  const items = [{ key: 'a', deger: 6 }, { key: 'b', deger: 3 }, { key: 'c', deger: 1 }]

  it('gives every item an area in proportion to its value', () => {
    const r = karola(items, 400, 300)
    expect(r.map((k) => k.key)).toEqual(['a', 'b', 'c'])
    expect(r.map(alan)).toEqual([expect.closeTo(72000), expect.closeTo(36000), expect.closeTo(12000)])
  })

  it('keeps tiles inside the box without overlap', () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ key: String(i), deger: 40 - i * 3 }))
    const r = karola(many, 640, 360)
    for (const a of r) {
      expect(a.x).toBeGreaterThanOrEqual(-1e-6)
      expect(a.y).toBeGreaterThanOrEqual(-1e-6)
      expect(a.x + a.w).toBeLessThanOrEqual(640 + 1e-6)
      expect(a.y + a.h).toBeLessThanOrEqual(360 + 1e-6)
      for (const b of r) {
        if (a === b) continue
        const ortak = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y))
        expect(ortak).toBeLessThan(1e-6)
      }
    }
  })

  it('sorts by value and drops items with nothing to show', () => {
    const r = karola([{ key: 'kucuk', deger: 1 }, { key: 'bos', deger: 0 }, { key: 'eksi', deger: -5 }, { key: 'buyuk', deger: 9 }], 100, 100)
    expect(r.map((k) => k.key)).toEqual(['buyuk', 'kucuk'])
  })

  it('tells whether a name fits on its tile', () => {
    expect(sigar('Borsa', 250, 300)).toBe(true)
    expect(sigar('Abonelik', 40, 300)).toBe(false)
    expect(sigar('AB', 200, 16)).toBe(false)
  })
})
