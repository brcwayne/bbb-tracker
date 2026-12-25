import { describe, it, expect } from 'vitest'
import { LEVHALAR, murekkep, levhaDegiskenleri, kontrast } from './levha'

describe('levha', () => {
  it('picks dark ink on light colours and white ink on dark ones', () => {
    expect(murekkep('#ffdd00')).toBe('#111314')
    expect(murekkep('#1c4286')).toBe('#ffffff')
  })

  it('keeps every plate readable', () => {
    for (const [sayfa, renkler] of Object.entries(LEVHALAR)) {
      expect(renkler, sayfa).toHaveLength(4)
      for (const r of renkler) expect(kontrast(r, murekkep(r)), `${sayfa} ${r}`).toBeGreaterThanOrEqual(4)
    }
  })

  it('gives neighbouring pages different plates', () => {
    const imza = Object.values(LEVHALAR).map((r) => r.join())
    expect(new Set(imza).size).toBe(imza.length)
  })

  it('writes four colours, their inks and an accent readable on white', () => {
    const v = levhaDegiskenleri('h-harcamalar')
    expect(v['--p1']).toBe(LEVHALAR['h-harcamalar'][0])
    expect(v['--p1i']).toBe(murekkep(v['--p1']))
    expect(kontrast(v['--vurgu'], '#ffffff')).toBeGreaterThanOrEqual(4.5)
  })

  it('has an accent readable on a dark page too', () => {
    for (const sayfa of Object.keys(LEVHALAR)) {
      expect(kontrast(levhaDegiskenleri(sayfa)['--vurgu-acik'], '#111314'), sayfa).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('falls back to the home plate for unknown pages', () => {
    expect(levhaDegiskenleri('yok')).toEqual(levhaDegiskenleri('panorama'))
  })
})
